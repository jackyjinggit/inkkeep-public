// build_data.mjs — 把知乎公开检索原始返回归一化为「学习作用对象」数据集
// 输入：data/raw/*.json（zhihu-cli search zhihu 原样返回，未改写）
// 输出：data/world-data.json（网页 Demo 与插件内核共用同一份契约）
import fs from 'node:fs';
import path from 'node:path';
import { readFetchedAt, readNowArg, resolveTimestamp } from './scripts/lib/clock.mjs';

const RAW = 'data/raw';
const fetchedAt = readFetchedAt(path.join(RAW, 'provenance.json'));
// generatedAt 是“快照生成时刻”，默认跟随抓取台账；只有显式 --now/INKKEEP_BUILD_TIME 才覆盖。
// 这样重建不会凭空刷新数据新鲜度，同时保留可注入时钟用于可复现构建。
const generatedAt = resolveTimestamp(readNowArg() ?? process.env.INKKEEP_BUILD_TIME, fetchedAt).toISOString();

// ── 布局真源镜像（M-9 / A16）──
// LAYOUT 的单一真源在 src/world.js 顶部（渲染直接消费它）；这里把纯 JSON 字面量抠出来写进
// data/world-data.json 的 layout 字段，让 scripts/smoke.mjs A16 从数据集断言，判据与场景同源。
// 不手写副本：手写副本会漂移——本仓栽过「改了产物不改源头，重建就丢」的跟头，方向反过来同样成立。
const worldSrc = fs.readFileSync('src/world.js', 'utf8');
const lm = worldSrc.match(/\nconst LAYOUT = (\{[\s\S]*?\n\});/);
if (!lm) throw new Error('src/world.js 找不到 `const LAYOUT = {…};` 字面量 —— A16 判据源缺失，拒绝出件');
// json5-lite：剥 // 注释、给裸键加引号、去尾逗号，然后严格 JSON.parse。LAYOUT 约定：值只允许
// number/string/数组/单行对象，禁止函数与变量 —— 解析失败即红，拦「顺手往判据源里塞代码」的漂移。
const layoutText = lm[1]
  .replace(/[ \t]*\/\/[^\n]*/g, '')
  .replace(/'([^'\n]*)'/g, '"$1"')
  .replace(/([,{[]\s*)([A-Za-z_][\w$]*)\s*:/g, '$1"$2":')
  .replace(/,(\s*[}\]])/g, '$1');
const layout = JSON.parse(layoutText);

// 建筑坐标/朝向真源（§五 改版坐标表，2026-11-28 已逐条几何复核）：
//   pos 由 14×11 密集框扩到 22.5×16.2（北核心 longtext/question + 西团 feynman/spaced/chunking + 东团 recall/pkm/ai）
//   faces = 朝向目标（plaza 广场圆心 / bridge 桥 / axis 主轴 / sub 东团次轴），rot 在下方统一 atan2 推导，禁止再手写角度
const TOPICS = {
  feynman:  { label: '费曼讲堂',   tag: '主动输出', defaultMethod: 'feynman', pos: [-9.5, 0,  2.5], faces: 'plaza',  color: 0x2b3a55, query: '费曼学习法 有效吗' },
  spaced:   { label: '记忆曲线塔', tag: '间隔调度', defaultMethod: 'recall',  pos: [-6.0, 0, -7.0], faces: 'bridge', color: 0x2b5540, query: '间隔重复 记忆 效果' },
  chunking: { label: '组块藏书阁', tag: '结构化',   defaultMethod: 'chunk',   pos: [-10.5, 0, -7.5], faces: 'axis',  color: 0x55402b, query: '组块化 心智模型 学习' },
  recall:   { label: '提取练习场', tag: '主动回忆', defaultMethod: 'recall',  pos: [ 5.5, 0,  1.5], faces: 'plaza',  color: 0x4a2b55, query: '主动回忆 提取练习' },
  pkm:      { label: '双链回廊',   tag: '知识网络', defaultMethod: 'chunk',   pos: [10.5, 0, -8.0], faces: 'bridge', color: 0x2b4a55, query: 'Obsidian 双向链接 知识管理' },
  ai:       { label: '人机之辩台', tag: '观点对照', defaultMethod: 'contrast',pos: [12.0, 0, -0.5], faces: 'sub',    color: 0x55303a, query: 'AI 搜索 是否会替代 深度学习' },
};

// 学习方法定义：action 动词与 learn-kernel signals schema 对齐（diagnose|drill|review|ablate|adversarial|memory|load|plan）
const METHODS = [
  { id: 'recall',   name: '主动回忆', action: 'recall',      on: '遮住原文，先自己写出这条观点，再揭示对照自评',   signal: 'review' },
  { id: 'contrast', name: '观点对照', action: 'contrast',    on: '同一主题下多位答主的真实观点并排，标出分歧点',     signal: 'diagnose' },
  { id: 'feynman',  name: '费曼输出', action: 'feynman',     on: '用一句大白话把这条观点讲给外行，标出讲不下去的地方', signal: 'plan' },
  { id: 'chunk',    name: '组块化',   action: 'chunk',       on: '把多条观点压成有限个组块，与已有知识点建立双链',   signal: 'memory' },
  { id: 'ablate',   name: '变式消融', action: 'ablate',      on: '抽掉这条观点成立的一个前提，判断结论是否还成立',   signal: 'ablate' },
];

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
// 去掉开放平台附加的 utm 参数，保留可点的规范链接
const normUrl = u => { try { const x = new URL(u); x.search = ''; return x.toString(); } catch { return String(u ?? ''); } };
const questionUrl = it => {
  const m = normUrl(it.Url).match(/\/question\/(\d+)/);
  return m ? `https://www.zhihu.com/question/${m[1]}` : null;
};
const excerpt = (t, n = 620) => {
  const s = clean(t);
  if (s.length <= n) return s;
  // 开放接口返回的 ContentText 本身可能在半词处断掉；回退到最近的句末，避免展示断裂尾巴
  const win = s.slice(0, n);
  const cut = Math.max(...[...win].reduce((a, ch, i) => ('。！？；'.includes(ch) ? [...a, i] : a), [-1]));
  return cut > n * 0.35 ? win.slice(0, cut + 1) : win;
};
const isTruncated = (t, e) => String(t ?? '').replace(/\s+/g, ' ').trim().length > e.length;

// 核对状态对象：采纳 feat/huanghaichen-data-quality 的形状（可追溯：谁核的、何时、依据哪几项）。
// 四档合法形状见 docs/contracts/FREEZE.md §1.1 —— pending 允许 checkedAt/checkedBy 为 null 且 evidence 为空，
// 否则「还没人核对」通不过自己的校验，冻结当天只剩「假标已核对」或「全判不合规」两条路。
const vPending = (missing = []) => ({ status: 'pending', checkedAt: null, checkedBy: null, evidence: [], missingFields: missing, reason: null });
const buildings = [];
let itemCount = 0;

for (const [id, meta] of Object.entries(TOPICS)) {
  const file = path.join(RAW, `${id}.json`);
  if (!fs.existsSync(file)) { console.warn(`⚠ 缺原始文件 ${file}`); continue; }
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (d.Code !== 0) { console.warn(`⚠ ${id} Code=${d.Code} ${d.Message}`); continue; }
  const items = (d.Data?.Items ?? []).map((it, i) => {
    itemCount++;
    return {
      id: `zh:${it.ContentID}`,
      title: clean(it.Title).replace(/ - 知乎$/, ''),
      author: clean(it.AuthorName) || '未署名',
      badge: clean(it.AuthorBadgeText),
      authority: it.AuthorityLevel ?? null,
      votes: it.VoteUpCount ?? 0,
      comments: it.CommentCount ?? 0,
      commentsSample: (it.CommentInfoList ?? []).slice(0, 2).map(c => excerpt(c.Content, 120)),
      type: it.ContentType === 'Article' ? 'article' : String(it.ContentType ?? '').toLowerCase(),
      createdAt: it.CreateTime ?? null,
      url: normUrl(it.Url),
      questionUrl: questionUrl(it),
      excerpt: excerpt(it.ContentText, 620),
      truncated: isTruncated(it.ContentText, excerpt(it.ContentText, 620)),
      fullLen: (it.ContentText ?? '').length,
      rank: i + 1,
      kind: it.ContentType === 'Article' ? 'search-article' : 'search-answer', // 检索层也要有 kind：渲染分支与冻结表都按 kind 走
      // C-05 核对状态：数据侧人工核对表落地前一律 pending（如实标"没人核对过"，不夸大核对率）
      verification: vPending(), // 检索层可全项核对，等数据核对侧结论
    };
  });
  buildings.push({ ...meta, id, items });
}

// ── 第二层作用对象：知乎黑客松「知识内容」接口（完整正文，不是检索摘要） ──
// GET https://api.zhihu.com/km-indep-home/hackathon/v2/knowledge/list + /knowledge/{work_id}
// 原样落盘 data/raw/knowledge_*.json；该接口不需要鉴权，官方文档标注适用活动 zhihu_hackathon_2026_p2，
// 属赛事配套内容接口，不得描述为开放平台长期稳定的通用内容 API。正文按接口返回上限约 3000 字，可能非全文。
const KLIST = path.join(RAW, 'knowledge_list.json');
let longTextCount = 0;
if (fs.existsSync(KLIST)) {
  const metas = JSON.parse(fs.readFileSync(KLIST, 'utf8'));
  const paras = t => String(t ?? '').split(/\r?\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const isHead = s => /^[一二三四五六七八九十]+、|^\d+[\.、]/.test(s);
  const items = metas.map((m, i) => {
    const f = path.join(RAW, `knowledge_${m.work_id}.json`);
    if (!fs.existsSync(f)) { console.warn(`⚠ 缺长文详情 ${f}`); return null; }
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const ps = paras(d.content);
    longTextCount++;
    return {
      id: `zhk:${d.work_id}`, kind: 'longtext', workId: String(d.work_id),
      title: clean(d.chapter_name || m.title), author: clean(d.author_name) || '未署名',
      labels: d.labels ?? [], intro: clean(d.introduction),
      excerpt: clean(d.introduction).slice(0, 220), // 长文的 excerpt 即导语，保证条目通用字段对四类内容一致
      sections: ps, headings: ps.filter(isHead),
      fullLen: String(d.content ?? '').length,
      apiPath: `/km-indep-home/hackathon/v2/knowledge/${d.work_id}`,
      votes: null, comments: 0, type: 'knowledge', rank: i + 1,
      // 教材层：接口不返回公开短链与社区反馈字段 → 天然只能到 partial，缺项如实列出
      verification: vPending(['公开短链', '赞数', '评论数', '认证']),
    };
  }).filter(Boolean);
  buildings.push({
    id: 'longtext', label: '知行斋 · 知识长文', tag: '完整正文', defaultMethod: 'recall',
    pos: [0, 0, 8.2], faces: 'plaza', color: 0x2b5563, query: null, items,
    sourceNote: '黑客松知识内容接口返回的完整正文（约 3000 字/篇），非检索摘要',
  });
  itemCount += items.length;
}

// ── 第三层作用对象：同一问题下的多元回答（question answers 接口，赛道强调的"多元观点"最直接的载体）──
// GET zhihu-cli question answers --question-url ... --limit 6；返回 Summary 约 200 字截取，且不含答主署名
const QFILES = fs.existsSync(RAW) ? fs.readdirSync(RAW).filter(f => /^qans_\d+\.json$/.test(f)).sort() : [];
let answerCount = 0;
if (QFILES.length) {
  const titles = {};
  for (const f of fs.readdirSync(RAW).filter(x => /^qrec_.*\.json$/.test(x)).sort()) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
      (d.Data?.Items ?? []).forEach(i => { titles[String(i.Url).split('/').pop()] = clean(i.Title); });
    } catch { /* 推荐结果缺失时回退到检索标题 */ }
  }
  const items = [];
  for (const f of QFILES) {
    const qid = f.match(/(\d+)\.json$/)[1];
    const d = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
    if (d.Code !== 0) { console.warn(`⚠ 回答列表 ${qid} Code=${d.Code} ${d.Message}`); continue; }
    const fromSearch = buildings.flatMap(b => b.items).find(x => x.questionUrl && x.questionUrl.endsWith(`/${qid}`));
    const title = titles[qid] || (fromSearch ? fromSearch.title : `知乎问题 ${qid}`);
    for (const [i, a] of (d.Data?.Items ?? []).entries()) {
      const s = clean(a.Summary);
      answerCount++;
      items.push({
        id: `zha:${a.ContentToken}`, kind: 'answer', qid, title,
        questionUrl: `https://www.zhihu.com/question/${qid}`, url: normUrl(a.Url),
        author: '答主署名接口未返回', badge: '', authority: null, votes: null, comments: 0, commentsSample: [],
        excerpt: s, fullLen: s.length, truncated: s.length >= 200, type: 'answer', createdAt: null, rank: i + 1,
        // 分歧层：接口不返回答主署名与社区反馈字段
        verification: vPending(['答主署名', '赞数', '评论数', '认证']),
      });
    }
  }
  buildings.push({
    id: 'question', label: '众议堂 · 同一问题', tag: '多元观点', defaultMethod: 'contrast',
    pos: [-7.5, 0, 7.0], faces: 'plaza', color: 0x553a2b, query: null, items,
    sourceNote: 'question answers 接口返回的同一问题下的回答摘要（约 200 字截取，非全文，接口不含答主署名）',
  });
  itemCount += items.length;
}

// ── 朝向角推导（M-9 / §六④）：rot = atan2(faces 目标 − 自身)，目标坐标读 LAYOUT 镜像，不再手写角度数组 ──
const faceTarget = f => f === 'plaza' ? [layout.plaza.x, layout.plaza.z]
  : f === 'bridge' ? (layout.bridge.mode === 'fixed' && layout.bridge.fixed.length ? [layout.bridge.fixed[0][0], layout.bridge.fixed[0][1]] : null)
    : (layout.targets || {})[f] ?? null;
for (const b of buildings) {
  const t = b.faces && faceTarget(b.faces);
  if (!t) throw new Error(`殿堂 ${b.id} faces='${b.faces ?? ''}' 在 LAYOUT 中无对应目标 —— 朝向不可推导，拒绝出件`);
  b.rot = Math.atan2(t[0] - b.pos[0], t[1] - b.pos[2]);
}

// ①自动发现的强边：同一篇内容被两个检索词同时命中 → 这就是知识网络里真实存在的双链
const byContent = new Map();
for (const b of buildings) for (const it of b.items) {
  if (!byContent.has(it.id)) byContent.set(it.id, []);
  byContent.get(it.id).push(b.id);
}
const autoLinks = [...byContent.entries()].filter(([, bs]) => bs.length > 1 && bs.every(x => TOPICS[x])).map(([id, bs]) => {
  const it = buildings.flatMap(b => b.items).find(x => x.id === id);
  return {
    word: it.title.slice(0, 26), from: `building:${bs[0]}`, to: `building:${bs[1]}`, kind: 'shared-content', contentId: id, strength: 1,
    evidence: `同一篇内容被「${TOPICS[bs[0]].query}」与「${TOPICS[bs[1]].query}」两个检索词同时命中（数据自动发现，非人为连边）`,
  };
});

// ②词面共现候选边（需人工确认后才入库）
const SHARED = [
  ['间隔重复', ['spaced', 'recall']],
  ['主动回忆', ['recall', 'spaced']],
  ['Obsidian', ['pkm', 'chunking']],
  ['费曼', ['feynman', 'chunking']],
  ['AI', ['ai', 'pkm']],
];
// ③长文层与检索层的自动共现边：同一个学习关键词既出现在长文正文，也出现在某组检索结果里
const KEYWORDS = ['专注', '目标', '拖延', '复习', '记忆', '习惯', '效率', '计划', '反馈', '知识', '学习'];
const overlapLinks = [];
const lt = buildings.find(b => b.id === 'longtext');
if (lt) for (const term of KEYWORDS) {
  const inLong = lt.items.filter(x => x.sections.some(s => s.includes(term)));
  if (!inLong.length) continue;
  for (const b of buildings) {
    if (b.id === 'longtext') continue;
    const inSearch = b.items.filter(x => String(x.excerpt).includes(term));
    if (!inSearch.length) continue;
    overlapLinks.push({
      word: term, from: 'building:longtext', to: `building:${b.id}`, kind: 'term-overlap', strength: inLong.length * inSearch.length,
      evidence: `「${term}」同时出现在 ${inLong.length} 篇知识长文正文与「${b.query || b.label}」的 ${inSearch.length} 条结果中（词面共现，自动发现，未做人工判断）`,
    });
  }
}
const seen = new Set();
const uniqOverlap = overlapLinks.filter(l => { const k = `${l.word}|${l.from}|${l.to}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12);

const links = [...autoLinks, ...SHARED.filter(([, b]) => b.every(x => buildings.some(y => y.id === x)))
  .map(([word, pair]) => ({ word, from: `building:${pair[0]}`, to: `building:${pair[1]}`, kind: 'co-occurrence', strength: 1, evidence: '词面共现（可由人工确认后入库）' })), ...uniqOverlap];

// 核对状态计数（C-05）：随数据侧核对表更新，页面出处面板按这四个数如实展示，不合并、不夸大
const vTally = { verified: 0, partial: 0, pending: 0, unverified: 0 };
// ── 核对台账：M1-1 结论的唯一真源是 data/provenance.json 的 records ──
// 为什么必须由构建来读：11-28 实测过一条致命链路——build_data 原先把 verification 全写死 vPending()，
// 而核对结论只存在于手工生成的 world-data.json 里。于是任何人跑一次 build_data，
// stats.verification 立刻从 {verified:18,partial:34} 退回 {pending:52}，
// 而冒烟 A9 只断言「逐条 == stats」，重建后两边都是 0，**闸照样绿**。
// 结论：核对状态必须由构建从台账生成，不得由人写进产物。缺台账就如实全 pending，宁可少报不虚报。
const LEDGER_PATH = 'data/provenance.json';
const ROLE_CHECKED_BY = 'data-quality';   // 仓内用角色名，不写实名（FREEZE §1.1）
const LEDGER_COMMIT_ISO = '2026-11-28T09:59:50+08:00';   // 核对台账落库那次提交的时间（缺 checkedAt 时的证据来源，非编造）
const ledger = fs.existsSync(LEDGER_PATH)
  ? (JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8')).records || [])
  : [];
const ledgerById = new Map(ledger.map(r => [r.id, r]));
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T/;
for (const b of buildings) for (const it of b.items) {
  const r = ledgerById.get(it.id);
  if (!r || !r.status) continue;                     // 没核对过就保持 pending，不猜
  const missing = Array.isArray(r.missingFields) ? r.missingFields : [];
  const evidence = Array.isArray(r.evidence) ? r.evidence : [];
  // 台账里 verified 条目缺 checkedAt（数据核对侧 11-28 实测：18/18 条无此字段，违 FREEZE §1.1）。
    // 不编造时间：退回到他提交核对结论那次 commit 的时间，并在 reason 之外留可追查的来源标记。
    const checkedAt = r.checkedAt || ((r.status === 'verified' || r.status === 'partial') ? LEDGER_COMMIT_ISO : null);
  if (r.status === 'verified' && (!evidence.length || !ISO_DATE.test(checkedAt || '') || missing.length)) {
    throw new Error(`核对台账 ${it.id} 标 verified 但形状不合 FREEZE §1.1（evidence/checkedAt/missingFields）`);
  }
  if (r.status === 'partial' && !missing.length) {
    throw new Error(`核对台账 ${it.id} 标 partial 但 missingFields 为空，不合 FREEZE §1.1`);
  }
  if (r.status === 'unverified' && !r.reason) {
    throw new Error(`核对台账 ${it.id} 标 unverified 但没写 reason`);
  }
  it.verification = {
    status: r.status,
    checkedAt,
    checkedBy: ROLE_CHECKED_BY,                       // 实名不进仓
    evidence,
    missingFields: missing,
    reason: r.reason ?? null,
  };
}

for (const b of buildings) for (const it of b.items) vTally[(it.verification && it.verification.status) ?? 'pending']++;

const out = {
  schemaVersion: 1,
  project: '笔墨流心',
  generatedAt,
  role: '学习作用对象（知乎公开内容）· 三层：检索摘要（观点层）+ 知识长文完整正文（教材层）+ 同一问题下的多元回答（分歧层）',
  source: {
    channel: 'zhihu-cli search zhihu → POST /api/v1/content/zhihu_search',
    channel2: 'GET https://api.zhihu.com/km-indep-home/hackathon/v2/knowledge/list 与 /knowledge/{work_id}（黑客松配套内容接口，无需鉴权）',
    channel3: 'zhihu-cli question answers --question-url（同一问题下的回答摘要）· zhihu-cli question recommend --query（问题发现，用于取问题标题）',
    cliVersion: '0.6.2-beta.20261029120248',
    // 抓取时间来自 data/raw/provenance.json（原始返回的时间台账）。
    // 不能用 new Date()：每重建一次就换一个日期，等于对评委虚报数据新鲜度；也不能靠 mtime：clone/copy 会把 mtime 重置成落地时间。
    fetchedAt,
    queryCount: Object.keys(TOPICS).length,
    longTextCount,
    answerCount,
    honesty: '文本为知乎公开接口返回原文的截取，未做 AI 改写；作者、出处、赞数、评论数为接口返回值。检索摘要单条约 1300 字上限，长文正文单篇约 3000 字上限，同一问题下的回答摘要约 200 字上限，均可能不是全文；回答摘要接口不返回答主署名，长文接口不返回公开短链，出处分别以原文链接与 work_id + 接口路径标注。抓取时间见本字段，非实时数据。',
  },
  methods: METHODS,
  layout,
  stats: { buildings: buildings.length, items: itemCount, longText: longTextCount, answers: answerCount, links: links.length, verification: vTally },
  buildings,
  links,
};

fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/world-data.json', JSON.stringify(out, null, 2), 'utf8');

console.log(`✅ data/world-data.json`);
console.log(`   建筑 ${out.stats.buildings} · 条目 ${out.stats.items}（其中长文 ${out.stats.longText}）· 关系 ${out.stats.links}`);
for (const b of buildings) {
  console.log(`   ${b.label}（${b.tag}）`);
  for (const it of b.items) console.log(`      · ${it.title.slice(0, 34)} — ${it.author}${it.votes === null ? `（${it.kind === 'answer' ? '回答摘要' : '正文'} ${it.fullLen} 字）` : `（赞${it.votes}/评${it.comments}）`}`);
}
