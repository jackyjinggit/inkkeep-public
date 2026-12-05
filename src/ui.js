/* ══════════════ UI ══════════════ */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function toast(t) { const x = $('#toast'); x.textContent = t; x.classList.add('show'); setTimeout(() => x.classList.remove('show'), 2100); }

/* ── M-14（11-30 试玩优先）左下引导卡「世界此刻全暗」强制关闭 ──
 * 病根（线上截图 + 会议纪要实证）：旧版只有「去练第一条」没有 ✕，且 refreshUI 每次都按
 * signals.length===0 重设 show —— 任何刷新/状态变化都会把它拽回来，正是「关不掉/卡死」的来源。
 * 现在：✕ 一次性持久关闭（localStorage inkkeep.darkhint.v1），关掉后 refreshUI 不得再自动拉起；
 * 再打开的唯一入口 = 顶栏「重看演示」（restart() 复位标记）。 */
const HINT_KEY = 'inkkeep.darkhint.v1';
function hintDismissed() { try { return !!(JSON.parse(localStorage.getItem(HINT_KEY) || '{}').dismissed); } catch { return false; } }
function setHintDismissed(v) { try { localStorage.setItem(HINT_KEY, JSON.stringify({ dismissed: !!v })); } catch { /* 隐私模式：本次会话内生效即可 */ } }

function refreshUI() {
  refreshWorld();
  const lc = worldLinkCount();
  const due = UNITS.filter(u => isDue(getUnit(u.id)));
  const learned = UNITS.filter(u => (state[u.id]?.history || []).length);
  const avg = learned.length ? Math.round(learned.reduce((s, u) => s + getUnit(u.id).mastery, 0) / learned.length) : 0;
  const today = new Date().toISOString().slice(0, 10);
  const practicedToday = UNITS.filter(u => (state[u.id]?.history || []).some(h => h.ts.slice(0, 10) === today));
  const doneToday = new Set(practicedToday.map(u => u.id));
  const plan = InkkeepPath.dailyPlan({ state, signals, links: DATA.links, data: DATA, units: UNITS, limit: 5, isDue });
  $('#hud').innerHTML = `
    <div class="kpi"><div class="v">${UNITS.length}</div><div class="k">知乎真实观点条目</div></div>
    <div class="kpi ${due.length ? 'warn' : ''}"><div class="v">${due.length}<span style="font-size:12px;color:#5f7085"> · 今日计划 ${plan.plannedCount}</span></div><div class="k">到期（含今天练过的）</div></div>
    <div class="kpi"><div class="v">${practicedToday.length}</div><div class="k">今日已练</div></div>
    <div class="kpi"><div class="v">${avg}</div><div class="k">平均掌握度</div></div>
    <div class="kpi"><div class="v">${signals.length}</div><div class="k">学习信号</div></div>
    <div class="kpi"><div class="v">${lc.dataEdges}<span style="font-size:12px;color:#5f7085"> + ${lc.chunkEdges}</span></div><div class="k">双链（数据边 + 学出来的组块边）</div></div>`;
  $('#statBadge').innerHTML = `建筑 <b>${DATA.buildings.length}</b> · 条目 <b>${UNITS.length}</b>`;
  // 使用主分支的今日路线，并排除未通过核对的内容。
  const ranked = plan.items.map(item => byId[item.unitId]).filter(u => u && u.verification?.status !== 'unverified');
  /*H2:feed:start*/
  /* 施工单H·H-2（12-02 队长裁定）：内容条目卡整体迁出「今日路线」面板 →「学习助手」页。
   * 迁移≠删除：条目容器同名 #planBody 落在助手 overlay（selftest T11 分母同点不变）；refreshUI 仍是
   * 计划的唯一计算点，本区只投喂（ranked + doneToday + 计划元数据经 __inkkeepPlanFeed 交给助手渲染），
   * 不再持有任何条目 DOM。首帧助手尚未 mount 时渲染钩子不存在——assistant-ui 挂载时自渲染一次兜底。 */
  globalThis.__inkkeepPlanFeed = { ranked, doneToday, plannedCount: plan.plannedCount, limit: plan.limit, deferredCount: plan.deferredCount };
  if (typeof globalThis.__inkkeepAssistantRenderItems === 'function') globalThis.__inkkeepAssistantRenderItems();
  /*H2:feed:end*/
  // 空状态提示：第一次打开时世界是黑的，如实说明原因并给入口（不造假数据点亮）
  // M-14：受 hintDismissed 控制——用户 ✕ 关掉后，任何 refreshUI 都不得把它自动拽回来（自动回归＝失控感主源）。
  $('#darkHint').classList.toggle('show', signals.length === 0 && !hintDismissed());
  syncOverlayExclusion();   // F-8：引导卡在位状态每次刷新后都重新同步互斥（收条带/回原位）
  $('#hintGo').onclick = () => {
    // H-2：条目卡已迁往助手页，面板内不再有 [data-go] DOM——「去练第一条」改读唯一投喂通道的第一条（动作仍复用 openBuilding）。
    const feed = globalThis.__inkkeepPlanFeed;
    const first = feed && feed.ranked && feed.ranked[0];
    if (first) openBuilding(first.buildingId, first.id, first.method);
  };
}
$('#hintClose').onclick = () => {
  setHintDismissed(true);
  $('#darkHint').classList.remove('show');
  syncOverlayExclusion();   // F-8：引导卡收起后解除互斥，面板回到常规位
  toast('引导卡已关闭 · 不会再自动弹出；顶栏「重看演示」可再打开');
};
/*A24:planregime:start*/
/* 移动方式单一状态源：movePick 选择器写入，btnRoute / 站点列表 / 横屏一键起线共用（不另开第二条起线路径）。 */
let currentMoveId = 'shoulder';
function currentMove() { return currentMoveId; }
/* ── 施工单D（12-01 界面收口）面板开合唯一入口 + 横屏档判定 ──
 * C-7/C-9 把「面板开合」变成有状态的行为（aria-expanded、body.landscape-tour 一键起线、收起后入口常驻），
 * 所有开合必须经 expandPlan/collapsePlan/togglePlan 三点，aria-expanded 与真实可见态不得漂移
 * （selftest T22 与 smoke A24 判据源即本锚点区间）。
 * 横屏档判定出处：LAYOUT.ui.landscape（orientation:landscape 且（粗指针 或 高度≤maxHeightPx））——
 * 1440×900 桌面（fine 指针）不落入本档，保持旧「点按钮弹面板」交互（N3 口径见 docs 实施偏差）。 */
function isLandscapeTour() {
  const LS = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.landscape) || { maxHeightPx: 560 };
  const land = typeof matchMedia === 'function' && matchMedia('(orientation: landscape)').matches;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return land && (coarse || innerHeight <= Number(LS.maxHeightPx));
}
function syncLandscapeRegime() {
  const on = isLandscapeTour();
  document.body.classList.toggle('landscape-tour', on);
  const stops = document.getElementById('btnPlanStops');
  if (stops) stops.setAttribute('aria-hidden', String(!on));
}
function expandPlan() {
  const p = document.getElementById('plan');
  if (!p) return;
  p.style.display = 'block';
  const b = document.getElementById('btnPlan');
  if (b) { b.setAttribute('aria-expanded', 'true'); b.classList.add('on'); }   // C-8：选中态（字重+下划线）必须与真实展开态一致
  closeDataMenu();
  if (typeof globalThis.__inkkeepAssistantClose === 'function') globalThis.__inkkeepAssistantClose();   // N1（12-01）：助手弹层 × 线路面板互斥——开面板先关助手
  anchorPlanLayer();   // 施工单F·F-4：面板贴触发件（先于互斥同步量矩形，条带让位按锚定后的真实左缘算）
  syncOverlayExclusion();
}
function collapsePlan() {
  const p = document.getElementById('plan');
  if (!p) return;
  p.style.display = 'none';
  const b = document.getElementById('btnPlan');
  if (b) { b.setAttribute('aria-expanded', 'false'); b.classList.remove('on'); }
  syncOverlayExclusion();
}
/*F4:anchor:start*/
/* ── 施工单F·F-4 弹层锚定唯一函数（12-01 队长 17:19 截图：面板左缘 x≈87 vs 钮左缘 x≈10，既有闸没查过 left＝假绿）──
 * 今日路线面板 / 数据出处菜单 / 环境弹层 三个弹层**共用这一个函数**，不各写一份（smoke A26·⑥ grep 对账：
 * 定义 1 处、调用 ≥3 处，任何第二份 left 夹取实现出现即红）。判据规格 = C-1（Material/HIG 口径）：
 *   优先左对齐 menu.left = trigger.left；越界时改「贴 trigger 右缘」（仍无死列）；极端放不下按视口夹取（viewportPad 留白）。
 *   垂直 side='below' 时 menu.top − trigger.bottom ≤ maxTopPx；'above' 镜像；'h'/'keep' 只管水平
 *   （横屏档面板整列贴右、F-8 条带档 top 由 syncOverlayExclusion 决定——这两档的垂直锚点是既有裁定，本函数不越权改）。
 * 阈值全部读 LAYOUT.ui.panelAnchor（enabled=false 即整体停用=变异自证开关）；达成证据 = selftest T24 五档真矩形。 */
function anchorMenu(menuEl, triggerEl, opts = {}) {
  const A = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.panelAnchor) || {};
  if (!A.enabled || !menuEl || !triggerEl) return null;
  const pad = Number(A.viewportPadPx) || 8;
  const gap = Math.min(Number(A.maxTopPx) || 8, 8);
  const op = menuEl.offsetParent ? menuEl.offsetParent.getBoundingClientRect() : { left: 0, top: 0, bottom: 0 };
  const tr = triggerEl.getBoundingClientRect();
  menuEl.style.right = 'auto';
  menuEl.style.left = (tr.left - op.left).toFixed(1) + 'px';           // ① 优先左对齐
  let mr = menuEl.getBoundingClientRect(), mode = 'left';
  if (mr.right > innerWidth - pad) {                                    // ② 越界：贴触发件右缘
    menuEl.style.left = (tr.right - mr.width - op.left).toFixed(1) + 'px';
    mr = menuEl.getBoundingClientRect(); mode = 'right';
  }
  if (mr.left < pad) {                                                  // ③ 仍越界（极窄）：视口夹取兜底
    menuEl.style.left = (pad - op.left).toFixed(1) + 'px';
    mr = menuEl.getBoundingClientRect(); mode = 'viewport';
  }
  if (opts.side === 'below') menuEl.style.top = (tr.bottom + gap - op.top).toFixed(1) + 'px';
  else if (opts.side === 'above') menuEl.style.bottom = (op.bottom - tr.top + gap).toFixed(1) + 'px';
  return { mode, dLeft: mr.left - tr.left, dRight: mr.right - tr.right, rect: mr, trigger: tr };
}
// 面板层锚定入口：触发件按档位取（横屏档=次级选站钮 #btnPlanStops，其余=今日路线钮）；垂直只动「钮下展开」的常规档。
function anchorPlanLayer() {
  const p = document.getElementById('plan');
  if (!p || getComputedStyle(p).display === 'none') return null;
  const land = isLandscapeTour();
  const trig = land ? document.getElementById('btnPlanStops') : document.getElementById('btnPlan');
  if (!trig) return null;
  // 横屏档：面板整列在触发件上方贴右缘（C-9 裁定，E-1 几何），只锚水平；
  // 竖窄条带档：top 由 syncOverlayExclusion 让位引导卡条带（F-8 裁定），只锚水平；
  // 常规档（桌面/宽屏无条带）：水平 + menu.top = trigger.bottom + ≤8px（C-1 全式）。
  const stripActive = document.getElementById('darkHint')?.classList.contains('dh-strip');
  return anchorMenu(p, trig, { side: land || stripActive ? 'h' : 'below' });
}
// resize 时把当前在场的弹层重新贴触发件（面板经 syncOverlayExclusion→anchorPlanLayer；菜单/环境各自接线）
addEventListener('resize', () => {
  const dm = document.querySelector('#dataMenu');
  const db = document.querySelector('#btnDataMenu');
  if (dm && db && dm.classList.contains('open')) anchorMenu(dm, db, { side: 'below' });
});
/*F4:anchor:end*/
// 初始态对齐：模板里 btnPlan 静态带 .on（桌面默认可见面板），窄屏/横屏 CSS 折叠时入口不得假装选中
(() => {
  const p = document.getElementById('plan'), b = document.getElementById('btnPlan');
  if (p && b) { const open = getComputedStyle(p).display !== 'none'; b.classList.toggle('on', open); b.setAttribute('aria-expanded', String(open)); }
})();
addEventListener('resize', syncLandscapeRegime);
addEventListener('orientationchange', syncLandscapeRegime);
if (typeof tour !== 'undefined' && tour.onState) tour.onState(syncLandscapeRegime);   // 导览条建/拆后重挂「选站」次级入口
if (typeof document !== 'undefined' && document.readyState !== 'loading') syncLandscapeRegime();
else addEventListener('DOMContentLoaded', syncLandscapeRegime);
// 施工单D·C-8（12-01）：去边框降噪开关走 LAYOUT.ui.hudChromeless.enabled（写死即未完成）；
// 视觉收边距的同时命中区由 ui.css coarse 档 min 尺寸撑住——去边框≠缩入口。
(() => {
  const HC = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.hudChromeless) || {};
  document.body.classList.toggle('chromeless', !!HC.enabled);
  // 施工单F·F-3b（12-01）：底部「离线内容快照…」信任行去底去边框（纯文字 + 字重/text-shadow 托可读）。
  // 只切视觉壳，不碰文本节点本体（信任信号 11-29 裁定常驻）；真源 LAYOUT.ui.snapshot.chromeless。
  const SN = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.snapshot) || {};
  document.body.classList.toggle('snapshot-chromeless', SN.chromeless === true);
})();

/* ── 施工单D·C-7/C-9「今日路线」入口（12-01）──
 * 竖屏（含 ≤700 折叠档）：toggle 面板（入口不减，A22⑤）。
 * 横屏档：点「今日路线」= 一键起线，不弹面板（C-9）；面板经顶栏「选站」次级入口展开。
 * btnPlan 上挂 aria-expanded（C-7 断言①的载体）。 */
$('#btnPlan').onclick = () => {
  const p = $('#plan');
  if (!p) return;
  if (isLandscapeTour()) {
    if (tour.state.mode) { toast('导览进行中 · 点「选站」换站'); return; }   // 二次点击不得重跑线路（进度重置违例，C-9 断言②同源纪律）
    // 施工单E·E-1（12-01 横屏 900×420/844×390 T21 实证）：一键起线与 expandPlan 同类互斥——
    // 助手全屏层（#cy-assistant-overlay z55 inset:0）不先关，起线后顶栏/环境条全部被它吃掉命中。
    closeDataMenu();
    if (typeof globalThis.__inkkeepAssistantClose === 'function') globalThis.__inkkeepAssistantClose();
    collapsePlan();
    try { tour.start('route', { move: currentMove() }); toast('横屏一键起线 · 点「选站」换站'); }
    catch { toast('3D 不可用，无法起线'); }
    return;
  }
  const show = getComputedStyle(p).display === 'none';  // F-8：按真实可见态判断——窄屏 CSS 媒体查询把 .plan 折叠成 display:none 时，旧写法（inline ''≠'none'）首轮点击是空转
  if (show) expandPlan(); else collapsePlan();
};
// 顶栏次级「选站」入口（仅横屏档可见，template #btnPlanStops）：展开面板 = 选站仍可达（C-9 断言②）
(() => {
  const b = document.getElementById('btnPlanStops');
  if (b) b.onclick = () => {
    const p = $('#plan');
    if (p && getComputedStyle(p).display !== 'none') collapsePlan(); else expandPlan();
  };
})();
/*A24:planregime:end*/

/* ── M-13（清单 #3/#4）「数据与出处」折叠菜单 ──
 * 顶栏只留一个带 ▾ 的按钮；徽章（数据源快照、建筑·条目）与左侧 6 张 KPI 数据列全部收进这里，
 * 默认收起（原左上常驻列退役）。可核查性的折中一行 = 左下角 provenance-hud 常驻（PROVENANCE_LINE 常量，
 * 见下方场景控制 IIFE；队长若裁定全隐，改那一处常量即可，此处不做二次决定）。 */
let closeDataMenu = () => {};
(() => {
  const btn = document.querySelector('#btnDataMenu');
  const menu = document.querySelector('#dataMenu');
  if (!btn || !menu) return;
  closeDataMenu = () => { menu.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', e => {
    e.stopPropagation();
    const open = !menu.classList.contains('open');
    menu.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    if (open) {
      collapsePlan();   // M-13：菜单与面板互斥展开（A24：改走唯一收口，btnPlan aria-expanded 不漂移）
      anchorMenu(menu, btn, { side: 'below' });   // 施工单F·F-4：与今日路线面板同一锚定函数（优先左对齐、越界贴右缘），禁 CSS 右锚+自算第二份
    }
  });
  document.addEventListener('click', e => { if (menu.classList.contains('open') && !e.target.closest('#dataMenuWrap')) closeDataMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDataMenu(); });
})();

/* ── M-13（清单 #5·施工单E·E-4 后真源=LAYOUT.ui.moves，现算不写死）今日路线 → 移动方式分支：越肩 / 传送 ──
 * 选择器只决定 opts.move 传给同一个 tour.start('route', opts)（与 selftest/_step 同源，不另开路）；
 * 无人机俯瞰不在此列（它是总览视角非移动方式，11-29 裁定留待队长定，不混进分支）。
 * F-1（11-30）：面板补线路站点顺序列表——站序读 LAYOUT.route.order（真源，不硬编码站名数组），
 * 中文名读 DATA.buildings.label；点任意站复用已实现的传送路径 jumpTo(bid, { teleport: true })：
 * 导览中 = 接管到该站继续走（线路不结束），未起线 = 先起线再点名（「从这里开始看」）。 */
/*A21:stops:start*/
// 渲染 8 站顺序列表 + 进度一行。cur = 当前站序号（0 起）；-1/缺省 = 未起线。判据：smoke A21·①② 真跑本函数。
// 施工单F·F-5：未起线态首站自带「· 点击起线」后缀（LAYOUT.ui.startLine.idleSuffix）+ 进度行指路，
// 独立起线钮退役后不出现「没有起线入口」的真空（T25 真矩形断言）。
function renderStopList(host, prog, cur) {
  if (!host || typeof LAYOUT === 'undefined' || !LAYOUT.route) return;
  const order = LAYOUT.route.order;
  const SL = ((LAYOUT.ui || {}).startLine) || {};
  const suffix = typeof SL.idleSuffix === 'string' ? SL.idleSuffix : '';
  host.innerHTML = order.map((bid, k) => {
    const b = DATA.buildings.find(x => x.id === bid);
    const idleMark = (cur < 0 && k === 0) ? suffix : '';
    return `<button class="stopbtn${k === cur ? ' on' : ''}" type="button" data-stop="${bid}" data-idx="${k}"><i>${k + 1}</i><span>${b ? b.label : bid}${idleMark}</span></button>`;
  }).join('');
  if (prog) {
    const first = DATA.buildings.find(x => x.id === order[0]);
    prog.textContent = (cur >= 0 && cur < order.length) ? `第 ${cur + 1}/${order.length} 站` : `未起线 · 点首站「${first ? first.label : order[0]}」即起线（共 ${order.length} 站）`;
  }
}
/*A21:stops:end*/
(() => {
  const pick = document.querySelector('#movePick');
  if (!pick) return;
  let move = 'shoulder';
  // T-7：tooltip/引导文案同步 LAYOUT.ui.moves（「角色不入画，镜头贴水面第一视角沿河」——素材无坐船姿态，禁写坐船宣称）
  if (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.moves) {
    pick.querySelectorAll('[data-move]').forEach(x => {
      const m = LAYOUT.ui.moves[x.dataset.move];
      if (m) { x.textContent = m.label; x.title = m.hint || ''; }
    });
  }
  pick.addEventListener('click', e => {
    const b = e.target.closest('[data-move]');
    if (!b) return;
    move = b.dataset.move;
    currentMoveId = move;   // A24：横屏一键起线与站点列表共用同一选择
    pick.querySelectorAll('[data-move]').forEach(x => x.classList.toggle('on', x === b));
  });
  // 施工单F·F-5（12-01 队长令）：独立「起线」钮（旧 #btnRoute）退役——起线入口 = 下方线路站点第 1 站，
  // 走同一个 stopList 点击处理器（tour.start('route') + jumpTo，A21/A26·⑧ 台账），不新增第二条起线路径。
  // F-1 站点列表：点击复用传送路径接管；进度与高亮经 tour.onState 同步（与讲解放行同一 ping 源）
  const list = document.querySelector('#stopList');
  const prog = document.querySelector('#stopProgress');
  const syncStops = () => {
    const st = tour.state;
    renderStopList(list, prog, st.mode === 'route' ? st.station : -1);
  };
  if (list) {
    list.addEventListener('click', e => {
      const b = e.target.closest('.stopbtn'); if (!b) return;
      const bid = b.dataset.stop;
      try {
        if (tour.state.mode !== 'route') tour.start('route', { move });   // 未起线：等价「从这里开始看」
        if (!tour.jumpTo(bid, { teleport: true })) { toast('该站点不在线路上'); return; }
        syncStops();
        const st = tour.state;
        // 施工单D·C-7（12-01 队长真机截图令）：窄屏与横屏档「点站点 = 收起面板 + 从该站起线」一步完成。
        // 入口不减少：今日路线钮常驻（收起后 aria-expanded=false，再点可再展开）；阈值读 LAYOUT.ui.planCollapse。
        const PC = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.planCollapse) || { narrowPx: 700, keepLastStop: false };
        if (innerWidth <= Number(PC.narrowPx) || isLandscapeTour()) {
          if (PC.keepLastStop) {
            const bp = document.getElementById('btnPlan');
            if (bp) bp.dataset.lastStop = String(st.station + 1);   // 收起态在入口上留最后所选站名（可观测，不改文案防 T18 钮宽漂移）
          }
          collapsePlan();
        }
        toast(`已传送到第 ${st.station + 1}/${st.stations} 站 · 线路继续`);
      } catch { toast('3D 不可用，无法飞到该站（内容列表仍可逐条点）'); }
    });
    tour.onState(syncStops);
    syncStops();
  }
})();

/*A22:overlay:start*/
/* ── F-8（11-30 负责人线上截图实证）窄屏浮层互斥 ──
 * 缺陷：400px 下左下引导卡与右侧「今日路线」面板（含 F-1 站点列表）叠压——✕ 与「去练第一条」
 * 被面板盖住 = 看得见点不到（实测相交：✕×面板 909px²、主按钮×面板 5481px²，elementFromPoint 双双不命中）。
 * 策略（选定「引导卡收为一行条带 + 面板顶到条带下方」，两入口都不藏）：
 *   窄屏（≤LAYOUT.ui.overlay.narrowPx）且引导卡与面板**同时在场**时，引导卡收起正文、压成一行条带
 *   （标题省略号 + 「去练第一条」+ ✕ 恒可见可点），面板从条带下沿起排、高度限到底部场景控制条上方；
 *   任一层不在场即整体复位。信息量不减少：正文随面板关闭可回看，站点列表与今日路线条目全部保留。
 * 定位全部按**真实渲染矩形**（getBoundingClientRect）由本函数写 inline，CSS 只管条带外观；
 * 达成证据 = selftest T19 浏览器真矩形 + 400/1440 真机截图，smoke A22 只断言本机制存在。 */
function syncOverlayExclusion() {
  const O = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.overlay) || { narrowPx: 700, stripGap: 8, planGap: 8, bottomReserve: 12 };
  const hint = document.getElementById('darkHint');
  const pnl = document.getElementById('plan');
  if (!hint || !pnl) return;
  const reset = () => {
    hint.classList.remove('dh-strip');
    ['top', 'left', 'right', 'bottom'].forEach(k => { hint.style[k] = ''; });
    ['top', 'maxHeight'].forEach(k => { pnl.style[k] = ''; });
  };  const planOpen = getComputedStyle(pnl).display !== 'none';
  // 施工单E·E-1（12-01）：横屏档（body.landscape-tour，C-9 判定态）引导卡**恒收条带**——
  // 900×420 下 innerWidth>narrowPx，旧条件不触发条带，整卡（h≈193）压住环境弹层 4/5 钮（T21 D02 实证）；
  // 横屏高度预算本就容不下整卡。开关走 LAYOUT.ui.landscape.stripHint（写死即未完成）。
  const LSZ = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.landscape) || {};
  const land = document.body.classList.contains('landscape-tour') && LSZ.stripHint !== false;
  const strip = hint.classList.contains('show') && !document.body.classList.contains('mia-intro-on')
    && (land || (innerWidth <= Number(O.narrowPx) && planOpen));
  if (!strip) { reset(); anchorPlanLayer(); return; }   // F-4：非条带档面板经唯一锚定函数贴触发件（reset 清 top 后重新落）
  const topbar = document.querySelector('.top');
  hint.classList.add('dh-strip');
  ['left', 'right', 'bottom'].forEach(k => { hint.style[k] = ''; });
  hint.style.top = ((topbar ? topbar.getBoundingClientRect().bottom : 86) + O.stripGap) + 'px';
  if (land && planOpen) {
    // 施工单E·E-1（12-01 横屏几何）：横屏高度容不下「条带在上 + 面板在下」（条带 60 + 面板内容 ≥270 > 420−65）。
    // 改「条带居左、面板保持贴右整列」：条带右缘收进面板左缘之外（实测 plan rect left 现算，不写死宽度），
    // 面板 top 走 CSS（顶栏下方起排），只压 maxHeight 到视口底/真相交层之上——8 站 4 行 44px 全部在屏可点。
    // 横屏档 .ui 已整层抬到导览条之上（ui.css E-1 段），导览条不再作为限高分母（390 高下限高地板 140 必与条相交）。
    const prC0 = (anchorPlanLayer() || {}).rect;   // F-4：先贴触发件锚定水平，再按锚定后的真实左缘让位条带（顺序反了=按旧右锚位算让位）
    const prC = prC0 || pnl.getBoundingClientRect();
    if (prC.width > 0) hint.style.right = Math.max(8, innerWidth - prC.left + O.planGap).toFixed(1) + 'px';
    pnl.style.top = '';
    const planTop = prC.top;
    const av = avoidTops(planTop, prC, true);
    const lim2 = Math.min(innerHeight - O.bottomReserve, av.length ? Math.min(...av) - O.bottomReserve : Infinity);
    pnl.style.maxHeight = Math.max(140, lim2 - planTop) + 'px';
    return;
  }
  const planTop = hint.getBoundingClientRect().bottom + O.planGap;
  pnl.style.top = planTop + 'px';
  anchorPlanLayer();   // F-4：条带档 top 归本函数（让位引导卡），水平同样走唯一锚定函数
  // 底部预留：让开场景控制条 / 可核查行 / 导览条（实测顶边，不估高度）。
  // 施工单D·D01/D02（12-01）：环境弹层展开时纳入避让分母（关闭态零高自然出局），面板不再压住弹层钮。
  // 施工单E·E-1（12-01 横屏诊断）：避让增加**水平投影相交**前置条件——900×420 下环境条/出处行贴左
  // （x16–154），面板贴右（x612–880）本不相交，旧口径无差别压顶（限高只剩 140，站点行被 overflow 裁出盒外、
  // 中心点穿到 canvas = T19/T20 横屏红的几何本体）。真正挡面板的导览条/弹层（水平相交）仍全额避让。
  const pr = pnl.getBoundingClientRect();
  const av = avoidTops(planTop, pr, false);
  const lim = Math.min(innerHeight - O.bottomReserve, av.length ? Math.min(...av) - O.bottomReserve : Infinity);
  pnl.style.maxHeight = Math.max(140, lim - planTop) + 'px';
  function avoidTops(planTop, planRect, landscapeRegime) {
    return ['.world-controls', '.provenance-hud', '#tourBar', '.scene-settings-body']
      .filter(s => !(landscapeRegime && s === '#tourBar'))   // 横屏档 .ui 已整层抬过导览条（ui.css E-1），不再限高
      .map(s => document.querySelector(s))
      .filter(el => el && (el.id !== 'tourBar' || el.classList.contains('show')))   // 导览条只在出现时让位
      .map(el => el.getBoundingClientRect())
      .filter(r => r.height > 0 && r.top > planTop && r.right > planRect.left + 0.5 && r.left < planRect.right - 0.5)   // 只让开水平真相交的层
      .map(r => r.top);
  }
}
addEventListener('resize', syncOverlayExclusion);
/*A22:overlay:end*/

/* ── 建筑面板 ── */
let curBuilding = null, curMethod = null, curUnit = null;
const hallLearningNotes = {
  feynman:'这里不设讲台，对面只留一排空座。试着不用术语，向一个初学者解释你刚看到的观点。',
  spaced:'钟塔提醒你安排下一次复习。比较不同的复习间隔，再看看自己的下一次复习何时到期。',
  chunking:'藏书阁的分区对应知识组块。选出几条相关观点，用一个有意义的标签把它们连起来。',
  recall:'练习场留出的空地像一道被遮住的题。先合上原文，用自己的话写下记得的内容，再揭开对照。',
  pkm:'双链回廊连接原本分开的信息。比较两条笔记或观点，找出一条值得保留的联系。',
  ai:'辩台把不同立场放在同一处。阅读观点后，写下你暂时相信什么，以及还需要什么证据。',
  longtext:'穹顶下聚集的是长文。选一段读完，合上原文回忆作者的论点，再打开核对。',
  question:'圆亭围坐，象征同一道问题可以有不同答案。试着指出两条回答真正分歧在哪。'
};
function openBuilding(bid, unitId, methodId) {
  const original = DATA.buildings.find(b => b.id === bid);
  if (!original) return;
  if (typeof ensureHallModel === 'function') ensureHallModel(bid);   // M-14 按需加载：进哪座殿堂，补拉哪座的模型
  curBuilding = {...original, items: original.items.filter(i => i.verification?.status !== 'unverified')};
  if (!curBuilding.items.length) { toast('该殿堂内容正在重新核对，请选择其他内容'); return; }
  if (unitId && !curBuilding.items.some(i => i.id === unitId)) { toast('该内容正在重新核对'); return; }
  curMethod = methodId || curBuilding.defaultMethod;
  curUnit = unitId || curBuilding.items[0].id;
  $('#sTag').textContent = `知识殿堂 · ${curBuilding.tag}`;
  $('#sName').textContent = curBuilding.label;
  $('#sSub').textContent = hallLearningNotes[bid] || curBuilding.sourceNote || '';
  $('#sTabs').innerHTML = DATA.methods.map(m =>
    `<button type="button" class="tab ${m.id === curMethod ? 'on' : ''}" data-m="${m.id}" aria-pressed="${m.id === curMethod}">${m.name}</button>`).join('');
  const buttons = $('#sTabs').querySelectorAll('button[data-m]');
  buttons.forEach(button => button.onclick = () => {
    if (curMethod === button.dataset.m) return;
    curMethod = button.dataset.m;
    buttons.forEach(item => {
      const selected = item === button;
      item.classList.toggle('on', selected);
      item.setAttribute('aria-pressed', String(selected));
    });
    renderBody();
  });
  renderBody(); $('#sheet').classList.add('show');
  $('#srcBadge').innerHTML = `进入 <b>${curBuilding.label}</b>`;
}
$('#closeSheet').onclick = () => { $('#sheet').classList.remove('show'); $('#srcBadge').innerHTML = '数据源 · <b>知乎公开检索快照</b>'; };

//__METHODS__

/* ── 数据与出处 / 信号导出 ── */
$('#btnData').onclick = () => {
  $('#sTag').textContent = '可核查性';
  $('#sName').textContent = '数据、出处与内核契约';
  $('#sSub').textContent = DATA.source.honesty;
  $('#sTabs').innerHTML = '';
  const sigs = signals.slice(-8).reverse();
  const labels = { verified: '已核对', partial: '部分核对', pending: '待核对', unverified: '未通过核对' };
  const sourceRows = UNITS.map(u => {
    const v = u.verification || { status: 'pending' };
    const status = labels[v.status] || '状态未明确';
    const missing = Array.isArray(v.missingFields) ? v.missingFields : [];
    return `<div class="item"><div class="it">${esc(u.title)}</div><div class="txt">核对状态：${esc(status)}${missing.length ? '<br>接口未返回：' + missing.map(esc).join('、') : ''}</div></div>`;
  }).join('');

  $('#sBody').innerHTML = `
    ${sourceRows}
    <div class="item"><div class="it">采集通道（三层作用对象）</div><div class="txt">
      ① 观点层：${esc(DATA.source.channel)}<br>
      ② 教材层：${esc(DATA.source.channel2)}<br>
      ③ 分歧层：${esc(DATA.source.channel3)}<br>
      CLI ${esc(DATA.source.cliVersion)} · 检索 ${DATA.source.queryCount} 组 · 长文 ${DATA.source.longTextCount} 篇 · 同问题回答 ${DATA.source.answerCount} 条 · 快照时间 ${esc(DATA.generatedAt)}<br>
      共 ${DATA.buildings.length} 座殿堂 / ${UNITS.length} 条真实内容（检索摘要 ${DATA.stats.items - DATA.source.longTextCount - DATA.source.answerCount} + 完整正文 ${DATA.source.longTextCount} + 回答摘要 ${DATA.source.answerCount}）/ ${DATA.links.length} 条数据边</div></div>
    <div class="item"><div class="it">殿堂介绍来源</div><div class="txt">各殿名牌与详情卡的介绍文字为队内撰写（非第三方词条、无外部出处，逐条许可见 landmarks 数据层 license 字段）；游览界面不再内嵌该说明，来源口径以本面板与数据层为准。</div></div>
    <div class="item"><div class="it">知识网络里的边（${DATA.links.length} 条数据边 + ${worldLinkCount().chunkEdges} 条我学出来的组块边）</div>
      <div class="txt">${DATA.links.map(l => `<div style="margin-bottom:6px">
        <span style="color:${l.kind === 'shared-content' ? '#4fb8a0' : '#6d7f96'}">[${l.kind === 'shared-content' ? '自动发现 · 同一内容跨检索词命中' : l.kind === 'term-overlap' ? '自动发现 · 长文与检索结果共用关键词' : '词面共现 · 待人工确认'}]</span>
        ${esc(l.from.replace('building:', ''))} ↔ ${esc(l.to.replace('building:', ''))} ｜ ${esc(l.word)}<br>
        <span style="color:#5f7085;font-size:11px">${esc(l.evidence)}</span></div>`).join('')}</div></div>
    <div class="item"><div class="it">边界（不粉饰）</div><div class="txt">
      1. 快照数据，非实时；检索条目可点原文链接复核，知识长文接口不返回公开短链，出处以 work_id + 接口路径标注。<br>
      2. 抓取到的文本由开放接口返回并原样截取，未做 AI 改写；检索摘要单条约 1300 字上限，长文正文单篇约 3000 字上限，同一问题下的回答摘要约 200 字上限，都可能不是全文。<br>
      3. 回答摘要接口不返回答主署名，页面对这类条目如实标注"答主署名接口未返回"，只给可点的回答原文链接；不猜测、不补造。<br>
      4. 本网页形态无 Obsidian，学习状态写浏览器 localStorage；在 Obsidian 里同一套状态写笔记 frontmatter，公式与字段完全相同。<br>
      5. 掌握度为自评驱动的近似量，不等于真实成绩。<br>
      6. 长文接口官方文档标注适用活动为 zhihu_hackathon_2026_p2，属赛事配套内容接口，不视为开放平台长期稳定通用 API。</div></div>
    <div class="item"><div class="it">learn-kernel 信号（最近 ${sigs.length} 条，append-only）</div>
      <div class="sig">${sigs.length ? sigs.map(s => `<div><span class="id">${s.id}</span> <span class="ok">${s.action}</span> ${s.methodId} → ${String(s.questionId).slice(0, 26)} | ${s.metrics.masteryBefore}→${s.metrics.masteryAfter} | 记忆 ${(s.metrics.memTime / 86400).toFixed(2)}天 | next ${s.metrics.nextReview.slice(0, 16).replace('T', ' ')}</div>`).join('') : '<div>还没有学习动作。去点一座建筑，做一次「主动回忆」。</div>'}</div>
      <div class="row"><button class="btn pri" id="dl">导出 signals.jsonl（可直接回灌 Obsidian 内核）</button>
      <button class="btn" id="clr">清空本机学习状态</button></div>
      <div class="note">导出格式与 <code>学习总控台/signals.jsonl</code> 逐字段一致（ISO ts 为唯一时间字段），因此同一份学习轨迹既能被插件内核读回，也能被本页重放。</div></div>`;
  $('#dl').onclick = () => {
    const blob = new Blob(signals.map(s => JSON.stringify(s) + '\n'), { type: 'application/x-ndjson' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'signals.jsonl'; a.click();
  };
  $('#clr').onclick = () => { localStorage.removeItem(SKEY); localStorage.removeItem(KKEY); state = {}; signals = []; sigSeq = 0; refreshUI(); $('#sheet').classList.remove('show'); toast('已清空'); };
  $('#sheet').classList.add('show');
};

/* ── 拍照入口（C-15，11-25 收割自 feat/mia-world-demo）──
   复用已有 snap() 通道：导出当前视角 PNG，产物可直接用作提交件的封面与 PPT 素材。
   按钮在这里动态插入而不是写死在壳里，是为了不动装配文件；壳由构建脚本持有。
   施工单F·F-1：拍照不再静默直接下载——先给预览层（#photoPreview），确认「保存」才落盘。
   预览层同时注册为阅读层（在场即让位导览，见下方 [F1:yield] 注册表）；保存/关闭两个出口都保留。 */
(() => {
  const top = document.querySelector('.top');
  if (!top) return;
  const btn = document.createElement('button');
  btn.className = 'btn'; btn.id = 'photo'; btn.textContent = '拍照';
  btn.title = '导出当前视角 PNG（1600×1000），可直接用作封面与演示素材';
  top.appendChild(btn);
  const save = url => {
    const a = document.createElement('a');
    a.href = url; a.download = `inkkeep-${Date.now()}.png`; a.click();
    toast('已导出当前视角 PNG');
  };
  let preview = null;
  btn.onclick = () => {
    const shot = ok3d && window.inkkeep ? window.inkkeep.snap(1600, 1000, 'image/png') : null;
    if (!shot) { toast('3D 不可用，无法拍照（列表模式下请用系统截图）'); return; }
    if (!preview) {
      preview = document.createElement('div');
      preview.id = 'photoPreview';
      preview.innerHTML = `<div class="pp-card"><div class="pp-head"><b>拍照预览</b><button class="btn" data-pp="close" type="button">关闭 ✕</button></div><img alt="当前视角截图预览"/><div class="pp-foot"><span>当前视角 1600×1000 PNG · 保存后文件名含时间戳</span><button class="btn pri" data-pp="save" type="button">保存</button></div></div>`;
      preview.addEventListener('click', ev => {
        const a = ev.target.closest('[data-pp]');
        if (a && a.dataset.pp === 'save') { save(preview.querySelector('img').src); return; }
        if (!a || a.dataset.pp === 'close' || ev.target === preview) preview.classList.remove('show');
      });
      document.body.appendChild(preview);
    }
    preview.querySelector('img').src = shot;
    preview.classList.add('show');   // 阅读层在场 → TOUR.yieldWatch（渲染循环每帧）让位导览
  };
})();

$('#genAt').textContent = '快照 ' + DATA.generatedAt.slice(0, 16).replace('T', ' ');
refreshUI();

// 演示调度钩子：路演时可直达任意建筑/任意方法，也供自动化验收脚本驱动（不影响正常使用）

/* ══════════════════════════════════════════════════════════════════════
   首次体验引导 · 世界与界面侧（M4）
   纪律：
   - 只编排，不重算。阅读/遮挡/写下解释/对照/自评全部复用现有方法卡 openBuilding()；
     学习状态与信号由内核 emit() 写回，本层只读 signals / state / localStorage 做确认。
   - 不另写相机系统：靠近殿堂只调用现有 sailTo()；减少动效或跳过时不触发移动。
   - 推荐只消费 InkkeepPath.nextStop()/pathState()，接口不可用就如实给探索入口。
   - 引导状态单独存 inkkeep.guide.v1，绝不读写 SKEY / KKEY，不污染用户原有记录。
   - 节点全部运行时创建，不改页面壳、构建清单、装配出口。
   ══════════════════════════════════════════════════════════════════════ */
(() => {
  const GUIDE_KEY = 'inkkeep.guide.v1';
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const params = typeof URLSearchParams === 'function' ? new URLSearchParams(location.search) : null;
  const STATUS = {
    pending: ['待核对', 'pending'], partial: ['部分核对', 'partial'],
    verified: ['已核对', 'verified'], unverified: ['未通过核对', 'unverified'],
  };
  const safeUrl = u => /^https:\/\//i.test(u || '') ? esc(u) : '';
  const statusTag = v => {
    const s = (v && STATUS[v.status]) || ['状态未明确', 'pending'];
    return `<span class="mia-status ${s[1]}"><i></i>${s[0]}</span>`;
  };
  const fmtTime = t => String(t || '').replace('T', ' ').slice(0, 19);

  let phase = 'idle', picked = null, baseline = null, poll = null, motionTimer = null, trustBehind = null;
  function clearBehind() {
    (trustBehind || []).forEach(el => el.classList.remove('mia-behind'));
    trustBehind = null;
  }

  const root = document.createElement('div');
  root.id = 'miaRoot';
  root.innerHTML = `
    <section id="miaIntro" role="dialog" aria-modal="true" aria-labelledby="miaIntroTitle">
      <button class="mia-x" data-act="exit" type="button" aria-label="关闭引导层（不会自动再弹出，可经顶栏「重看演示」再来）">✕</button>
      <div class="mia-intro-inner">
        <div class="mia-rule-mark"></div>
        <div class="mia-kicker">INKKEEP · 一次练习</div>
        <h1 class="mia-title" id="miaIntroTitle">读过的知识，<br>怎样成为你的？</h1>
        <p class="mia-lead">从一篇知乎回答开始，亲手点亮一座知识殿堂。<br>不用安装任何软件，也不用先懂 Obsidian。</p>
        <p class="mia-p" id="miaResume" style="display:none;margin:-16px 0 26px;color:var(--mia-gold)"></p>
        <div class="mia-actions">
          <button class="mia-btn primary" data-act="start">跟着路线练一次</button>
          <button class="mia-btn" data-act="explore">自由探索</button>
          <button class="mia-link" data-act="trust">先看出处与信任</button>
        </div>
      </div>
      <div class="mia-intro-foot">真实内容与出处 · 学习状态只存这台设备 · <em>零后端零登录</em><br>引导随时可以退出，不会清空或改动你已有的记录。</div>
    </section>
    <aside id="miaGuide" role="dialog" aria-label="首次练习引导"></aside>
    <aside id="miaTrust" role="dialog" aria-label="出处与信任"></aside>
    <div id="miaRail" role="status"></div>`;
  document.body.appendChild(root);

  const intro = root.querySelector('#miaIntro');
  const guide = root.querySelector('#miaGuide');
  const trust = root.querySelector('#miaTrust');
  const rail = root.querySelector('#miaRail');

  // 顶栏常驻入口：随时可以重新进入演示（不改页面壳）
  const replay = document.createElement('button');
  replay.className = 'btn mia-replay';
  replay.id = 'miaReplay';
  replay.type = 'button';
  replay.textContent = '重看演示';
  replay.title = '重新进入首次练习引导（不会改动学习记录）';
  replay.setAttribute('data-act', 'replay');
  const top = document.querySelector('.top');
  if (top) top.appendChild(replay);
  root.addEventListener('click', e => {
    // H-1：步骤条点位（含第 4 步空态卡的「回到第 3 步」按钮）统一走 gotoStep，先于 data-act 判定。
    const sp = e.target.closest('[data-step]');
    if (sp) { gotoStep(Number(sp.dataset.step)); return; }
    const b = e.target.closest('[data-act]');
    if (b) ACT[b.dataset.act]?.();
  });
  replay.addEventListener('click', () => ACT.replay());

  function loadGuide() {
    try { return JSON.parse(localStorage.getItem(GUIDE_KEY) || '{}') || {}; } catch { return {}; }
  }
  function saveGuide(patch) {
    try { localStorage.setItem(GUIDE_KEY, JSON.stringify({ ...loadGuide(), ...patch })); } catch { /* 隐私模式下留在本次会话 */ }
  }
  function clearTimers() { if (poll) clearInterval(poll); if (motionTimer) clearTimeout(motionTimer); poll = motionTimer = null; }
  /*H1:dots:start*/
  /* ── 施工单H·H-1（12-02 队长图1 原话 + 群反馈 A5）：步骤指示条从「进度装饰」改「可点击步骤钮」──
   * 点第 k 个小横杠 = 跳到第 k 步：已读过的步骤可回看，未到达的步骤也可跳（引导不是考试）；
   * 命中区由 ui.css 透明 padding 撑到 coarse ≥44 / fine ≥24（视觉小横杠不放大，C-8 同条硬前提）。
   * 节奏：自动推进默认关（LAYOUT.ui.onboarding.autoAdvance=false），每步显式「继续」主操作；
   * 群反馈 A5 两次独立试玩都在读完前被 1900ms 动画节拍跳走——读的速度比推进慢，是节奏错不是字号错。
   * 分母：stepCount 读 LAYOUT.ui.onboarding（渲染与 selftest T26 H1 行同账，smoke A28·⑥）。 */
  function onboardingCfg() {
    const O = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.onboarding) || {};
    return {
      autoAdvance: O.autoAdvance === true,
      dwellMs: Number.isFinite(Number(O.dwellMs)) ? Number(O.dwellMs) : 1900,
      stepCount: Number.isFinite(Number(O.stepCount)) ? Number(O.stepCount) : 5,
    };
  }
  function steps(n, label) {
    const OB = onboardingCfg();
    const cells = [];
    for (let i = 1; i <= OB.stepCount; i++) {
      cells.push(`<button class="mia-step ${i === n ? 'on' : i < n ? 'past' : ''}" type="button" data-step="${i}" aria-label="跳到第 ${i} 步（已读过的步骤可回看）"></button>`);
    }
    return `<div class="mia-steps" role="group" aria-label="引导步骤：可点击跳转或回看">${cells.join('')}<span class="mia-step-label">${esc(label)}</span></div>`;
  }
  // 最近一条属于所选内容的真实回忆信号（第 4 步回看用；没有就如实说没有，不编数值）。
  function lastRealRecall() {
    if (!picked) return null;
    const list = (window.inkkeep && typeof window.inkkeep.signals === 'function' ? window.inkkeep.signals() : signals) || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      if (s && s.questionId === picked.id && s.methodId === 'recall') return s;
    }
    return null;
  }
  // 步骤跳转路由：1 开场 / 2 靠近殿堂 / 3 先读一遍 / 4 完成了（仅真实信号，否则诚实空态）/ 5 出处与信任。
  function gotoStep(k) {
    const OB = onboardingCfg();
    if (!(Number.isInteger(k) && k >= 1 && k <= OB.stepCount)) return;
    if (k === 1) { closeTrust(); showIntro({ resume: !!picked }); return; }
    if (k === 2) { closeTrust(); if (!picked) { showEnter(); return; } showEnter({ keep: true }); return; }
    if (k === 3) { closeTrust(); if (!picked) { showEnter(); return; } showRead(); return; }
    if (k === 4) { closeTrust(); if (!picked) { showEnter(); return; } const hit = lastRealRecall(); if (hit) showDone(hit); else showStep4Pending(); return; }
    if (k === 5) { openTrust(); return; }
  }
  // 第 4 步回看但本机没有真实回忆信号：如实说明，不造掌握度/复习时间（第 2 项红线「不编造」同款纪律）。
  function showStep4Pending() {
    renderGuide(`
      ${head(4, '第 4 步 / 完成了')}
      <div class="mia-h">这一步还没有真实数值</div>
      <p class="mia-p">第 4 步只在一次「主动回忆」真实写回本机后才展示结果。这次练习尚未完成——这里不展示掌握度与下次复习，也不会替你编一个。</p>
      <div class="mia-rule"></div>
      <p class="mia-meta">回第 3 步读完内容，完成「写下解释 → 揭示原文对照 → 自评 0–5」，再点步骤条第 4 个点回来查看真实结果。</p>
      <div class="mia-actions" style="margin-top:20px">
        <button class="mia-btn primary" data-step="3" type="button">回到第 3 步 · 先读一遍</button>
        <button class="mia-btn quiet" data-act="exit">退出引导</button>
      </div>`, '.mia-btn.primary');
  }
  /*H1:dots:end*/
  function head(n, label) {
    return `<div class="mia-top">${steps(n, label)}<button class="mia-exit" data-act="exit">退出引导 ✕</button></div>`;
  }
  function focusFirst(sel) { const el = guide.querySelector(sel); if (el) el.focus({ preventScroll: true }); }
  function renderGuide(html, sel) {
    clearTimers();
    intro.classList.remove('show');   // 进入引导后开场必须收起，避免两层并存
    guide.innerHTML = html;
    guide.classList.add('show');
    guide.classList.remove('mia-rise');
    void guide.offsetWidth;
    guide.classList.add('mia-rise');
    rail.classList.remove('show');
    trust.classList.remove('show');
    clearBehind();
    document.body.classList.remove('mia-intro-on');
    document.body.classList.add('mia-guide-on');
    if (sel) focusFirst(sel);
  }

  // ── 一、开场 ──
  function showIntro(opts = {}) {
    clearTimers();
    phase = 'intro';
    intro.classList.add('show');
    guide.classList.remove('show');
    rail.classList.remove('show');
    trust.classList.remove('show');
    document.body.classList.add('mia-intro-on');
    document.body.classList.remove('mia-guide-on');
    const resume = root.querySelector('#miaResume');
    resume.style.display = opts.resume ? 'block' : 'none';
    resume.textContent = opts.resume ? '上次的演示没有走完，可以从头再来；你的学习记录保持原样。' : '';
    saveGuide({ seen: true, phase: 'intro' });
    const btn = intro.querySelector('.mia-btn.primary');
    if (btn) btn.focus({ preventScroll: true });
  }

  // ── 二、进入：选一条真实内容，复用现有相机接口靠近殿堂 ──
  function pickStarter() {
    const answers = UNITS.filter(u => (u.kind === 'search-answer' || u.kind === 'answer')
      && u.url && u.title && (u.excerpt || '').length >= 120);
    const fresh = answers.filter(u => !(state[u.id]?.history || []).length);
    const pool = fresh.length ? fresh : answers;
    return [...pool].sort((a, b) => (b.excerpt || '').length - (a.excerpt || '').length)[0] || null;
  }
  function showEnter(opts = {}) {
    phase = 'enter';
    const keep = opts.keep === true && !!picked;   // H-1：经步骤条回看第 2 步 = 保留所选内容与镜头现场，不重挑不重飞
    if (!keep) picked = pickStarter();
    if (!picked || !UNITS.length) return showNoData();
    saveGuide({ phase: 'enter', pickedId: picked.id });

    const hall = DATA.buildings.find(b => b.id === picked.buildingId);
    let motion = '';
    if (!ok3d) motion = '3D 不可用，已切到列表方式：右侧「今日路线」与殿堂列表照样能完成阅读和回忆。';
    else if (reduced) motion = '已按系统的「减少动效」设置跳过镜头移动，直接看内容。';
    else if (keep) motion = '已回到这一步——镜头停在原处不再移动；读完点「继续」，或用顶部步骤条跳回/跳前。';
    else { sailTo(picked.id); motion = '镜头正沿着桥靠近这座殿堂。不再自动跳到下一步——读完点「继续」，急的话可跳过镜头。'; }

    renderGuide(`
      ${head(2, '第 2 步 / 靠近殿堂')}
      <div class="mia-h">先走近 ${esc(hall.label)}</div>
      <p class="mia-p">已为你挑好一条真实内容：<b>${esc(picked.title)}</b><br>接下来只做一次「主动回忆」，不需要任何准备。</p>
      <p class="mia-meta" style="margin-top:12px">${esc(motion)}</p>
      <div class="mia-rule"></div>
      <p class="mia-meta">出处：${esc(picked.author || '答主署名接口未返回')} · <a href="${safeUrl(picked.url)}" target="_blank" rel="noopener">打开知乎原文 ↗</a><br>
        快照时间（UTC）：${esc(fmtTime(DATA.source.fetchedAt))}</p>
      <div class="mia-actions" style="margin-top:20px">
        <button class="mia-btn primary" data-act="skip-motion">${reduced || !ok3d || keep ? '继续 · 看这条内容' : '跳过镜头，直接开始'}</button>
        <button class="mia-btn quiet" data-act="trust">出处与信任</button>
      </div>`, '.mia-btn.primary');
    // H-1 节奏裁定：自动推进默认关——只有 LAYOUT.ui.onboarding.autoAdvance === true 才挂倒计时（时长读 dwellMs，
    // 旧版 1900ms 写死自动推进已退役；群反馈 A5 两次试玩都还没读完就被跳走）。
    const OB = onboardingCfg();
    if (OB.autoAdvance === true && ok3d && !reduced) motionTimer = setTimeout(() => { motionTimer = null; showRead(); }, OB.dwellMs);
  }
  function showNoData() {
    renderGuide(`
      ${head(2, '暂时无法开始')}
      <div class="mia-h">这条练习现在开不了</div>
      <p class="mia-p">当前快照里有 <b>${DATA.buildings.length}</b> 座殿堂、<b>${UNITS.length}</b> 条内容，但没有找到带可点原文、适合首次阅读的回答条目。<br>这是数据的真实情况，不是加载失败，我们没有替你造一条。</p>
      <p class="mia-meta" style="margin-top:12px">你可以回到开场，或直接自由探索其他殿堂与今日路线。</p>
      <div class="mia-actions" style="margin-top:20px">
        <button class="mia-btn primary" data-act="back">返回开场</button>
        <button class="mia-btn" data-act="exit">自由探索</button>
      </div>`, '.mia-btn.primary');
  }

  // ── 三、阅读与回忆：先给内容和出处，再让用户主动进入遮挡回忆 ──
  function showRead() {
    if (!picked) return showEnter();
    phase = 'read';
    saveGuide({ phase: 'read', pickedId: picked.id });
    const hall = DATA.buildings.find(b => b.id === picked.buildingId);
    const v = picked.verification || { status: 'pending' };
    const missing = Array.isArray(v.missingFields) ? v.missingFields : [];
    renderGuide(`
      ${head(3, '第 3 步 / 先读一遍')}
      <div class="mia-h">先读，再合上</div>
      <p class="mia-p"><b>${esc(hall.label)}</b> · ${esc(hallLearningNotes[hall.id] || "先读一段，再试着用自己的话复述。")}</p>
      <div class="mia-rule"></div>
      <div class="mia-label">${esc(METHODS.recall.name)} · ${esc(hall.tag)}</div>
      <div class="mia-h" style="font-size:19px;margin-bottom:8px">${esc(picked.title)}</div>
      <p class="mia-meta">${esc(picked.author || '答主署名接口未返回')}${picked.createdAt ? ' · ' + esc(new Date(picked.createdAt * 1000).toISOString().slice(0, 10)) : ''}
        ${picked.votes !== null && picked.votes !== undefined ? ' · 赞 ' + esc(picked.votes) : ''}<br>
        <a href="${safeUrl(picked.url)}" target="_blank" rel="noopener">打开知乎原文 ↗</a> · 快照（UTC）${esc(fmtTime(DATA.source.fetchedAt))}<br>
        核对状态：${statusTag(v)}${missing.length ? '<br>接口未返回：' + esc(missing.join('、')) : '<br>本条未登记缺失字段'}</p>
      <p class="mia-excerpt" tabindex="0" aria-label="内容原文节选">${esc(Array.from(picked.excerpt).slice(0,190).join(''))}${Array.from(picked.excerpt).length > 190 ? '…' : ''}</p>
      ${Array.from(picked.excerpt).length > 190 ? `<details class="mia-original"><summary>展开原文节选</summary><div class="mia-excerpt" tabindex="0" aria-label="完整原文节选">${esc(picked.excerpt)}</div></details>` : ''}
      <p class="mia-meta" style="margin-top:8px">节选为接口返回的原文，未做改写；完整内容以原文链接为准。</p>
      <div class="mia-actions" style="margin-top:18px">
        <button class="mia-btn primary" data-act="read-done">我已读完，开始遮挡回忆</button>
        <button class="mia-btn quiet" data-act="trust">出处与信任</button>
      </div>`, '.mia-btn.primary');
  }
  function startPractice() {
    phase = 'practice';
    baseline = { len: (window.inkkeep?.signals?.() || signals).length };
    saveGuide({ phase: 'practice', pickedId: picked.id });
    guide.classList.remove('show');
    rail.innerHTML = `<span class="mia-dot"></span>
      <span>第 3 步 · 在方法卡里：写下解释 → 揭示原文对照 → 自评 0–5</span>
      <button class="mia-exit" data-act="exit">退出引导 ✕</button>`;
    rail.classList.add('show');
    document.body.classList.add('mia-guide-on');
    openBuilding(picked.buildingId, picked.id, 'recall'); // 复用现有方法卡；动作与评分全由内核负责
    watchForRealAction();
  }

  // 只有真实学习动作成功、且信号与状态确实写回本机，才允许出现完成反馈
  function watchForRealAction() {
    if (poll) clearInterval(poll);
    poll = setInterval(() => {
      if (phase !== 'practice' || !picked || !baseline) { clearInterval(poll); poll = null; return; }
      const list = window.inkkeep?.signals?.() || signals;
      const hit = list.slice(baseline.len).find(s => s.questionId === picked.id && s.methodId === 'recall');
      if (!hit) return;
      let signalPersisted = false, statePersisted = false;
      try {
        signalPersisted = (JSON.parse(localStorage.getItem(KKEY) || '[]') || []).some(s => s.id === hit.id);
        const st = JSON.parse(localStorage.getItem(SKEY) || '{}') || {};
        statePersisted = !!(st[picked.id]?.history || []).some(h => h.methodId === 'recall' && h.ts === hit.ts);
      } catch { return; }
      if (!signalPersisted || !statePersisted) return;   // 写回没落地 → 不显示反馈
      clearInterval(poll); poll = null;
      showDone(hit);
    }, 180);
  }

  // ── 四、完成反馈：数值全部来自真实状态 ──
  function realRecommendation() {
    const P = window.InkkeepPath;
    if (!P || typeof P.nextStop !== 'function') return null;
    try {
      const r = P.nextStop(picked.id, state, signals, DATA.links, { data: DATA, units: UNITS });
      return r && r.unitId && byId[r.unitId] ? r : null;
    } catch { return null; }
  }
  function realRoad() {
    const P = window.InkkeepPath;
    if (!P || typeof P.pathState !== 'function') return { text: '道路状态接口不可用', ok: false };
    try {
      const ps = P.pathState({ currentUnitId: picked.id, state, signals, links: DATA.links, data: DATA });
      return ps.recommended
        ? { text: '当前有一条由真实状态算出的推荐道路：' + esc(String(ps.recommended).replace(/^building:/, '')), ok: true }
        : { text: '当前没有推荐中的道路', ok: true };
    } catch (e) { return { text: '道路状态读取失败：' + esc(e.message), ok: false }; }
  }
  function showDone(hit) {
    phase = 'done';
    saveGuide({ phase: 'done', completed: true });
    const un = getUnit(picked.id);
    const hall = DATA.buildings.find(b => b.id === picked.buildingId);
    const worldRow = window.inkkeep?.world?.().find(w => w.building === picked.buildingId);
    const glowText = worldRow?.lamp > 0 ? '殿顶灯已亮' : '练习记录已更新';
    const reviewTime = new Date(un.nextReview);
    const reviewLabel = un.nextReview && Number.isFinite(reviewTime.getTime())
      ? reviewTime.toLocaleString('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '—';
    const road = realRoad();
    const rec = realRecommendation();
    renderGuide(`
      ${head(4, '第 4 步 / 完成了')}
      <div class="mia-h">这一次，真的记下了</div>
      <p class="mia-p">你刚完成了一次「${esc(METHODS.recall.name)}」。可以继续下一站，或在「学习助手」里按进度挑接下来该复习的内容。</p>
      <div class="mia-facts">
        <div class="mia-fact"><b>${esc(String(un.mastery))}</b><span>掌握度（自评 ${esc(String(hit.result.selfScore ?? '—'))}/5 后）</span></div>
        <div class="mia-fact"><b class="date">${esc(reviewLabel)}</b><span>下次复习</span></div>
        <div class="mia-fact"><b>${esc(String((un.history || []).length))}</b><span>这条内容的练习次数</span></div>
      </div>
      <p class="mia-meta">${esc(hall.label)}：${esc(glowText)}<br>推荐道路：${road.text}<br>信号 ${esc(hit.id)} 已写入本机（append-only）。</p>
      <div class="mia-note">亮度是自评驱动的提示，方便你看出哪里练过、哪里还生疏，<b>不代表考试成绩</b>。状态只存在这台设备的浏览器里。</div>
      <div class="mia-actions" style="margin-top:20px">
        <button class="mia-btn primary" data-act="continue">${rec ? '继续推荐路线' : '打开今日路线'}</button>
        <button class="mia-btn" data-act="exit">自由探索</button>
        <button class="mia-btn quiet" data-act="ask-kanshan">学习助手 · 按进度挑内容</button>
        <button class="mia-btn quiet" data-act="trust">出处与信任</button>
        <button class="mia-btn quiet" data-act="replay">重看演示</button>
      </div>
      ${rec ? '' : '<p class="mia-meta" style="margin-top:10px">推荐接口当前没有给出可用候选，所以这里直接给你今日路线与殿堂入口，不编造推荐。</p>'}
    `, '.mia-btn.primary');
  }
  function continueRoute() {
    const rec = realRecommendation();
    if (rec) {
      const u = byId[rec.unitId];
      closeGuide({ phase: 'done' });
      openBuilding(u.buildingId, u.id, u.method);
      if (sailTo && ok3d && !reduced) sailTo(u.id);
      toast('已按当前状态打开推荐的下一条：' + (rec.reason || '按到期 / 未练 / 掌握度排序'));
    } else {
      closeGuide({ phase: 'done' });
      const p = $('#plan');
      if (p) expandPlan();   // F-8/A24：程序化开面板同样走唯一入口（互斥同步 + aria + 助手关闭）
      toast('当前没有可用的推荐，已打开今日路线');
    }
  }

  // ── 五、出处与信任 ──
  function openTrust() {
    clearBehind();
    // 信任卡是独立层：暂时藏住下层，避免两层文字在淡入过程中叠在一起
    trustBehind = [intro, guide, rail].filter(el => el.classList.contains('show'));
    trustBehind.forEach(el => el.classList.add('mia-behind'));
    const u = picked || UNITS[0] || null;
    const v = (u && u.verification) || { status: 'pending' };
    const missing = Array.isArray(v.missingFields) ? v.missingFields : [];
    const tally = DATA.stats.verification || {};
    trust.innerHTML = `
      <div class="mia-top">${steps(5, '出处与信任')}<button class="mia-exit" data-act="trust-close">关闭 ✕</button></div>
      <div class="mia-h">这些话从哪来</div>
      <div class="mia-trust-row">
        <div class="mia-label">当前这条内容</div>
        <p class="mia-p" style="font-size:14px">${u ? esc(u.title) : '当前快照没有可展示的条目'}</p>
        <p class="mia-meta">${u && safeUrl(u.url) ? `<a href="${safeUrl(u.url)}" target="_blank" rel="noopener">打开知乎原文 ↗</a>` : (u && u.apiPath ? '出处：接口路径 ' + esc(u.apiPath) : '无可点原文')}
          · 作者 ${esc(u?.author || '接口未返回')}<br>
          快照时间（UTC）${esc(fmtTime(DATA.source.fetchedAt))} · 数据生成 ${esc(fmtTime(DATA.generatedAt))}<br>
          采集通道：${esc(DATA.source.channel)}</p>
      </div>
      <div class="mia-trust-row">
        <div class="mia-label">核对状态（四档严格区分，取真实值）</div>
        <p class="mia-meta">本条：${statusTag(v)}<br>
          核对时间 ${esc(v.checkedAt || '未填写')} · 核对人 ${esc(v.checkedBy || '未填写')}
          · 证据 ${Array.isArray(v.evidence) ? v.evidence.length : 0} 项<br>
          接口未返回的字段：${missing.length ? esc(missing.join('、')) : '本条未登记缺失字段'}</p>
        <p class="mia-meta" style="margin-top:8px">全库 ${DATA.stats.items} 条：已核对 ${esc(String(tally.verified || 0))} · 部分核对 ${esc(String(tally.partial || 0))}
          · 待核对 ${esc(String(tally.pending || 0))} · 未通过核对 ${esc(String(tally.unverified || 0))}</p>
      </div>
      <div class="mia-trust-row">
        <div class="mia-label">边界（不粉饰）</div>
        <ul class="mia-list">
          <li>本页是网页形态，无需安装 Obsidian；学习状态只写这台设备的浏览器。</li>
          <li>掌握度与殿堂亮度由自评驱动，是复习提示，不代表考试成绩。</li>
          <li>这是快照数据，不是实时内容；原文可点开复核，接口没返回的字段留白，不补造。</li>
          <li>插件侧对接、双端重放一致性、算法验证仍在确认中，本页不宣称已完成。</li>
          <li>公网地址由部署侧另行确认；本页零后端零登录，不请求外部字体、样式或接口。</li>
        </ul>
      </div>
      <div class="mia-actions" style="margin-top:16px">
        <button class="mia-btn" data-act="sources-full">打开完整数据与出处面板</button>
        <button class="mia-btn quiet" data-act="trust-close">返回</button>
      </div>`;
    trust.classList.add('show', 'mia-rise');
    const x = trust.querySelector('.mia-exit');
    if (x) x.focus({ preventScroll: true });
  }
  function closeTrust() { trust.classList.remove('show'); clearBehind(); }

  // ── 退出 / 重新进入 ──
  function closeGuide(extra = {}) {
    clearTimers();
    intro.classList.remove('show');
    guide.classList.remove('show');
    rail.classList.remove('show');
    trust.classList.remove('show');
    clearBehind();
    document.body.classList.remove('mia-intro-on', 'mia-guide-on');
    phase = 'idle';
    saveGuide({ seen: true, phase: 'idle', ...extra });
  }
  function restart() {
    clearTimers();
    picked = null; baseline = null;
    setHintDismissed(false);   // M-14：「重看演示」是左下引导卡关闭后唯一的再打开入口，一并复位
    saveGuide({ seen: true, phase: 'intro' });
    showIntro({ forced: true });
    refreshUI();
  }
  const ACT = {
    start: showEnter,
    explore: () => closeGuide(),
    exit: () => closeGuide(),
    back: () => showIntro(),
    'skip-motion': () => { if (motionTimer) clearTimeout(motionTimer); motionTimer = null; showRead(); },
    'read-done': startPractice,
    continue: continueRoute,
    'ask-kanshan': () => {
      closeGuide({ phase:'done' });
      document.getElementById('btnAssistant')?.click();
    },
    trust: openTrust,
    'trust-close': closeTrust,
    'sources-full': () => { closeTrust(); closeGuide(); $('#btnData')?.click(); },
    replay: restart,
  };

  // 键盘：Esc 退出 / Tab 在当前引导层内循环 / 焦点始终可见
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (trust.classList.contains('show')) { closeTrust(); return; }
      if (phase !== 'idle') { closeGuide(); return; }
    }
    if (e.key !== 'Tab') return;
    const host = trust.classList.contains('show') ? trust
      : intro.classList.contains('show') ? intro
        : guide.classList.contains('show') ? guide : null;
    if (!host) return;
    const items = [...host.querySelectorAll('a[href],button,[tabindex="0"]')].filter(el => !el.disabled && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !host.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  // 首访自动开场；刷新时若上次没走完，给一句真实说明，不自动替用户做动作
  const saved = loadGuide();
  const force = params?.get('guide');
  if (force === '1') showIntro({ forced: true });
  else if (force === '0') saveGuide({ seen: true, phase: 'idle' });
  else if (!saved.seen) showIntro();
  else if (['intro', 'enter', 'read', 'practice'].includes(saved.phase)) showIntro({ resume: true });

  // H-1 可观测出口（selftest T26 H1 行与自动化验收消费；纯只读探针，不改任何行为）：
  // autoTimerPending = 第 2 步是否挂着自动推进倒计时（autoAdvance 默认 false 时必须恒 false——变异自证锚）。
  globalThis.__inkkeepOnboarding = {
    cfg: onboardingCfg,
    phase: () => phase,
    autoTimerPending: () => !!motionTimer,
    gotoStep,
  };
})();

// Persistent provenance HUD and scene controls, owned by the world/UI module.
/* M-13（清单 #3 折中裁定）：左上 KPI 列折叠进「数据与出处」菜单后，可核查性不全隐——
 * 左下角这一行极简文字（离线快照时间 · 已核对/部分核对 X/Y · 内容条数 · 非实时）保持常驻，
 * 它是本周刻意建立的信任资产。若队长裁定全隐，把 PROVENANCE_LINE 改 false 即可（只此一处）。 */
const PROVENANCE_LINE = true;
(() => {
  if (!PROVENANCE_LINE) return;
  const hud = document.createElement('aside'); hud.className = 'provenance-hud';
  hud.setAttribute('aria-label','内容时效与核对进度');
  const all = DATA.buildings.flatMap(b => b.items);
  const counts = all.reduce((acc,item) => { const key = item.verification?.status || 'pending'; acc[key] = (acc[key] || 0) + 1; return acc; }, {});
  const checked = (counts.verified || 0) + (counts.partial || 0);
  const stamp = DATA.provenance?.fetchedAt || DATA.source?.fetchedAt || DATA.generatedAt;
  const parsed = new Date(stamp);
  const time = Number.isNaN(parsed.getTime()) ? String(stamp || '时间未记录') : parsed.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
  // 11-29 纠正一处会被评委误读的表达：原写「已核对/部分核对 52/52」，
  // 而真实分布是 verified 18 / partial 34 —— 52/52 会被读成"52 条全部核对完毕"，
  // 属"话比事多说"（同本周纠正过的 SM-2 命名、逐字段一致、离线可运行）。改为分别报数，不合并成一个分数。
  const v = DATA.stats.verification || {};
  // 12-05 队长令：竖屏底部空间不够，两行说明默认缩成右下角一行芯片。
  // 但红线不破——折叠态**自带**快照日期与两个核对数，不是"点开才给"（评委不会点，而这句正是可信度资产）；
  // 全文 span 始终留在 DOM：既满足"点开看完整"，也让既有自检「信任行文本一字不删」继续成立。
  const full = document.createElement('span'); full.id = 'provFull';
  full.textContent = `离线内容快照 · ${time} · 完整核对 ${v.verified ?? 0} · 部分核对 ${v.partial ?? 0} · 共 ${DATA.stats.items} 条 · 非实时`;
  const chip = document.createElement('button'); chip.type = 'button'; chip.id = 'provChip';
  chip.setAttribute('aria-expanded', 'false');
  chip.setAttribute('aria-controls', 'provFull');
  chip.setAttribute('aria-label', '内容时效与核对进度：点开看完整说明');
  const day = Number.isNaN(parsed.getTime()) ? '快照未记录'
    : parsed.toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit' }).replace(/\//g, '-');
  // 折叠态一行读完两行的实质：快照日 + 总数 + 两个核对数（不合并成分数，沿用 11-29 纠正）+ 本机存储声明。
  // 这样"缩起来"不等于"点开才给"：评委不点也拿得到全部关键事实，点开只是看完整时间戳与导出契约句。
  chip.textContent = `快照 ${day} · ${DATA.stats.items} 条 · 完整 ${v.verified ?? 0} / 部分 ${v.partial ?? 0} · 本机存储`;
  hud.append(chip, full);
  const narrowQ = matchMedia('(max-width:760px)');
  const syncProv = () => {
    const folded = narrowQ.matches && chip.getAttribute('aria-expanded') !== 'true';
    chip.style.display = narrowQ.matches ? 'inline-flex' : 'none';
    full.hidden = folded;
    hud.classList.toggle('prov-open', !folded && narrowQ.matches);
    document.body.classList.toggle('prov-open', !folded && narrowQ.matches);   // 展开态：页脚行要让位给芯片（12-05 实测两者同锚 bottom:8 互相压字）
    // 页脚行的实质已进芯片，故折叠时不再单独占一行；展开即恢复（不是永久隐藏）
    document.body.classList.toggle('prov-folded', folded);
  };
  chip.onclick = () => {
    chip.setAttribute('aria-expanded', chip.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
    syncProv();
  };
  narrowQ.addEventListener('change', syncProv);
  syncProv();
  document.body.appendChild(hud);
  const bar = document.createElement('nav'); bar.className='world-controls'; bar.setAttribute('aria-label','场景控制');
  if (ok3d) {
    const overview = document.createElement('button');
    overview.type = 'button';
    overview.className = 'btn';
    overview.textContent = '全岛俯瞰';
    overview.onclick = () => {
      TOUR.takeover();
      rigEnter('orbit');
      ph = 1.18;
      rr = 20;
    };
    bar.append(overview);
  }
  const settings = document.createElement('details');
  settings.className = 'scene-settings';
  const summary = document.createElement('summary');
  summary.textContent = '环境';
  const settingsBody = document.createElement('div');
  settingsBody.className = 'scene-settings-body';
  settings.append(summary,settingsBody);
  bar.append(settings);
  /* 施工单D·D01+D02（12-01 复扫确认存活，5/5 画像含桌面：昼间 x=−145 起整体向左出屏）：
   * D01：弹层 CSS 改左锚后，仍按实测矩形把整块夹回视口（左右缘各留 8px），Material「菜单贴触发件、不溢出视口」口径；
   * D02：导览条在场时开弹层 → 导览条临时抬到弹层顶缘之上（关闭复位走 CSS 档），透明/环绕视角中心 elementFromPoint 恢复自命中。
   * 达成证据 = selftest T21 真矩形；此处只落机制，不锁像素结果。 */
  function layoutSceneSettings() {
    let barEl = document.getElementById('tourBar');
    if (!barEl && settings.closest('nav')) {   // 导览尚未起线时 tourBar 不存在：给环境条自身留出弹层空间，避免弹层压住本条钮（D02 同类现场）
      barEl = null;
    }
    if (!settings.open) {
      settingsBody.style.left = '';
      settingsBody.style.bottom = '';
      if (barEl) barEl.style.bottom = '';
      syncOverlayExclusion();
      return;
    }
    // 施工单F·F-4（D01 后续）：水平锚定与左右夹取改走**与今日路线面板/数据出处弹层同一函数**（[F4:anchor]），
    // 本处不再自算 left（A24⑤c 的 CSS left:0 仍是首帧兜底，inline 由锚定函数按触发件真实矩形覆写）。
    anchorMenu(settingsBody, summary, { side: 'above' });   // 底边贴「环境」钮顶缘上方 ≤8px（弹层在底栏，垂直方向镜像）
    const r = settingsBody.getBoundingClientRect();
    if (barEl && barEl.classList.contains('show')) {
      const cur = parseFloat(getComputedStyle(barEl).bottom) || 0;
      barEl.style.bottom = Math.max(cur, innerHeight - r.top + 8).toFixed(1) + 'px';
    }
    syncOverlayExclusion();
  }
  settings.addEventListener('toggle', layoutSceneSettings);
  addEventListener('resize', () => { if (settings.open) layoutSceneSettings(); });
  let cover=false, transparent=true, cruising=false, frame=0, previous=0;
  // 施工单F·补（12-01 队长 10:45 截图令）：toggle 改收 container 参数——「环绕视角」是视角模式不是环境设置，
  // 从环境弹层（settingsBody）迁到主控组（bar），经 insertBefore 定序紧跟「全岛俯瞰」。标签文案与
  // aria-pressed 语义原样（四词冻结表：环绕巡游/入殿漫游/无人机/传送 不动，本钮是环绕巡游的 UI 入口）；
  // 入口只移不删：弹层 5→4 + bar 2→3，总数 7 不变（selftest T21·F3d 同账，命中区/可点性逐视口实测）。
  function toggle(container, label, initial, run) {
    const b=document.createElement('button'); b.type='button'; b.className='btn'; b.textContent=label; b.setAttribute('aria-pressed',String(initial));
    if (!ok3d) b.disabled=true;
    b.onclick=()=> { const next=b.getAttribute('aria-pressed')!=='true'; b.setAttribute('aria-pressed',String(next)); run(next); };
    container.appendChild(b); return b;
  }
  toggle(settingsBody,'昼间',true,on=>setWorldDay(on));
  toggle(settingsBody,'连线',false,on=>setWorldLinks(on));   // M-13（清单 #2）：关系边/组块边/推荐路径显隐开关；12-05 队长真机令默认关，纯表现层
  toggle(settingsBody,'玻璃罩',false,on=>{cover=on;setWorldCover(cover,transparent);});
  toggle(settingsBody,'透明',true,on=>{transparent=on;setWorldCover(cover,transparent);});
  function tick(now) { if(!cruising)return; if(previous && !drag && !document.hidden) th += Math.min(now-previous,50)*.000035; previous=now; frame=requestAnimationFrame(tick); }
  const cruise=toggle(bar,'环绕视角',false,on=>{ cruising=on;previous=0; if(on)frame=requestAnimationFrame(tick);else cancelAnimationFrame(frame); });
  bar.insertBefore(cruise, settings);   // 主控组定序：全岛俯瞰 → 环绕视角 → 环境（append 会落到环境之后，定序必须显式）
  canvas.addEventListener('pointerdown',()=>{cruising=false;cruise.setAttribute('aria-pressed','false');cancelAnimationFrame(frame);});
  document.addEventListener('visibilitychange',()=>previous=0);
  document.body.appendChild(bar);
})();

/* ══════════════ M-12 landmarkNotes：石碑式原型介绍名牌（到站呈现）══════════════
 * 数据 = data/landmarks.json（build_web 出件时复制为同源子资源 web/landmarks.json），
 * 与 world-data 的 52 条知乎内容物理分层：名牌独立浮层、注明「百科」，知乎内容卡保持原样。
 * 宁缺毋假：entries 为空或该殿无条目 → 不显示任何东西，讲解照常（主线 70% / 可点开细节 30%，不点也完整）。
 */
let LANDMARKS = null, lmPlate = null, lmFor = null, lmDetail = null;
// 演示/验收钩子：随件 entries 为空时（宁缺毋假），路演与自动化可临时注入一条带完整 source/license 的名牌数据验证渲染管线。
// 只写内存、不落盘、不改 web/landmarks.json；传入 null 清空。真实百科条目到位后本钩子自然被随件数据取代。
function setLandmarks(j) { LANDMARKS = j; if (!j) hideLandmarkPlate(); return (LANDMARKS && LANDMARKS.entries || []).length; }
if (location.protocol !== 'file:') {
  fetch('./landmarks.json', { mode: 'same-origin' })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(j => { LANDMARKS = j; })
    .catch(() => { /* 未随件/不可达：静默停用，名牌是增量层，不是依赖 */ });
}
function showLandmarkPlate(bid) {
  const e = LANDMARKS && (LANDMARKS.entries || []).find(x => x.buildingId === bid);
  if (!e) { hideLandmarkPlate(); return; }
  if (!lmPlate) {
    lmPlate = document.createElement('div');
    lmPlate.id = 'landmarkPlate';
    lmPlate.onclick = () => openLmDetail();
    document.body.appendChild(lmPlate);
  }
  lmFor = e;
  // 11-30 队长裁定：entries 改为队内自写（kind=internal），绝不挂「百科」第三方名。
  // D2-2（12-01）：游览动线里的「队内撰写」角标移除（内部口径不进演示动线）；来源诚实层挪到「数据与出处」面板。
  // kind=encyclopedia 的第三方角标保留（那是对外署名，CC BY-SA 要求）。
  const internal = e.kind === 'internal';
  lmPlate.innerHTML = `${internal ? '' : '<span class="lm-kind">百科</span>'}<b>${esc(e.title)}</b><span class="lm-key">${esc(e.keyword || '')}</span><span class="lm-hint">${internal ? '点击看详情' : '点击看详情与出处'}</span>`;
  lmPlate.classList.add('show');
  updateLandmarkPlate();
}
function hideLandmarkPlate() { if (lmPlate) lmPlate.classList.remove('show'); lmFor = null; }
function updateLandmarkPlate() {
  if (!lmFor || !lmPlate || !lmPlate.classList.contains('show') || !ok3d) return;
  const b = DATA.buildings.find(x => x.id === lmFor.buildingId); if (!b) return;
  const sp = new THREE.Vector3(b.pos[0], 5.2, b.pos[2]).project(camera);
  if (sp.z > 1) { lmPlate.classList.remove('vis'); return; }   // 相机背面：隐藏
  lmPlate.classList.add('vis');
  /* D2-1（12-01 队长桌面截图实证：投影定位把名牌甩到右上角盖「重看演示」）：水平居中保留
   * （left:50% + transform:translate(-50%,0)），不跟随建筑投影。
   * F-3a（施工单F · 12-01 队长 10:45 再令，此前只写在施工单未落地）：垂直锚点改为
   * 「顶栏底边 + LAYOUT.ui.plate.gap」贴顶锚定——旧版按底边高度比悬浮屏幕中部，压住角色与建筑
   * （队长原话「贴到页面上方三分之一处」）。selftest T21·F3a 真矩形验证实距 gap 与
   * 底边 ≤ innerHeight×plate.maxBottomRatio；D2-1「与顶栏钮/环境条零相交」行原样保留。
   * 取舍同 D2-1：居中后对应关系由卡内殿名 <b>e.title</b> 承担；旧三段投影补丁已退役。 */
  const PL = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.plate) || {};
  const gap = Number.isFinite(Number(PL.gap)) ? Number(PL.gap) : 8;
  const topBar = document.querySelector('.top');
  const topBottom = topBar ? topBar.getBoundingClientRect().bottom : 0;
  lmPlate.style.left = '50%';
  lmPlate.style.top = (topBottom + gap).toFixed(1) + 'px';
}
function openLmDetail() {
  if (!lmFor) return;
  if (!lmDetail) {
    lmDetail = document.createElement('div');
    lmDetail.id = 'lmDetail';
    lmDetail.addEventListener('click', ev => { if (ev.target === lmDetail || ev.target.closest('[data-close]')) lmDetail.classList.remove('show'); });
    document.body.appendChild(lmDetail);
  }
  const e = lmFor;
  // kind=internal：D2-2（12-01）删除解释句「内容来源：队内撰写（本殿介绍为队内撰写，非第三方词条，无外部出处）」——
  // 内部口径不进游览动线；诚实层搬家到「数据与出处」面板（见 renderDataSheet 殿堂介绍来源行）与数据层 license 字段。
  // 卡片只留：殿名 + 正文 + 关闭钮。kind=encyclopedia：第三方署名行保留（CC BY-SA 要求，属对外出处而非内部口径）。
  const internal = e.kind === 'internal';
  const srcLine = internal
    ? ''
    : `<div class="lmd-src">出处：<a href="${esc(e.source)}" target="_blank" rel="noopener">${esc(e.sourceTitle)}</a> · 许可：${esc(e.license)}（CC BY-SA 要求署名并以相同方式共享，本卡即署名） · 抓取时间 ${esc(e.retrievedAt)}</div>`;
  lmDetail.innerHTML = `<div class="lmd-card">
    <div class="lmd-head">${internal ? '' : '<span class="lm-kind">百科</span>'}<b>${esc(e.title)}</b><button class="btn" data-close type="button">关闭</button></div>
    <p>${esc(e.blurb)}</p>
    ${srcLine}
  </div>`;
  lmDetail.classList.add('show');
}

/*F1:yield:start*/
/* ── 施工单F·F-1 阅读层清单（12-01 队长 17:19 真机截图实证：详情卡全屏打开、导览仍在行进）──
 * 本区只产出「有没有阅读层在场」这一判据；**让位动作全部复用 tour.pause()/resume()（#tourPause 同一条路径），
 * 这里不写、也不允许 camera.js 之外任何地方写第二条暂停链路**。驱动点在 camera.js 渲染循环：
 * TOUR.yieldWatch 每帧读本表 → 有层在场且 route 行进中 → tour.pause()（状态条自动落「已暂停 · 第 N/8 站」）；
 * 全部离场 → 过 route.settle 停稳闸后自动 resume（暂停期间用户按过 继续/上一站/下一站/退出 则以手动为准，不自动恢复）。
 * layers 名单与 LAYOUT.ui.tourYield.layers 一一对应（smoke A26·① 对账单，selftest T23 逐层开合打印分母）。
 * 名牌（#landmarkPlate）本身**不计入**：它是每站自动出现的讲解附属层，计入会让导览到站即死锁——
 * 拦的是「点击展开后的详情卡」（lmd-*），不是名牌在场本身。 */
globalThis.__inkkeepReadingLayers = () => {
  const shown = id => { const el = document.getElementById(id); return !!el && el.classList.contains('show'); };
  return [
    { name: '详情卡(lmd-*)', present: shown('lmDetail') },
    { name: '名牌点击展开', present: shown('lmDetail') && shown('landmarkPlate') },
    { name: '学习助手面板', present: shown('cy-assistant-overlay') },
    { name: '拍照预览', present: shown('photoPreview') },
  ];
};
/*F1:yield:end*/
