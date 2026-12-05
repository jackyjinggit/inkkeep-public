import { App, ItemView, Plugin, PluginSettingTab, Setting, WorkspaceLeaf, TFile } from 'obsidian';

// ── constants ─────────────────────────────────────────────────────
const VIEW_TYPE_PALACE = 'inkkeep-palace';
const VIEW_TYPE_STATS  = 'inkkeep-stats';

// ── types ─────────────────────────────────────────────────────────
interface KnowledgeNode {
  id: string;
  title: string;
  tags: string[];
  lastReviewed: number; // unix ms
  interval: number;     // days until next review
  easeFactor: number;   // SM-2 ease factor
  filePath: string;
}

interface InkkeepSettings {
  palaceTitle: string;
  reviewReminderDays: number;
  npcEnabled: boolean;
}

const DEFAULT_SETTINGS: InkkeepSettings = {
  palaceTitle: '笔墨流心',
  reviewReminderDays: 7,
  npcEnabled: true,
};

// ── SM-2 spacing algorithm ────────────────────────────────────────
function sm2(node: KnowledgeNode, quality: 0 | 1 | 2 | 3 | 4 | 5): KnowledgeNode {
  // quality: 0-2 fail, 3-5 pass
  let interval = Number.isFinite(node.interval) && node.interval >= 0 ? node.interval : 0;
  let easeFactor = Number.isFinite(node.easeFactor) && node.easeFactor >= 1.3
    ? node.easeFactor
    : 2.5;
  if (quality >= 3) {
    if (interval === 0) interval = 1;
    else if (interval === 1) interval = 6;
    else interval = Math.round(interval * easeFactor);
    easeFactor = Math.max(1.3, easeFactor + 0.1 - (5 - quality) * 0.08);
  } else {
    interval = 1;
  }
  return {
    ...node,
    interval,
    easeFactor,
    lastReviewed: Date.now(),
  };
}

function isDue(node: KnowledgeNode): boolean {
  const interval = Number.isFinite(node.interval) && node.interval >= 0 ? node.interval : 0;
  const lastReviewed = Number.isFinite(node.lastReviewed) && node.lastReviewed > 0
    ? node.lastReviewed
    : 0;
  return Date.now() - lastReviewed >= interval * 86400000;
}

// 建筑高亮使用用户可调的提醒阈值；训练/统计仍只使用 SM-2 的 isDue。
function isReminderDue(node: KnowledgeNode, reminderDays: number): boolean {
  const days = Number.isFinite(reminderDays) && reminderDays > 0
    ? reminderDays
    : DEFAULT_SETTINGS.reviewReminderDays;
  const lastReviewed = Number.isFinite(node.lastReviewed) && node.lastReviewed > 0
    ? node.lastReviewed
    : 0;
  return Date.now() - lastReviewed >= days * 86400000;
}

// ── Palace View (3D漫游) ──────────────────────────────────────────
class PalaceView extends ItemView {
  private nodes: KnowledgeNode[] = [];
  private plugin: InkkeepPlugin;

  constructor(leaf: WorkspaceLeaf, plugin: InkkeepPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() { return VIEW_TYPE_PALACE; }
  getDisplayText() { return '学习宫殿'; }
  getIcon() { return 'building'; }

  async onOpen() {
    this.nodes = await this.plugin.loadNodes();
    this.render();
  }

  render() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('inkkeep-palace-view');

    // toolbar
    const toolbar = contentEl.createDiv('inkkeep-toolbar');
    const modes = [
      { key: 'roam',  label: '🚶 漫游' },
      { key: 'train', label: '⚡ 训练' },
      { key: 'stats', label: '📊 数据' },
    ];
    modes.forEach(m => {
      const btn = toolbar.createEl('button', { text: m.label });
      btn.onclick = () => {
        toolbar.querySelectorAll('button').forEach(b => b.removeClass('active'));
        btn.addClass('active');
        if (m.key === 'train') this.renderTrain(canvasWrap);
        else if (m.key === 'stats') this.renderStats(canvasWrap);
        else this.renderRoam(canvasWrap);
      };
      if (m.key === 'roam') btn.addClass('active');
    });

    const canvasWrap = contentEl.createDiv('inkkeep-canvas-wrap');
    this.renderRoam(canvasWrap);
  }

  // ── Roam mode: simple SVG palace map ─────────────────────────────
  renderRoam(container: HTMLElement) {
    container.empty();

    const due = this.nodes.filter(isDue);

    // SVG overhead view of palace
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('viewBox', '0 0 400 300');
    svg.style.cssText = 'display:block;background:#0a0a0a;cursor:default;';

    // ground grid
    for (let x = 0; x <= 400; x += 40) {
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('x1', String(x)); l.setAttribute('y1', '0');
      l.setAttribute('x2', String(x)); l.setAttribute('y2', '300');
      l.setAttribute('stroke', '#141414'); l.setAttribute('stroke-width', '1');
      svg.appendChild(l);
    }
    for (let y = 0; y <= 300; y += 40) {
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('x1', '0'); l.setAttribute('y1', String(y));
      l.setAttribute('x2', '400'); l.setAttribute('y2', String(y));
      l.setAttribute('stroke', '#141414'); l.setAttribute('stroke-width', '1');
      svg.appendChild(l);
    }

    // building positions
    const positions = [
      { x: 80,  y: 150 },
      { x: 200, y: 100 },
      { x: 320, y: 150 },
      { x: 140, y: 220 },
      { x: 260, y: 220 },
    ];

    this.nodes.slice(0, 5).forEach((node, i) => {
      const pos = positions[i] ?? { x: 200, y: 150 };
      const needsReview = isReminderDue(node, this.plugin.settings.reviewReminderDays);
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('transform', `translate(${pos.x},${pos.y})`);
      g.style.cursor = 'pointer';

      // shadow
      const shadow = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
      shadow.setAttribute('rx', '24'); shadow.setAttribute('ry', '8');
      shadow.setAttribute('fill', 'rgba(0,0,0,0.5)');
      shadow.setAttribute('cy', '28');
      g.appendChild(shadow);

      // building body
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', '-20'); rect.setAttribute('y', '-30');
      rect.setAttribute('width', '40'); rect.setAttribute('height', '50');
      rect.setAttribute('rx', '4');
      rect.setAttribute('fill', needsReview ? '#1a1500' : '#151515');
      rect.setAttribute('stroke', needsReview ? '#554400' : '#2a2a2a');
      rect.setAttribute('stroke-width', '1');
      g.appendChild(rect);

      // roof triangle
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      poly.setAttribute('points', '0,-46 -24,-30 24,-30');
      poly.setAttribute('fill', needsReview ? '#1f1a00' : '#1a1a1a');
      poly.setAttribute('stroke', needsReview ? '#554400' : '#222');
      poly.setAttribute('stroke-width', '1');
      g.appendChild(poly);

      // review dot
      if (needsReview) {
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('cx', '16'); dot.setAttribute('cy', '-38');
        dot.setAttribute('r', '5');
        dot.setAttribute('fill', '#cc8800');
        g.appendChild(dot);
      }

      // label
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('y', '50');
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('fill', '#666');
      text.setAttribute('font-size', '10');
      text.setAttribute('font-family', 'PingFang SC, sans-serif');
      text.textContent = node.title.slice(0, 6);
      g.appendChild(text);

      g.addEventListener('click', () => this.showNodeCard(container, node));
      svg.appendChild(g);
    });

    // empty state
    if (this.nodes.length === 0) {
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', '200'); t.setAttribute('y', '150');
      t.setAttribute('text-anchor', 'middle');
      t.setAttribute('fill', '#333');
      t.setAttribute('font-size', '14');
      t.setAttribute('font-family', 'PingFang SC, sans-serif');
      t.textContent = '在笔记 frontmatter 加 inkkeep: true 以加入宫殿';
      svg.appendChild(t);
    }

    container.appendChild(svg);

    // NPC bubble
    if (this.plugin.settings.npcEnabled) {
      const npc = container.createDiv('inkkeep-npc');
      const bubble = npc.createDiv('bubble');
      bubble.textContent = due.length > 0
        ? `${due.length} 个知识点等待复习`
        : '宫殿一切井然，继续探索吧';
      const avatar = npc.createDiv('avatar');
      avatar.textContent = '🏔️';
      npc.appendChild(bubble);
      npc.appendChild(avatar);
    }
  }

  showNodeCard(container: HTMLElement, node: KnowledgeNode) {
    container.querySelector('.inkkeep-card')?.remove();

    const card = container.createDiv('inkkeep-card');
    card.createEl('h3', { text: node.title });
    card.createEl('p', {
      text: `间隔 ${node.interval} 天 · 上次复习 ${
        node.lastReviewed
          ? new Date(node.lastReviewed).toLocaleDateString('zh-CN')
          : '从未'
      }`
    });

    const actions = card.createDiv('inkkeep-card-actions');
    const openBtn = actions.createEl('button', { text: '打开笔记', cls: 'inkkeep-btn-primary' });
    openBtn.onclick = () => {
      const f = this.app.vault.getAbstractFileByPath(node.filePath);
      if (f instanceof TFile) this.app.workspace.getLeaf().openFile(f);
    };

    const reviewBtn = actions.createEl('button', { text: '标记已读', cls: 'inkkeep-btn-secondary' });
    reviewBtn.onclick = async () => {
      const updated = sm2(node, 4);
      await this.plugin.saveNode(updated);
      card.remove();
      this.nodes = await this.plugin.loadNodes();
      this.renderRoam(container);
    };

    setTimeout(() => card.addClass('show'), 10);
  }

  // ── Train mode ────────────────────────────────────────────────────
  renderTrain(container: HTMLElement) {
    container.empty();
    const due = this.nodes.filter(isDue);
    const wrap = container.createDiv();
    wrap.style.cssText = 'padding:24px;max-width:420px;margin:0 auto;';

    if (due.length === 0) {
      wrap.createEl('h3', { text: '🎉 今日复习完成' }).style.color = '#e8e8e0';
      wrap.createEl('p', { text: '没有待复习的知识点，明天再来！' }).style.cssText = 'color:#555;margin-top:8px;';
      return;
    }

    const node = due[Math.floor(Math.random() * due.length)];
    wrap.createEl('div', { text: '待复习', cls: 'inkkeep-stat-box' }).style.cssText =
      'font-size:11px;color:#555;margin-bottom:12px;';

    const title = wrap.createEl('h2', { text: node.title });
    title.style.cssText = 'color:#fff;margin-bottom:8px;font-size:1.2rem;';
    wrap.createEl('p', { text: `上次间隔：${node.interval} 天` }).style.color = '#555';

    const grid = wrap.createDiv();
    grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:20px;';

    const ratings: Array<{ q: 0|1|2|3|4|5; label: string }> = [
      { q: 5, label: '轻松记得 ✓✓' },
      { q: 3, label: '想起来了 ✓' },
      { q: 1, label: '没想起来 ✗' },
    ];

    ratings.forEach(r => {
      const btn = grid.createEl('button', { text: r.label });
      btn.style.cssText = 'background:#1a1a1a;border:1px solid #2a2a2a;border-radius:8px;' +
        'color:#aaa;padding:10px;cursor:pointer;font-size:13px;';
      btn.onclick = async () => {
        const updated = sm2(node, r.q);
        await this.plugin.saveNode(updated);
        this.nodes = await this.plugin.loadNodes();
        this.renderTrain(container);
      };
    });
  }

  // ── Stats mode ────────────────────────────────────────────────────
  renderStats(container: HTMLElement) {
    container.empty();
    const panel = container.createDiv('inkkeep-stats-panel');

    const due = this.nodes.filter(isDue).length;
    const stats = [
      { label: '知识点总数', value: String(this.nodes.length) },
      { label: '待复习', value: String(due) },
      { label: '平均间隔(天)', value: this.nodes.length
        ? (this.nodes.reduce((s, n) => s + n.interval, 0) / this.nodes.length).toFixed(1)
        : '—' },
      { label: '已掌握(≥7天)', value: String(this.nodes.filter(n => n.interval >= 7).length) },
    ];

    stats.forEach(s => {
      const box = panel.createDiv('inkkeep-stat-box');
      box.createDiv({ text: s.label, cls: 'label' });
      box.createDiv({ text: s.value, cls: 'value' });
    });
  }

  async onClose() {}
}

// ── Main Plugin ───────────────────────────────────────────────────
export default class InkkeepPlugin extends Plugin {
  settings: InkkeepSettings = DEFAULT_SETTINGS;
  private dataKey = 'inkkeep-nodes';

  async onload() {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_PALACE, leaf => new PalaceView(leaf, this));

    this.addRibbonIcon('building', '笔墨流心', () => this.activatePalaceView());

    this.addCommand({
      id: 'open-palace',
      name: '打开学习宫殿',
      callback: () => this.activatePalaceView(),
    });

    this.addCommand({
      id: 'add-current-note',
      name: '将当前笔记加入宫殿',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (file) {
          if (!checking) this.addFileToNodes(file);
          return true;
        }
        return false;
      },
    });

    this.addSettingTab(new InkkeepSettingTab(this.app, this));
  }

  async activatePalaceView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_PALACE)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false) ?? workspace.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE_PALACE, active: true });
    }
    workspace.revealLeaf(leaf);
  }

  async loadNodes(): Promise<KnowledgeNode[]> {
    const data = await this.loadData();
    return (data?.[this.dataKey] as KnowledgeNode[]) ?? [];
  }

  async saveNode(node: KnowledgeNode) {
    const nodes = await this.loadNodes();
    const idx = nodes.findIndex(n => n.id === node.id);
    if (idx >= 0) nodes[idx] = node;
    else nodes.push(node);
    const data = (await this.loadData()) ?? {};
    data[this.dataKey] = nodes;
    await this.saveData(data);
  }

  async addFileToNodes(file: TFile) {
    const nodes = await this.loadNodes();
    if (nodes.find(n => n.filePath === file.path)) return;
    const node: KnowledgeNode = {
      id: file.path,
      title: file.basename,
      tags: [],
      lastReviewed: 0,
      interval: 0,
      easeFactor: 2.5,
      filePath: file.path,
    };
    nodes.push(node);
    const data = (await this.loadData()) ?? {};
    data[this.dataKey] = nodes;
    await this.saveData(data);
  }

  async loadSettings() {
    const data = (await this.loadData()) ?? {};
    const reminderDays = Number(data.reviewReminderDays);
    this.settings = {
      palaceTitle: typeof data.palaceTitle === 'string'
        ? data.palaceTitle
        : DEFAULT_SETTINGS.palaceTitle,
      reviewReminderDays: Number.isFinite(reminderDays) && reminderDays > 0
        ? reminderDays
        : DEFAULT_SETTINGS.reviewReminderDays,
      npcEnabled: typeof data.npcEnabled === 'boolean'
        ? data.npcEnabled
        : DEFAULT_SETTINGS.npcEnabled,
    };
  }

  async saveSettings() {
    const data = (await this.loadData()) ?? {};
    await this.saveData({
      ...data,
      palaceTitle: this.settings.palaceTitle,
      reviewReminderDays: this.settings.reviewReminderDays,
      npcEnabled: this.settings.npcEnabled,
    });
  }

  onunload() {}
}

// ── Settings Tab ──────────────────────────────────────────────────
class InkkeepSettingTab extends PluginSettingTab {
  plugin: InkkeepPlugin;
  constructor(app: App, plugin: InkkeepPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl('h2', { text: '笔墨流心 · 设置' });

    new Setting(containerEl)
      .setName('宫殿名称')
      .setDesc('显示在视图标题栏')
      .addText(text => text
        .setValue(this.plugin.settings.palaceTitle)
        .onChange(async v => {
          this.plugin.settings.palaceTitle = v;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('复习提醒天数')
      .setDesc('超过几天未复习时高亮建筑')
      .addSlider(slider => slider
        .setLimits(1, 30, 1)
        .setValue(this.plugin.settings.reviewReminderDays)
        .setDynamicTooltip()
        .onChange(async v => {
          this.plugin.settings.reviewReminderDays = v;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('看山 NPC')
      .setDesc('显示向导 NPC 气泡提示')
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.npcEnabled)
        .onChange(async v => {
          this.plugin.settings.npcEnabled = v;
          await this.plugin.saveSettings();
        }));
  }
}
