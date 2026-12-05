'use strict';

/**
 * 学习内核 Learn Kernel v0.1.0
 *
 * 解决的核心 bug：
 * 1. 时间字段不统一 — Attention/GAN 用 ts，GNN/Training/Skill 用 date，
 *    LSTM/PreTrain 用 createdAt。本内核统一归一化为 ISO ts。
 * 2. saveAll() 覆盖 — 外部直接改插件 data.json 会被内存状态冲掉。
 *    内核只写自己的 signals.jsonl，从不改其他插件的 data.json。
 * 3. 缺少统一调度 — SM-2 调度器读 frontmatter 三值，算下次复习日，
 *    写回只走 app.vault.modify（不走插件实例，避免竞态）。
 * 4. 11 个孤岛没有信号流 — 每个方法做完动作 emit signal，内核更新状态。
 */

const { Plugin, Notice, TFile } = require('obsidian');

// ── 常量 ─────────────────────────────────────────────────────────
const SIGNALS_PATH   = '学习总控台/signals.jsonl';
const BACKUP_DIR     = '学习总控台/备份';
const DEBOUNCE_MS    = 150;

// 时间字段归一化：各插件用的字段名 → ISO ts
const TS_FIELDS = ['ts', 'date', 'createdAt', 'lastReview', 'lastUsed', 'timestamp', 'time'];

// 数值字段统一限制在 0-100，非法值回退到明确的默认值。
function clampPercent(value, fallback = 50) {
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, n));
}

// 难度口径转换：插件 1-5 档 ↔ 题库 frontmatter 0-100
function difficultyToPercent(v) {
  const n = typeof v === 'number' ? v : Number.parseFloat(v);
  if (!Number.isFinite(n)) return 50;
  return n <= 5 ? n * 20 : n;
}

// ── SM-2 调度公式（与 Bases 视图公式对齐） ───────────────────────
// 新的记忆时间 = 记忆时间 + round(0.6×掌握程度 + 0.2×(100−难度系数) + 0.2×(100−注意分数)) × 864 秒
function computeNextReviewSec(mastery, difficulty, attention) {
  const m = clampPercent(mastery);
  const d = clampPercent(difficulty);
  const a = clampPercent(attention);
  return Math.round(0.6 * m + 0.2 * (100 - d) + 0.2 * (100 - a)) * 864;
}

// 解析 ISO 或任意日期字符串 → ms，失败返回 null。
function parseTs(raw) {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Date.parse(String(raw));
  return Number.isFinite(n) ? n : null;
}

// ── 信号结构 ─────────────────────────────────────────────────────
let sigSeq = 0;
function makeSignal({ methodId, action, questionId, conceptIds, result, metrics, source }) {
  const now = new Date();
  sigSeq++;
  return {
    id:         `sig-${now.toISOString().slice(0,10).replace(/-/g,'')}-${String(sigSeq).padStart(4,'0')}`,
    ts:         now.toISOString(),
    date:       now.toISOString().slice(0,10),
    methodId:   methodId   ?? 'unknown',
    action:     action     ?? 'review',
    questionId: questionId ?? null,
    conceptIds: conceptIds ?? [],
    result:     result     ?? {},
    metrics:    metrics    ?? {},
    source:     source     ?? 'in-plugin',
  };
}

// ── frontmatter 读写 ─────────────────────────────────────────────
function parseFrontmatter(content) {
  const m = content.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const obj = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\S+?):\s*(.*)$/);
    if (kv) obj[kv[1]] = kv[2].trim();
  }
  return obj;
}

function stringifyFrontmatterField(k, v) {
  return `${k}: ${v}`;
}

function replaceFrontmatterFields(content, fields) {
  if (!content.startsWith('---')) {
    const fm = Object.entries(fields).map(([k,v]) => `${k}: ${v}`).join('\n');
    return `---\n${fm}\n---\n${content}`;
  }
  let result = content;
  for (const [k, v] of Object.entries(fields)) {
    const re = new RegExp(`^(${k}:\\s*).*$`, 'm');
    if (re.test(result)) {
      result = result.replace(re, `$1${v}`);
    } else {
      // insert before closing ---
      result = result.replace(/^---\n([\s\S]*?\n)---/, `---\n$1${k}: ${v}\n---`);
    }
  }
  return result;
}

// ── 内核状态（内存） ─────────────────────────────────────────────
class KernelState {
  constructor() {
    this.masteryMap   = {};   // filePath → mastery (0-100)
    this.nextReview   = {};   // filePath → ISO date string
    this.lastKernelWrite = {}; // filePath → {mastery, nextReview}（防用户手改判定）
  }

  update(filePath, mastery, nextReviewDate) {
    this.masteryMap[filePath] = mastery;
    this.nextReview[filePath] = nextReviewDate;
  }

  isDue(filePath) {
    const nr = this.nextReview[filePath];
    if (!nr) return true;
    return Date.now() >= Date.parse(nr);
  }

  getDue(limit = 20) {
    return Object.keys(this.masteryMap)
      .filter(p => this.isDue(p))
      .sort((a, b) => (this.masteryMap[a] ?? 0) - (this.masteryMap[b] ?? 0))
      .slice(0, limit);
  }
}

// ── メインプラグイン ───────────────────────────────────────────────
class LearnKernelPlugin extends Plugin {
  constructor(...args) {
    super(...args);
    this.state       = new KernelState();
    this._writeQueue = new Map();   // filePath → pending fields
    this._writeTimer = null;
    this._signalBuf  = [];
    this._sigTimer   = null;
  }

  async onload() {
    // 读取已有 signals，重建 seq
    await this._rebuildSeqFromSignals();

    // 注册命令
    this.addCommand({
      id: 'kernel-rebuild-index',
      name: '学习内核：重建索引',
      callback: () => this.rebuildIndex(),
    });

    this.addCommand({
      id: 'kernel-get-due',
      name: '学习内核：查看今日到期题',
      callback: () => this.showDue(),
    });

    this.addCommand({
      id: 'kernel-emit-test',
      name: '学习内核：测试 emit 信号',
      callback: () => {
        this.emit({
          methodId: 'test',
          action: 'review',
          result: { correct: true, score: 80 },
          metrics: { masteryBefore: 50, masteryAfter: 58 },
          source: 'test',
        });
      },
    });

    // 初始化时扫描一次
    setTimeout(() => this.rebuildIndex(), 2000);

    console.log('[LearnKernel] loaded v0.1.0');
  }

  onunload() {
    this._flushWrites();
    this._flushSignals();
  }

  // ── 公开 API（其他插件/脚本调用） ─────────────────────────────

  /**
   * emit(signal) — 其他插件记录一次学习动作
   * 时间字段统一为 ISO ts（无论原来是 date/createdAt/ts）
   */
  emit(rawSignal) {
    // 归一化时间字段
    const ts = (() => {
      for (const f of TS_FIELDS) {
        const v = parseTs(rawSignal[f]);
        if (v !== null) return new Date(v).toISOString();
      }
      return new Date().toISOString();
    })();

    const sig = makeSignal({ ...rawSignal, ts });

    // 更新内存状态
    if (sig.questionId && sig.metrics) {
      const { masteryAfter, nextReview } = sig.metrics;
      if (masteryAfter != null) {
        const nr = nextReview ?? this._calcNextReview(sig.questionId, masteryAfter);
        this.state.update(sig.questionId, masteryAfter, nr);
        this._queueWrite(sig.questionId, { mastery: masteryAfter, nextReview: nr });
      }
    }

    // 缓存后写盘
    this._signalBuf.push(sig);
    if (!this._sigTimer) {
      this._sigTimer = setTimeout(() => this._flushSignals(), DEBOUNCE_MS);
    }

    return sig;
  }

  /**
   * adapter(pluginId, snapshot) — 从插件 data.json 快照归一化一批 signals
   * 解决时间字段不统一（ts/date/createdAt）和难度两套口径（1-5档/0-100）
   */
  adapter(pluginId, snapshot) {
    if (!Array.isArray(snapshot?.events ?? snapshot?.items ?? snapshot?.units)) return [];
    const items = snapshot.events ?? snapshot.items ?? snapshot.units ?? [];
    return items.map(item => {
      // 时间归一化
      const tsRaw = TS_FIELDS.map(f => item[f]).find(v => v != null && v !== '');
      const parsedTs = parseTs(tsRaw);
      const ts    = parsedTs === null ? new Date().toISOString() : new Date(parsedTs).toISOString();
      // 难度口径：插件 1-5 → 百分制
      const difficulty = difficultyToPercent(item.difficulty ?? item.level ?? item.difficultyScore);
      const mastery    = item.mastery ?? item.score ?? item.masteryAfter ?? 0;
      return makeSignal({
        methodId:   pluginId,
        action:     item.action ?? item.type ?? 'review',
        questionId: item.questionId ?? item.noteId ?? item.id ?? null,
        result:     { correct: item.correct ?? item.pass ?? null, difficulty },
        metrics:    { masteryAfter: mastery },
        source:     'hub-adapter',
        ts,
      });
    });
  }

  /**
   * getDue(limit) — 返回到期题目路径列表（供世界 HUD 和今日路线用）
   */
  getDue(limit = 20) {
    return this.state.getDue(limit);
  }

  /**
   * getStats() — 供世界数据面板显示
   */
  getStats() {
    const paths = Object.keys(this.state.masteryMap);
    const due   = this.state.getDue(999).length;
    const avg   = paths.length
      ? (paths.reduce((s, p) => s + (this.state.masteryMap[p] ?? 0), 0) / paths.length).toFixed(1)
      : 0;
    return { total: paths.length, due, avgMastery: avg };
  }

  // ── 内部方法 ──────────────────────────────────────────────────

  async rebuildIndex() {
    const files = this.app.vault.getMarkdownFiles()
      .filter(f => f.path.startsWith('01知识题目'));

    let indexed = 0;
    for (const f of files) {
      const content = await this.app.vault.read(f);
      const fm = parseFrontmatter(content);
      if (!fm['掌握程度'] && !fm['难度系数']) continue;
      const mastery    = clampPercent(fm['掌握程度'], 0);
      const difficulty = clampPercent(fm['难度系数']);
      const attention  = clampPercent(fm['注意分数']);
      const parsedMemTime = Number.parseFloat(fm['记忆时间'] ?? '0');
      const memTime    = Number.isFinite(parsedMemTime) && parsedMemTime >= 0 ? parsedMemTime : 0;

      const nextSec  = computeNextReviewSec(mastery, difficulty, attention);
      const nextDate = new Date(Date.now() + (memTime + nextSec) * 1000)
        .toISOString().slice(0, 10);

      this.state.update(f.path, mastery, nextDate);
      indexed++;
    }

    new Notice(`[学习内核] 索引完成：${indexed} 篇题库笔记`);
  }

  showDue() {
    const due = this.state.getDue(10);
    if (!due.length) {
      new Notice('[学习内核] 今日无到期题目 🎉');
      return;
    }
    const lines = due.map((p, i) => {
      const name = p.split('/').pop().replace('.md', '');
      const m    = this.state.masteryMap[p] ?? 0;
      return `${i+1}. ${name}（掌握度 ${m}）`;
    });
    new Notice(`到期题（前 ${due.length} 条）：\n${lines.join('\n')}`, 8000);
  }

  _calcNextReview(filePath, mastery) {
    // 轻量版：仅用掌握度算（无 difficulty/attention 时默认 50）
    const sec  = computeNextReviewSec(mastery, 50, 50);
    return new Date(Date.now() + sec * 1000).toISOString().slice(0, 10);
  }

  _queueWrite(filePath, fields) {
    if (!this._writeQueue.has(filePath)) {
      this._writeQueue.set(filePath, {});
    }
    Object.assign(this._writeQueue.get(filePath), fields);
    clearTimeout(this._writeTimer);
    this._writeTimer = setTimeout(() => this._flushWrites(), DEBOUNCE_MS);
  }

  async _flushWrites() {
    this._writeTimer = null;
    const q = this._writeQueue;
    this._writeQueue = new Map();

    for (const [filePath, fields] of q) {
      const f = this.app.vault.getAbstractFileByPath(filePath);
      if (!(f instanceof TFile)) continue;

      const content = await this.app.vault.read(f);
      const curFm   = parseFrontmatter(content);

      // 单写者原则：只在值真正变化时写回，尊重用户手改
      const last = this.state.lastKernelWrite[filePath] ?? {};
      const toWrite = {};

      if (fields.mastery != null) {
        const curMastery = Number.parseFloat(curFm['掌握程度'] ?? '0');
        // 如果用户改过（cur ≠ last 写的），尊重用户手改，不覆盖
        if (last.mastery == null || !Number.isFinite(curMastery) || Math.abs(curMastery - last.mastery) < 1) {
          toWrite['掌握程度'] = fields.mastery;
        }
      }

      if (fields.nextReview) {
        toWrite['记忆时间（下次）'] = fields.nextReview;
      }

      if (!Object.keys(toWrite).length) continue;

      const newContent = replaceFrontmatterFields(content, toWrite);
      await this.app.vault.modify(f, newContent);
      this.state.lastKernelWrite[filePath] = {
        ...last,
        mastery: fields.mastery ?? last.mastery,
        nextReview: fields.nextReview ?? last.nextReview,
      };
    }
  }

  async _flushSignals() {
    this._sigTimer = null;
    const buf = this._signalBuf.splice(0);
    if (!buf.length) return;

    // 确保目录存在
    const dir = SIGNALS_PATH.split('/').slice(0,-1).join('/');
    if (!await this.app.vault.adapter.exists(dir)) {
      await this.app.vault.createFolder(dir);
    }

    const lines = buf.map(s => JSON.stringify(s)).join('\n') + '\n';

    if (await this.app.vault.adapter.exists(SIGNALS_PATH)) {
      const existing = await this.app.vault.adapter.read(SIGNALS_PATH);
      await this.app.vault.adapter.write(SIGNALS_PATH, existing + lines);
    } else {
      await this.app.vault.adapter.write(SIGNALS_PATH, lines);
    }
  }

  async _rebuildSeqFromSignals() {
    if (!await this.app.vault.adapter.exists(SIGNALS_PATH)) return;
    const content = await this.app.vault.adapter.read(SIGNALS_PATH);
    const matches = content.match(/sig-\d{8}-(\d{4})/g);
    if (matches?.length) {
      sigSeq = Math.max(...matches.map(m => parseInt(m.split('-')[2], 10)));
    }
  }
}

module.exports = LearnKernelPlugin;
module.exports.__internals = {
  clampPercent,
  difficultyToPercent,
  computeNextReviewSec,
  parseTs,
};
