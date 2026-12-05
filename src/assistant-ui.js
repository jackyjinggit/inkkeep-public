/**
 * 笔墨流心 Inkkeep · 学习助手内容条目页（施工单H·H-2，12-02 队长裁定）
 *
 * 不再是对话窗：静态零后端站点不做聊天（连规则式对话壳也撤下，不出现假装能聊的输入框）。
 * 本页按你的进度承接「今日路线」面板迁出的内容条目卡：容器同名 #planBody（迁移≠删除，
 * selftest T11 分母同点），数据经 src/ui.js [H2:feed] 唯一投喂（__inkkeepPlanFeed），本页不自算第二份计划。
 * 点任意条目 = 复用既有详情卡 openBuilding()（殿堂介绍 + 原文节选 + 行动按钮），这套机器不重写。
 * 规则问答引擎 InkkeepAssistant 的纯函数原样保留导出（内核与单测消费），只是不再挂载对话 DOM。
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.InkkeepAssistantUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const HISTORY_KEY = 'inkkeep.assistant.history.v1';
  const HISTORY_LIMIT = 100;
  const QUICK_PROMPTS = Object.freeze([
    '今天复习什么？',
    '哪座殿堂最暗？',
    '上次自评怎么样？',
    '有没有观点冲突？',
    '我的自评校准怎么样？',
  ]);

  function normalizeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(-HISTORY_LIMIT).map(message => {
      if (!message || !['user', 'assistant'].includes(message.role)) return null;
      if (typeof message.text !== 'string' || !message.text.trim()) return null;
      if (typeof message.at !== 'string' || !Number.isFinite(Date.parse(message.at))) return null;
      return { role: message.role, text: message.text, at: message.at };
    }).filter(Boolean);
  }

  function loadHistory(storage) {
    if (!storage || typeof storage.getItem !== 'function') return [];
    try {
      const raw = storage.getItem(HISTORY_KEY);
      return raw ? normalizeHistory(JSON.parse(raw)) : [];
    } catch (_) {
      return [];
    }
  }

  function saveHistory(storage, history) {
    if (!storage || typeof storage.setItem !== 'function') throw new Error('浏览器存储不可用');
    storage.setItem(HISTORY_KEY, JSON.stringify(normalizeHistory(history)));
  }

  function browserStorage() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; }
    catch (_) { return null; }
  }

  function historyForOpen(current, storage) {
    if (!storage) return current;
    const stored = loadHistory(storage);
    return stored.length || !current.length ? stored : current;
  }

  function focusableWithin(container) {
    return [...container.querySelectorAll('button, input, [href], [tabindex]:not([tabindex="-1"])')]
      .filter(element => !element.disabled && typeof element.getClientRects === 'function' && element.getClientRects().length > 0);
  }

  function answerQuestion(question, options = {}) {
    const assistant = options.assistant || root.InkkeepAssistant;
    if (!assistant || typeof assistant.answer !== 'function') throw new Error('助手模块未加载');
    return assistant.answer(
      question,
      options.state || {},
      Array.isArray(options.signals) ? options.signals : [],
      options.data || {},
      options.tourCtx,
      { units: options.units, path: options.path || root.InkkeepPath },
    );
  }

  function mountAssistantUI() {
    if (typeof document === 'undefined' || document.getElementById('cy-assistant-overlay')) return;
    const top = document.querySelector('.top');
    if (!top) return;

    let button = document.getElementById('btnAssistant');
    if (!button) {
      button = document.createElement('button');
      button.className = 'btn';
      button.id = 'btnAssistant';
      button.textContent = '学习助手';
      const spacer = top.querySelector('.spacer');
      if (spacer) top.insertBefore(button, spacer);
      else top.appendChild(button);
    }

    const escHtml = value => String(value ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    /*H2:list:start*/
    /* 施工单H·H-2 条目页 overlay（smoke A28·③ 判据区）：对话控件（form/input/prompts/messages/clear）整体退役，
       换成零对话假象的条目列表。条目卡容器自「今日路线」面板同名迁来（#planBody）——迁移≠删除：
       selftest T11/T26 分母同点，卡片标记与元数据行（殿堂 · 方法 · 掌握 · 到期/新 · 练过次数）与旧面板版逐字段一致。
       数据唯一来源 = ui.js [H2:feed] 的 __inkkeepPlanFeed；本页不重算计划（不写第二份公式）。 */
    const overlay = document.createElement('div');
    overlay.id = 'cy-assistant-overlay';
    overlay.className = 'cy-assistant-overlay';
    overlay.innerHTML = `
      <section class="cy-assistant-panel" role="dialog" aria-modal="true" aria-label="学习助手">
        <header class="cy-assistant-head">
          <div>
            <div class="cy-assistant-kicker">PICK BY YOUR PROGRESS</div>
            <h3>学习助手</h3>
          </div>
          <button class="cy-assistant-x" id="cyAssistantClose" type="button" aria-label="关闭">✕</button>
        </header>
        <div class="cy-assistant-note">这里按你的进度挑内容，不是聊天窗口——零后端静态页，没有假装能聊的输入框。点任意条目打开详情卡（殿堂介绍 · 原文节选 · 行动按钮）。只读本机学习状态与信号 · 不联网 · 不编造出处。</div>
        <div class="cy-assistant-items">
          <div class="cy-group-head" id="cyStopHead" style="display:none"></div>
          <div id="cyStopItems"></div>
          <div class="cy-group-head">今日计划 · 到期优先</div>
          <div id="planBody" aria-label="按进度挑选的内容条目"></div>
        </div>
        <div class="cy-assistant-foot">
          <span id="cyAssistantRule" class="cy-assistant-status"></span>
        </div>
      </section>`;
    document.body.appendChild(overlay);
    /*H2:list:end*/

    const status = document.getElementById('cyAssistantRule');
    let previousFocus = null;
    let backgroundInert = [];

    function setBackgroundInert(value) {
      if (value) {
        backgroundInert = [...document.body.children].filter(element => element !== overlay && element.tagName !== 'SCRIPT');
        backgroundInert.forEach(element => { element.inert = true; });
      } else {
        backgroundInert.forEach(element => { element.inert = false; });
        backgroundInert = [];
      }
    }

    function close() {
      if (!overlay.classList.contains('show')) return;
      overlay.classList.remove('show');
      setBackgroundInert(false);
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    }

    function open() {
      previousFocus = document.activeElement;
      // 施工单D·N1（12-01 PR #44 引入，T20@375 确定性红灯）：助手弹层与「今日路线」面板互斥——
      // 开助手先收起线路面板（入口仍在顶栏），消除「助手全屏压住起线入口（F-5 后=线路站点 1；旧独立起线钮已退役）= 真实用户无法起线」的遮挡态。
      if (typeof collapsePlan === 'function') collapsePlan();
      renderItems();
      overlay.classList.add('show');
      setBackgroundInert(true);
      const first = overlay.querySelector('.cy-assistant-x');
      if (first) first.focus({ preventScroll: true });
    }

    function openUnit(unitId) {
      const unit = typeof byId !== 'undefined' ? byId[unitId] : null;
      if (!unit || typeof openBuilding !== 'function') return;
      openBuilding(unit.buildingId, unit.id, unit.method);
      close();
    }

    /* ── 条目列表渲染（唯一入口 renderItems；ui.js refreshUI 与本文件 open/mount/tour.onState 共用）── */
    function renderItems() {
      const host = document.getElementById('planBody');
      if (!host) return;
      const feed = root.__inkkeepPlanFeed || null;
      const ranked = feed && Array.isArray(feed.ranked) ? feed.ranked : [];
      const done = feed && feed.doneToday instanceof Set ? feed.doneToday : new Set();
      host.innerHTML = ranked.map(u => {
        const un = typeof getUnit === 'function' ? getUnit(u.id) : {};
        const n = (un.history || []).length;
        const mn = typeof METHODS !== 'undefined' && METHODS[u.method] ? METHODS[u.method].name : String(u.method || '');
        return `<div class="task go" data-go="${escHtml(u.id)}">
          <div class="t">${escHtml(u.title).slice(0, 42)}</div>
          <div class="m"><em>${escHtml(u.buildingLabel)}</em><em>${escHtml(mn)}</em>
            <span>掌握 ${escHtml(un.mastery)}</span><span>${un.nextReview ? (typeof isDue === 'function' && isDue(un) ? '今天到期' : String(un.nextReview).slice(5, 10) + ' 复习') : '新'}</span>
            ${done.has(u.id) ? '<span class="done">· 今天练过 ' + n + '</span>' : n ? '<span>· 历史 ' + n + '</span>' : ''}</div></div>`;
      }).join('') || '<div class="empty">当前快照里没有到期或待练的真实条目——52 条内容都在库里，可从各殿堂自由选读（此处不造候选）。</div>';
      host.querySelectorAll('[data-go]').forEach(el => { el.onclick = () => openUnit(el.dataset.go); });
      if (status) {
        status.textContent = feed
          ? `路线规则：到期 → 今天还没练的 → 掌握度低 · 每日最多 ${feed.limit} 站 · 当前计划 ${feed.plannedCount} 站 · 延后 ${feed.deferredCount} 站`
          : '计划通道未就绪（首帧兜底，refreshUI 后自动填充）';
      }
      renderStopItems();
    }

    // 当前站条目：起线后把所在线路站的真实内容置顶成组（未起线不显示该组，不造「当前站」）
    function renderStopItems() {
      const head = document.getElementById('cyStopHead');
      const stopHost = document.getElementById('cyStopItems');
      if (!head || !stopHost) return;
      const LY = (typeof LAYOUT !== 'undefined' ? LAYOUT : root.InkkeepLayout) || null;
      const t = typeof tour !== 'undefined' ? tour : root.tour;
      const st = t && t.state;
      if (!st || st.mode !== 'route' || !LY || !LY.route) { head.style.display = 'none'; stopHost.innerHTML = ''; return; }
      const bid = LY.route.order[st.station];
      const b = (typeof DATA !== 'undefined' ? DATA.buildings : []).find(x => x.id === bid);
      if (!b) { head.style.display = 'none'; stopHost.innerHTML = ''; return; }
      head.style.display = '';
      head.textContent = `当前站 · ${b.label}（第 ${st.station + 1}/${LY.route.order.length} 站）`;
      const items = b.items.filter(i => i.verification?.status !== 'unverified').slice(0, 5);
      stopHost.innerHTML = items.map(i => {
        const un = typeof getUnit === 'function' ? getUnit(i.id) : {};
        return `<button class="cy-stopitem" type="button" data-go="${escHtml(i.id)}"><span>${escHtml(i.title).slice(0, 40)}</span><em>掌握 ${escHtml(un.mastery ?? 0)}</em></button>`;
      }).join('') || '<div class="empty">该殿堂内容正在重新核对，暂不列条目</div>';
      stopHost.querySelectorAll('[data-go]').forEach(el => { el.onclick = () => openUnit(el.dataset.go); });
    }

    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    // 施工单D·N1 反向通道：今日路线展开时经此钩子收起助手（expandPlan 调用），两面板互斥不成对死角。
    root.__inkkeepAssistantClose = close;
    // 施工单H·H-2 唯一渲染入口：ui.js refreshUI 投喂后经此重绘（首帧未 mount 时 refreshUI 只写 feed，挂载即自渲染）。
    root.__inkkeepAssistantRenderItems = renderItems;
    overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = focusableWithin(overlay);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    document.getElementById('cyAssistantClose').addEventListener('click', close);
    button.addEventListener('click', open);

    if (typeof tour !== 'undefined' && tour && typeof tour.onState === 'function') tour.onState(() => { if (overlay.classList.contains('show')) renderStopItems(); });
    renderItems();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAssistantUI);
    else mountAssistantUI();
  }

  return Object.freeze({
    HISTORY_KEY,
    HISTORY_LIMIT,
    QUICK_PROMPTS,
    normalizeHistory,
    loadHistory,
    saveHistory,
    browserStorage,
    historyForOpen,
    focusableWithin,
    answerQuestion,
    mountAssistantUI,
  });
});
