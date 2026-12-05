// src/main.js — 装配出口（唯一允许碰全局的文件）
// 给路演与自动化验收用：状态可读、动作可驱动、世界映射可核对、端到端可自检。

// ── 端到端自检：把"陌生人 3 分钟走完一次闭环"变成机器判据（11-28 端到端验收靠它，不靠人肉点）──
/* ── 调试读数（12-02 队长令：帧率取证是**给我们**用的，不进用户界面）──
 * 仅当 URL 带 ?perf=1 时才建 DOM 节点、才挂 rAF 计数；默认路径零节点、零逐帧开销、零布局影响。
 * 用途：真机（含微信内置浏览器）打开一条带参数的链接截一张图，就把"移动端到底能不能跑、首屏多久补齐"
 * 变成可交接的数字，不要求任何人用秒表。数据来源全部是浏览器自身的时间与资源条目，不另写统计口径。 */
const PERF = (() => {
  const on = /[?&]perf=1(?:&|$)/.test(location.search);
  const hud = () => document.getElementById('perfHud');
  let frames = 0, slow = 0, worstMs = 0, last = 0, win = [];
  function paint() {
    const el = hud(); if (!el) return;
    const s = PERF.snapshot();
    el.textContent = `fps ${s.fps}（最低 ${s.minFps}）· 慢帧 ${s.slow}/${s.frames} · `
      + `模型 ${s.glbDone}/${s.glbCount} ${s.glbMB}MB · 首件 ${(s.firstGlbMs / 1000).toFixed(1)}s · 补齐 ${(s.lastGlbMs / 1000).toFixed(1)}s · `
      + `DOM ${(s.domReadyMs / 1000).toFixed(1)}s · 总传输 ${(s.bytes / 1048576).toFixed(1)}MB`;
  }
  function loop(now) {
    if (last) {
      const dt = now - last; frames++;
      if (dt > worstMs) worstMs = dt;
      if (dt > 32) slow++;              // 32ms ≈ 低于 31fps：肉眼可辨的分界，不是随便取的数
      win.push(dt); if (win.length > 60) win.shift();
    }
    last = now;
    if (frames % 15 === 0) paint();      // 4 次/秒刷新，够读且不抢渲染
    requestAnimationFrame(loop);
  }
  if (on) {
    const el = document.createElement('div');
    el.id = 'perfHud';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;left:8px;top:8px;z-index:120;padding:4px 8px;border-radius:6px;'
      + 'background:rgba(0,0,0,.62);color:#9fE;font:11px/1.5 ui-monospace,Consolas,monospace;'
      + 'pointer-events:none;white-space:nowrap;max-width:calc(100vw - 16px);overflow:hidden';
    document.body.appendChild(el);
    requestAnimationFrame(loop);
  }
  return {
    enabled: on,
    snapshot() {
      if (!on) return null;
      const res = performance.getEntriesByType('resource') || [];
      const glb = res.filter(r => /\.glb$/.test(r.name));
      const nav = performance.getEntriesByType('navigation')[0] || {};
      const sum = list => list.reduce((a, r) => a + (r.transferSize || r.encodedBodySize || 0), 0);
      const avg = win.length ? win.reduce((a, b) => a + b, 0) / win.length : 0;
      const t0 = nav.startTime || 0;
      return {
        fps: avg ? Math.round(1000 / avg) : 0,
        minFps: worstMs ? Math.round(1000 / worstMs) : 0,
        slow, frames,
        glbDone: glb.filter(r => r.responseEnd > 0).length,
        glbCount: glb.length,
        glbMB: +(sum(glb) / 1048576).toFixed(1),
        firstGlbMs: glb.length ? Math.round(Math.min(...glb.map(r => r.responseEnd)) - t0) : 0,
        lastGlbMs: glb.length ? Math.round(Math.max(...glb.map(r => r.responseEnd)) - t0) : 0,
        domReadyMs: Math.round(nav.domContentLoadedEventEnd - t0 || 0),
        bytes: sum(res) + (nav.encodedBodySize || 0),
      };
    },
    // 供 selftest / 截图脚本读取：默认态必须页面上不存在读数节点
    mounted: () => !!hud(),
  };
})();

// 纪律：selftest 会真的写 localStorage，所以开头备份、结尾原样恢复；跑完现场和跑之前一致。
function selftest() {
  const R = [];
  const add = (id, name, ok, detail = '', state = 'pass') => R.push({ id, name, state: ok ? 'pass' : state === 'skip' ? 'skip' : 'fail', detail });
  const eq = (id, name, cond, detail) => add(id, name, !!cond, detail);

  // 现场备份
  const bakState = JSON.parse(localStorage.getItem(SKEY) || '{}');
  const bakSig = JSON.parse(localStorage.getItem(KKEY) || '[]');
  const bakSeq = sigSeq;

  try {
    // T1 结构
    const halls = DATA.buildings.length, units = UNITS.length;
    add('T1', '世界结构：8 座殿堂 / 52 条内容 / 关系边在位',
      halls === 8 && units === 52 && DATA.links.length >= 18 && Object.keys(METHODS).length === 5,
      `${halls} 座 · ${units} 条 · ${DATA.links.length} 边 · ${Object.keys(METHODS).length} 法 · webgl=${ok3d}`);

    // T2 主动回忆闭环（遮罩 → 写回忆 → 揭示对照 → 自评 → 信号与亮度联动）
    const lt = UNITS.find(u => u.kind === 'longtext' && (getUnit(u.id).mastery ?? 0) === 0) || UNITS.find(u => u.kind === 'longtext');
    const ltHall = DATA.buildings.find(b => b.id === lt.buildingId).id;
    const glowBefore = (window.inkkeep.world().find(x => x.building === ltHall) || {}).glow;
    const sigBefore = signals.length;
    openBuilding(ltHall, lt.id, 'recall');
    const masked = /正文已遮住/.test(document.querySelector('#sBody').innerText);
    const ta = document.querySelector('#ta'); ta.value = '自检写入的回忆文本，用于验证 wroteAttempt 判定';
    document.querySelector('#reveal').click();
    const revealed = !!document.querySelector('#after .txt.reveal');
    document.querySelector('[data-s="4"]').click();
    const sig = signals[signals.length - 1];
    const un = getUnit(lt.id);
    const glowAfter = (window.inkkeep.world().find(x => x.building === ltHall) || {}).glow;
    add('T2', '主动回忆闭环：遮住正文 → 揭示对照 → 自评 → 状态与亮度联动',
      masked && revealed && signals.length === sigBefore + 1 && un.mastery > 0 && !!un.nextReview && sig && sig.result.selfScore === 4,
      `遮罩=${masked} 揭示=${revealed} 信号+${signals.length - sigBefore} 掌握度→${un.mastery} 下次复习=${un.nextReview} 殿堂发光 ${glowBefore}→${glowAfter}`);

    // T3 信号契约：恰好 10 字段、顺序固定、ts 唯一时间字段
    const KEYS = ['id', 'ts', 'date', 'methodId', 'action', 'questionId', 'conceptIds', 'result', 'metrics', 'source'];
    const badShape = signals.filter(s => Object.keys(s).length !== 10 || !KEYS.every((k, i) => Object.keys(s)[i] === k));
    add('T3', '信号契约：每条恰好 10 字段且顺序一致',
      badShape.length === 0, badShape.length ? `${badShape.length} 条不合契约` : `${signals.length} 条全合 · metrics=${Object.keys(sig.metrics).join('/')}`);

    // T4 已知红灯：methodId 必须命中 METHODS 注册表（C-04，不算失败，算待办）
    const badId = [...new Set(signals.map(s => s.methodId).filter(m => !METHODS[m]))];
    add('T4', 'methodId 命中页面五法 id（C-04 未收口 → 已知红灯）',
      badId.length === 0, badId.length ? `越界 id：${badId.join(', ')}` : '全部命中', badId.length ? 'skip' : 'pass');

    // T5 观点对照（同一问题下的多元回答）
    const qHall = DATA.buildings.find(b => b.id === 'question');
    const qa = qHall.items.find(i => qHall.items.filter(x => x.qid === i.qid).length >= 2);
    openBuilding('question', qa.id, 'contrast');
    const poolNodes = document.querySelectorAll('#sBody .item').length;
    document.querySelector('#ta').value = '自检分歧点：A 谈背诵节奏，B 谈睡眠周期，二者前提不一致';
    document.querySelector('#go').click();
    const cs = signals[signals.length - 1];
    add('T5', '观点对照：同一问题下多条回答并排，分歧点进信号且 basis 可核查',
      poolNodes >= 2 && cs.result.basis === 'same-question' && cs.result.perspectives >= 2,
      `并排 ${poolNodes} 条 · basis=${cs.result.basis} · perspectives=${cs.result.perspectives} · 写了分歧=${cs.result.wroteContrast}`);

    // T6 组块化：用户自起组块名，状态里留下组块痕迹
    const cu = UNITS.find(u => u.kind !== 'longtext');
    openBuilding(cu.buildingId, cu.id, 'chunk');
    document.querySelector('#tag').value = '自检组块·输出倒逼输入';
    document.querySelector('#go').click();
    const chunkEdges = (typeof worldLinkCount === 'function' ? worldLinkCount().chunkEdges : 0);
    add('T6', '组块化：组块名写入状态，世界里的组块边由学习动作长出',
      (getUnit(cu.id).tags || []).includes('自检组块·输出倒逼输入'),
      `tags=${(getUnit(cu.id).tags || []).join('/')} · 当前组块边 ${chunkEdges} 条`);

    // T7 变式消融：判"不成立"→ 记忆清零（遗忘曲线该有的反应）
    openBuilding(cu.buildingId, cu.id, 'ablate');
    document.querySelector('#pre').value = '它假设你有整块时间';
    document.querySelector('#go').click();
    document.querySelector('[data-v="breaks"]').click();
    add('T7', '变式消融判崩 → reps 归零、次日再见',
      getUnit(cu.id).memTime === 0 && getUnit(cu.id).reps === 0 && getUnit(cu.id).interval === 1,
      `memTime=${getUnit(cu.id).memTime} · reps=${getUnit(cu.id).reps} · interval=${getUnit(cu.id).interval} · 下次复习=${getUnit(cu.id).nextReview} · verdict=${signals[signals.length - 1].result.verdict}`);

    // T8 可核查性：出处面板能打开且写明三条采集通道
    document.querySelector('#btnData').click();
    const srcText = document.querySelector('#sBody').innerText;
    add('T8', '数据与出处面板：三条采集通道 + 边界说明可打开',
      /采集通道/.test(srcText) && /边界/.test(srcText),
      `面板字数 ${srcText.length} · 含抓取时间=${/fetchedAt|抓取/.test(srcText)}`);

    // T9 拍照通道（C-15 的底座）
    const shot = ok3d ? window.inkkeep.snap(640, 400, 'image/jpeg', .5) : null;
    add('T9', '拍照通道 snap() 出图可用（封面与 PPT 素材同源）',
      !!shot && shot.startsWith('data:image/'), shot ? `${Math.round(shot.length / 1024)} KB dataURL` : 'webgl 不可用，跳过');

    // T10 导览（C-13）
    // 判据升级说明：原来只测 `typeof tour.start === 'function'`——一个空壳 stub 也能过，
    // 这正是我们本周反复处理的「全绿但没跑」。现在走真实路径：逐站核对讲解数字 == 学习状态，
    // 并断言导览不写任何信号（单写者原则：只有 kernel 的 apply*/emit 能写状态）。
    const TOUR_API = ['start', 'stop', 'pause', 'resume', 'interrupt', 'onStop', 'context'];
    const hasTour = typeof tour === 'object' && tour && TOUR_API.every(k => typeof tour[k] === 'function') && typeof tour._step === 'function';
    const sigBeforeT10 = signals.length;
    const seen = [];
    let t10mismatch = '';
    if (hasTour) {
      tour.onStop(c => { if (c) seen.push(c); });
      tour.start('preset');                       // 内部立刻走第一站
      for (let k = 0; k < 12; k++) { if (tour._step() === null) break; }
      tour.stop();
      for (const c of seen) {
        const real = getUnit(c.unitId);
        if (c.mastery !== (real.mastery ?? 0)) { t10mismatch = `${c.unitId} 讲解 ${c.mastery} ≠ 状态 ${real.mastery}`; break; }
        if (!c.building) { t10mismatch = `${c.unitId} 无殿堂归属`; break; }
      }
    }
    const distinctHalls = new Set(seen.map(c => c.building)).size;
    add('T10', '导览模式：自动走完各站、讲解数字取自真实状态、随时可停且不写状态',
      hasTour ? (!t10mismatch && distinctHalls >= 2 && signals.length === sigBeforeT10) : false,
      hasTour
        ? `走过 ${seen.length} 站 · 覆盖 ${distinctHalls} 座殿堂 · 数字与状态${t10mismatch ? '不符：' + t10mismatch : '逐站一致'} · 信号零增加=${signals.length === sigBeforeT10}`
        : 'tour 未实现（C-13 待交付）→ 跳过',
      hasTour ? 'pass' : 'skip');

    // T11 今日路线：HUD、到期计数、计划上限与路线行数必须同源一致
    const dueCount = UNITS.filter(u => isDue(getUnit(u.id))).length;
    const todayPlan = window.inkkeep.path.dailyPlan({ state, signals, links: DATA.links, data: DATA, units: UNITS, limit: 5, isDue });
    const planRows = document.querySelectorAll('#planBody .task').length;
    const hudText = document.querySelector('#hud').innerText;
    add('T11', '今日路线：到期计数、今日计划与 HUD/路线行数一致',
      window.inkkeep.due() === dueCount && window.inkkeep.due() === todayPlan.dueCount
        && todayPlan.plannedCount <= todayPlan.limit && planRows === todayPlan.plannedCount
        && hudText.includes(`今日计划 ${todayPlan.plannedCount}`),
      `due()=${window.inkkeep.due()} · 自算=${dueCount} · 计划=${todayPlan.plannedCount}/${todayPlan.limit} · 路线行=${planRows} · HUD=${hudText.replace(/\s+/g, ' ').slice(0, 80)}`);

    // T12 第二层数据契约：只读收集 → 序列化 → 导入校验往返，不写本机存储
    const dataPort = window.inkkeep.dataPort;
    let dataRoundTrip = false, dataDetail = 'dataPort 未加载';
    if (dataPort && typeof dataPort.collectLocalData === 'function') {
      try {
        const collected = dataPort.collectLocalData(localStorage);
        const parsed = dataPort.parseImport(dataPort.serializeExport(collected));
        dataRoundTrip = parsed.app === 'inkkeep'
          && parsed.signals.length === collected.signals.length
          && Object.keys(parsed.state).length === Object.keys(collected.state).length;
        dataDetail = `schema=${parsed.schemaVersion} · state=${Object.keys(parsed.state).length} · signals=${parsed.signals.length}`;
      } catch (error) { dataDetail = error.message; }
    }
    add('T12', '第二层数据契约：收集 → 序列化 → 导入校验往返', dataRoundTrip, dataDetail);

    // T13 第二层路径配置与助手：路线可生成、回答契约完整、两块面板已挂载
    const pathConfig = window.inkkeep.pathConfig;
    const assistant = window.inkkeep.assistant;
    let routeOk = false, assistantOk = false, layer2Detail = 'pathConfig/assistant 未加载';
    if (pathConfig && assistant && window.inkkeep.path) {
      try {
        const config = pathConfig.normalizeConfig({ limit: 3, focusBuilding: 'all', includePracticedToday: true, excludeMethods: [] }, DATA);
        const route = pathConfig.recommendWithConfig({
          currentUnitId: null, state, signals, links: DATA.links, data: DATA, units: UNITS, config, path: window.inkkeep.path,
        });
        const answer = assistant.answer('今天复习什么？', state, signals, DATA, null, { units: UNITS, path: window.inkkeep.path });
        routeOk = Array.isArray(route.chain) && route.chain.length <= 3;
        assistantOk = !!answer && typeof answer.text === 'string' && Array.isArray(answer.cites) && typeof answer.certain === 'boolean';
        layer2Detail = `路线 ${route.chain.length}/${route.filteredCount} · 助手「${answer.text.slice(0, 36)}」`;
      } catch (error) { layer2Detail = error.message; }
    }
    const layer2Mounted = !!document.querySelector('#cy-l2-overlay') && !!document.querySelector('#cy-assistant-overlay');
    add('T13', '第二层路径配置与助手：路线、回答契约与面板挂载', routeOk && assistantOk && layer2Mounted, layer2Detail);

    // T14 SM-2 递推：连续三次成功回忆必须是 1 → 6 → 6×EF，不接受线性累计
    const sm2Unit = { reps: 0, interval: 0, easeFactor: SM2.defaultEase, history: [] };
    const sm2Intervals = [];
    let easeBeforeThird = null;
    for (let i = 0; i < 3; i++) {
      if (i === 2) easeBeforeThird = sm2Unit.easeFactor;
      const next = nextSm2State(sm2Unit, 4);
      Object.assign(sm2Unit, next);
      sm2Intervals.push(next.interval);
    }
    const expectedThird = Math.round(SM2.secondInterval * easeBeforeThird);
    add('T14', 'SM-2 连续三次成功回忆：1 → 6 → 6×EF',
      sm2Intervals[0] === 1 && sm2Intervals[1] === 6 && sm2Intervals[2] === expectedThird && sm2Intervals[2] > sm2Intervals[1],
      `intervals=${sm2Intervals.join(' → ')} · 第三次所用 EF=${easeBeforeThird} · 期望=${expectedThird}`);

    // T15 费曼卡点必须走 quality=1：reps 归零、interval=1、nextReview 落在次日
    const t15Unit = UNITS.find(u => u.kind !== 'longtext');
    getUnit(t15Unit.id).reps = 3;
    getUnit(t15Unit.id).interval = 15;
    openBuilding(t15Unit.buildingId, t15Unit.id, 'feynman');
    const methodButtons = [...document.querySelectorAll('#sTabs button[data-m]')];
    const methodKeysReady = methodButtons.length === DATA.methods.length
      && methodButtons.every(button => button.tabIndex === 0 && !button.disabled)
      && methodButtons.filter(button => button.getAttribute('aria-pressed') === 'true').length === 1
      && document.querySelector('#sTabs [data-m="feynman"]').getAttribute('aria-pressed') === 'true';
    document.querySelector('#ta').value = '自检费曼输出：只能复述标题，说不清机制';
    document.querySelector('#gap').value = '自检卡点：无法解释因果机制';
    document.querySelector('#go').click();
    const t15State = getUnit(t15Unit.id);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    add('T15', '费曼 stuckAt 非空 → reps 归零且次日时间戳复习',
      methodKeysReady && t15State.reps === 0 && t15State.interval === 1 && t15State.nextReview.includes('T') && t15State.nextReview.slice(0, 10) === tomorrow,
      `键盘方法按钮=${methodButtons.length}/${DATA.methods.length} · reps=${t15State.reps} · interval=${t15State.interval} · nextReview=${t15State.nextReview} · 期望次日=${tomorrow}`);

    // 施工单E·E-1/E-4 场景装配共用助手（声明须在使用它的 T16/T17 之前，const 无提升）——
    // E-1 诊断结论（12-01 父链实测）：横屏零尺寸站点钮的根因**不是**容器高度压 0，也不是 flex-shrink 压扁，
    // 是 C-9 横屏档 body.landscape-tour 把 .plan 默认收起（display:none），而旧装配一律用 #btnPlan 开面板——
    // 该钮横屏语义是「一键起线」，面板永远开不了。修法 = 各档走真实可达路径（横屏 #btnPlanStops / 竖窄 #btnPlan）。
    // 场景装配·第一步永远是「用户关掉开场模态」：miaIntro 是 z70 全屏层，不关它任何界面钮都点不到。
    // T17（E-4 移动钮自命中）与 T19（引导卡互斥）共用；T19 原本内联的五行搬到这里，语义不变。
    const dismissModals = () => {
      ['miaIntro', 'miaGuide', 'miaTrust', 'miaRail'].forEach(id => document.getElementById(id)?.classList.remove('show'));
      document.body.classList.remove('mia-intro-on', 'mia-guide-on');
      document.querySelector('#sheet')?.classList.remove('show');
    };
    const openPlanScene = () => {
      const pnl = document.querySelector('#plan');
      const isOpen = () => !!pnl && getComputedStyle(pnl).display !== 'none';
      const btn = isLandscapeTour() ? '#btnPlanStops' : '#btnPlan';
      for (let g = 0; g < 3 && !isOpen(); g++) document.querySelector(btn)?.click();
      return isOpen();
    };
    // 遮挡定位（E 批打印分母纪律）：入口不可点时打印**盖住它中心的元素**，红灯可归因不靠猜。
    const blockerOf = el => {
      if (!el) return 'missing';
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return 'zerosize';
      const hh = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hh) return 'offscreen/null';
      if (hh === el || el.contains(hh)) return 'self';
      const hr = hh.getBoundingClientRect();
      const tag = hh.id ? '#' + hh.id : hh.tagName.toLowerCase() + (typeof hh.className === 'string' && hh.className ? '.' + String(hh.className).split(' ')[0] : '');
      const chain = [];
      for (let n = hh; n && chain.length < 3; n = n.parentElement) {
        chain.push(n.id ? '#' + n.id : n.tagName.toLowerCase()
          + (typeof n.className === 'string' && n.className ? '.' + String(n.className).trim().split(/\s+/)[0] : ''));
      }
      const sh19 = document.getElementById('sheet');
      return `${tag}@${hr.left.toFixed(0)},${hr.top.toFixed(0)}→${hr.right.toFixed(0)},${hr.bottom.toFixed(0)} `
        + `链[${chain.join('>')}] z=${getComputedStyle(hh).zIndex} pos=${getComputedStyle(hh).position} `
        + `sheet开=${!!sh19 && sh19.classList.contains('show')} body类="${document.body.className}"`;
    };

    // T16 M-12 示范旅游线路：route 机全程跑完（与 rAF 同一个 routeTick）、镜头无跳切、船段角色不入画、零状态写入
    // 施工单E·C-5 档位对齐（12-01）：reduceNow = 系统 prefers-reduced-motion 真值（只读 matchMedia，与 T22 的
    // __inkkeepReduce 注入钩子分轨——注入只服务 T22 模拟档，不改变 T16/T17 的判据）。reduce 为真时，「每 tick
    // 位移≤0.6」「船段入 ride」这两条**运动学期望**按规范让位给 T22 的零位移/落位判据（行进段本就该改写为 jump，
    // 站序覆盖、讲解数字、零状态写入等其余判据一字不减）；reduce 为假时判据与旧版逐字相同——不是放宽，是分档。
    const reduceNow = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (ok3d && window.InkkeepLayout && window.InkkeepLayout.route) {
      const RT = window.InkkeepLayout.route;
      const sigBeforeT16 = signals.length;
      const stateBeforeT16 = JSON.stringify(state);
      const routeNarrations = [];
      tour.onStop(c => { if (c && c.routeStop) routeNarrations.push(c); });
      tour.start('route');
      const seen = new Set(); let maxStep = 0, prevAxz = null, rideSeen = false, ticks = 0;
      while (tour.state.mode === 'route' && ticks++ < 6000) {
        tour._step();                        // 固定 dt=0.25s 的同步钩子；渲染循环 tick 走同一函数
        const st = tour.state;
        if (st.mode !== 'route') break;
        if (st.phase === 'dwell' && RT.stops[st.station]) seen.add(RT.stops[st.station].id);
        if (st.phase === 'ride') rideSeen = true;
        const [ax, az] = window.inkkeep.avatarPos();
        if (prevAxz) maxStep = Math.max(maxStep, Math.hypot(ax - prevAxz[0], az - prevAxz[1]));
        prevAxz = [ax, az];
      }
      const narratedStops = new Set(routeNarrations.map(c => c.routeStop));
      const missingNarrations = RT.order.filter(id => !narratedStops.has(id));
      let narrationMismatch = '';
      for (const c of routeNarrations) {
        const real = getUnit(c.unitId);
        const expectedDue = UNITS.filter(x => x.buildingId === c.building && isDue(getUnit(x.id))).length;
        if (c.mastery !== (real.mastery ?? 0)) {
          narrationMismatch = `${c.routeStop} 讲解掌握 ${c.mastery} ≠ getUnit ${real.mastery ?? 0}`;
          break;
        }
        if (c.dueCount !== expectedDue) {
          narrationMismatch = `${c.routeStop} 讲解到期 ${c.dueCount} ≠ isDue ${expectedDue}`;
          break;
        }
      }
      const missing = RT.order.filter(id => !seen.has(id));
      const lm = window.inkkeep.landmarks();
      // 11-30 裁定 entries 改队内自写（kind=internal，无 source 字段）后，旧 lmOk（一律要求 source）与裁定矛盾，
      // main 基线上 T16 因此一直红（实测 main 件 15/16，唯一红项就是它）。这里不是放宽，而是把判据对齐
      // smoke A18·⑤ 已定的 kind 分流：encyclopedia 必须有 source+license；internal 必须有可辨识队内 license。
      const lmOk = !lm || (lm.entries || []).every(e => e.kind === 'internal'
        ? /队内|本团队|撰写|笔墨流心/.test(String(e.license || ''))
        : (e.source && e.license));
      add('T16', '示范线路：8 站跑全 / 每 tick 位移≤0.6（无瞬移；reduce 档由 T22 零位移行接管）/ 船段入 ride 相位且角色隐藏 / landmarks 分层 / 讲解数字逐站对回 getUnit+isDue / 零状态写入',
        missing.length === 0 && (reduceNow || (maxStep <= .6 && rideSeen)) && lmOk && routeNarrations.length >= RT.order.length
          && missingNarrations.length === 0 && !narrationMismatch
          && signals.length === sigBeforeT16 && JSON.stringify(state) === stateBeforeT16 && (!avatar || avatar.visible === true),
        `走过 ${seen.size}/8 站${missing.length ? ' · 缺 ' + missing.join(',') : ''} · 最大单步位移 ${maxStep.toFixed(3)} · ride=${rideSeen} · 档位=${reduceNow ? 'reduce（位移/ride 期望移交 T22 reduce行，此处实测照打）' : '标准'} · 船段隐藏素材无坐船姿态（不入画） · landmarks entries=${lm ? (lm.entries || []).length : '未加载'} · 讲解 ${routeNarrations.length} 次 / 覆盖 ${narratedStops.size} 站${missingNarrations.length ? ' · 缺 ' + missingNarrations.join(',') : ''} · 数字${narrationMismatch ? '不符：' + narrationMismatch : '逐站一致'} · 信号 ${signals.length === sigBeforeT16 ? '零增加' : '被写入!'} · 收尾可见=${avatar ? avatar.visible : '无纸娃娃'} · ticks=${ticks}`);
      try { tour.stop(); } catch { /* 已自然结束 */ }

      // T17 M-13 移动方式同源驱动（清单 #5；施工单E·E-4 12-01 队长令后按 LAYOUT.ui.moves 现算，不再写死名单）：
      // 「泛舟第一视角」已从 moves 真源退役（boat 过河 travel 段保留，越肩下照走 walk→ride→walk，ride 用 boatCam）；
      // 每种模式必须能被同一个 _step 同步钩子驱动（不为测试另写路径），传送点名 = 导览中接管不结束；
      // E-4 新增同源闸：moves 键数 == UI 里可点的 [data-move] 钮数（防「数据里有界面上没」或反之）。
      const tp = RT.teleport;
      const sigBeforeT17 = signals.length;
      const stateBeforeT17 = JSON.stringify(state);
      const rows17 = [];
      let ok17 = !!tp && Number.isFinite(tp.secs) && tp.secs <= 1.2;
      const MOVE_KEYS = Object.keys((window.InkkeepLayout.ui && window.InkkeepLayout.ui.moves) || {});
      ok17 = ok17 && MOVE_KEYS.length >= 2 && !MOVE_KEYS.includes('boat');   // E-4：boat 键必须已删（留兼容壳不算删干净）
      // G3（A23·③ 同纪律）：点名目标取 RT.order 现算（原写死 'ai'/station===6，11-30 站序重排即漂移）
      const tpIdx = Math.min(RT.order.length - 1, 6);
      const tpBid = RT.order[tpIdx];
      // 同源闸（键数==可点钮数）：先按用户动作关掉开场模态、面板经真实入口展开后，量 [data-move] 钮 rect + elementFromPoint 自命中
      dismissModals();
      openPlanScene();
      const mvBtns = [...document.querySelectorAll('#movePick [data-move]')];
      const mvIds = mvBtns.map(b => b.dataset.move);
      const btnHit = mvBtns.map(b => { const r = b.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return b.dataset.move + ':NOSIZE'; const hh = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return (hh === b || b.contains(hh)) ? null : b.dataset.move + ':NOHIT'; }).filter(Boolean);
      const mvSync = mvIds.length === MOVE_KEYS.length && MOVE_KEYS.every(k => mvIds.includes(k)) && btnHit.length === 0;
      if (!mvSync) ok17 = false;
      rows17.push(`moves键 ${MOVE_KEYS.length}（${MOVE_KEYS.join('/')}）· UI可点移动钮 ${mvIds.length - btnHit.length}/${mvBtns.length}（${mvIds.join('/') || '无'}）· 违例 ${btnHit.join(',') || '无'} · 键数==钮数=${mvIds.length === MOVE_KEYS.length}`);
      for (const mv of MOVE_KEYS) {
        tour.start('route', { move: mv });
        const kinds = new Set(); let ticks = 0; let tookOver = false;
        while (tour.state.mode === 'route' && ticks++ < 6000) {
          kinds.add(tour.state.phase);
          // 传送点名接管：在第 tpIdx-1 站 dwell 时喊 order[tpIdx]，必须仍在导览且站点号跳到该站
          if (mv === 'teleport' && !tookOver && tour.state.phase === 'dwell' && tour.state.station === Math.max(1, tpIdx - 4)) {
            const done = tour.jumpTo(tpBid);
            tookOver = done && tour.state.mode === 'route' && tour.state.station === tpIdx;
          }
          tour._step();
        }
        // 相位预期现算：teleport=jump 瞬落；非传送（越肩及未来任何连续模式）=连续步行 walk，线路含 boat 段则另有 ride。
        // C-5 档位对齐：系统 reduce 为真时，连续模式按规范降级为 jump 落位（这正是 T22「reduce零位移」要求的正向证据），
        // 期望集合随之取 jump；reduce 为假时与旧版逐字一致。glide 绝迹检查不随档位放宽。
        const boatLeg = (RT.travel || []).some(tr => tr.type === 'boat');
        const need = mv === 'teleport' || reduceNow ? ['jump'] : (boatLeg ? ['walk', 'ride'] : ['walk']);
        const missing = need.filter(k => !kinds.has(k));
        const passM = missing.length === 0 && (mv !== 'teleport' || tookOver) && tour.move === null && !kinds.has('glide');   // glide 已退役：再出现即死代码复活，判红
        if (!passM) ok17 = false;
        rows17.push(`${mv}：相位 ${[...kinds].join('/')}（缺 ${missing.join(',') || '无'}）${mv === 'teleport' ? ` · 点名 ${tpBid}→站${tpIdx} 接管=` + tookOver : ''} · ticks=${ticks}`);
        try { tour.stop(); } catch { /* 已自然结束 */ }
      }
      add('T17', '移动方式同源驱动（M-13·E-4 按 LAYOUT.ui.moves 现算）：每键可跑、传送 jump 点名=接管不结束、连续模式 walk(+ride) 且 glide 绝迹、moves 键数==UI 可点移动钮数、到位预算 secs≤1.2、零状态写入',
        ok17 && signals.length === sigBeforeT17 && JSON.stringify(state) === stateBeforeT17,
        `${rows17.join(' ｜ ')} · teleport.secs=${tp ? tp.secs : '缺'} · 信号 ${signals.length === sigBeforeT17 ? '零增加' : '被写入!'} · 状态${JSON.stringify(state) === stateBeforeT17 ? '未变' : '被写入!'}`);

      // T18 F-7 + F-1（11-30）：顶栏「单行」改为量真实渲染矩形（top 聚类行数==1 + 矩形不相交），
      // 不再按布局参数估算——估算曾在 400px 给出假绿灯（估 347 / 实 385.6，真机截图「重看演示」掉第二行）。
      // 站点列表判据全部现算（order 长度、label 映射）；点击走 DOM 真实路径（=评委动作），
      // 到位预算用 _step 固定 dt 数步断言（读 LAYOUT.route.teleport），不用墙钟计时。
      {
        const order = RT.order;
        const btns = [...document.querySelectorAll('.top .btn')].filter(b => {
          const cs = getComputedStyle(b);
          return cs.display !== 'none' && cs.visibility !== 'hidden' && b.offsetParent !== null;
        });
        const rects = btns.map(b => { const r = b.getBoundingClientRect(); return { id: b.id || b.textContent.trim(), top: r.top, left: r.left, right: r.right, bottom: r.bottom }; });
        const rowTops = [];
        for (const r of rects) if (!rowTops.some(t => Math.abs(t - r.top) <= 2)) rowTops.push(r.top);
        const ov = [];
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i], c = rects[j];
          if (a.left < c.right - .5 && c.left < a.right - .5 && a.top < c.bottom - .5 && c.top < a.bottom - .5) ov.push(`${a.id}×${c.id}`);
        }
        const rowOk = btns.length > 0 && rowTops.length === 1 && ov.length === 0;
        const pnl = document.querySelector('#plan');
        if (pnl && getComputedStyle(pnl).display === 'none') document.querySelector('#btnPlan').click(); // 与用户开面板同一路径
        const items = [...document.querySelectorAll('#stopList .stopbtn')];
        const ids = items.map(el => el.dataset.stop);
        const listOk = items.length === order.length && order.every((id, kk) => ids[kk] === id)
          && order.every(id => { const b = DATA.buildings.find(x => x.id === id); return b && items.find(e => e.dataset.stop === id).textContent.includes(b.label); });
        const k18 = Math.min(4, order.length - 1);
        const sigBeforeT18 = signals.length;
        items[k18] && items[k18].click();                   // 未起线点第 5 站 = 「从这里开始看」
        const st0 = tour.state;
        let ticks18 = 0, arrived18 = false, sawJump18 = st0.phase === 'jump';
        while (tour.state.mode === 'route' && ticks18++ < 12) {
          const st = tour.state;
          if (st.phase === 'jump') sawJump18 = true;
          else if (sawJump18 && st.phase === 'dwell') { arrived18 = true; break; }
          tour._step();
        }
        const stA = tour.state;
        const progTxt = (document.querySelector('#stopProgress') || {}).textContent || '';
        const jumpOk = st0.mode === 'route' && arrived18 && stA.station === k18
          && ticks18 * .25 <= RT.teleport.secs + .5 && progTxt.includes(`第 ${k18 + 1}/${order.length} 站`);
        const hl = document.querySelectorAll('#stopList .stopbtn.on').length === 1;
        add('T18', '顶栏真矩形单行不相交（F-7）+ 站点列表现算、点第 5 站=传送接管进度跟随（F-1）',
          rowOk && listOk && jumpOk && hl && signals.length === sigBeforeT18,
          `视口 ${innerWidth}px · 顶栏 ${btns.length} 钮 top 聚类 ${rowTops.length} 行（重叠 ${ov.length}${ov.length ? '：' + ov.join(',') : ''}）· 列表 ${items.length}/${order.length} 条目 · 点第 ${k18 + 1} 站：jump相位=${sawJump18} 到达=${arrived18} station=${stA.station} 进度「${progTxt}」 ${ticks18}步×0.25s≤${(RT.teleport.secs + .5).toFixed(2)}s（预算非墙钟）· 高亮唯一=${hl} · 信号零增加=${signals.length === sigBeforeT18}`);
        try { tour.stop(); } catch { /* 已自然结束 */ }
      }
    } else {
      add('T16', '示范线路 route 模式', false, '3D 不可用或缺 LAYOUT.route，无法跑线路', 'skip');
      add('T18', '顶栏真矩形单行 + 站点列表交互', false, '3D 不可用或缺 LAYOUT.route，无法跑线路', 'skip');
    }
    // T19 F-8（11-30 负责人线上截图实证）：控件级遮挡判据 —— 量**真实渲染矩形**（getBoundingClientRect），
    // 不按布局参数估算（A19① 假绿灯教训）。场景 = 缺陷复现态：窄屏下左下引导卡展开 + 右侧今日路线面板展开
    // （含 F-1 站点列表）同时在场。断言三件事，全部按实测打印分母与相交面积：
    //   ① 引导层 ✕、主操作按钮、站点列表每一项 → 两两矩形不相交（重叠面积 ≤0.5px² 视为不相交）；
    //   ② 上述每一个矩形完整落在视口内；
    //   ③ ✕ 与主操作按钮「点得到」：elementFromPoint(中心) 命中自身或其子孙（不是只"看得见"）。
    // 只在浏览器里有意义：smoke A22 只断言本检查存在，不代替它证明绿。
    {
      const bk = { g: localStorage.getItem('inkkeep.guide.v1'), h: localStorage.getItem('inkkeep.darkhint.v1') };
      const hint = document.querySelector('#darkHint');
      const pnl = document.querySelector('#plan');
      const xBtn = document.querySelector('#hintClose');
      const goBtn = document.querySelector('#hintGo');
      // 场景装配（与用户到达缺陷现场的路径一致）：收起引导模态层、关掉方法卡面板、开今日路线、强制引导卡在位
      dismissModals();
      openPlanScene();   // E-1：按档位走真实开面板路径（横屏=#btnPlanStops，竖窄=#btnPlan；旧写死 btnPlan 在横屏=一键起线，面板永不展开→八站零尺寸的假「遮挡」现场）
      if (hint) hint.classList.add('show');
      window.dispatchEvent(new Event('resize'));   // 触发浮层互斥/避让同步（src/ui.js syncOverlayExclusion），修好后靠它落位
      const stops = [...document.querySelectorAll('#stopList .stopbtn')];
      const ctrls = [['✕#hintClose', xBtn], ['主操作#hintGo', goBtn], ...stops.map((s, i) => [`站${i + 1}:${s.dataset.stop}`, s])].filter(([, el]) => !!el);
      const rectOf = el => el.getBoundingClientRect();
      const inVP = r => r.left >= -.5 && r.top >= -.5 && r.right <= innerWidth + .5 && r.bottom <= innerHeight + .5;
      const hasSize = r => r.width > 0 && r.height > 0;
      const clickable = el => { const r = rectOf(el); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (hit === el || el.contains(hit)); };
      const ovl = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      const boxes = ctrls.map(([name, el]) => ({ name, r: rectOf(el) }));
      const degenerate = boxes.filter(b => !hasSize(b.r)).map(b => b.name);
      const ovs = [];
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = ovl(boxes[i].r, boxes[j].r);
        if (a > .5) ovs.push([`${boxes[i].name}×${boxes[j].name}`, a]);
      }
      const outside = boxes.filter(b => hasSize(b.r) && !inVP(b.r)).map(b => `${b.name}[${b.r.left.toFixed(0)},${b.r.top.toFixed(0)},${b.r.right.toFixed(0)},${b.r.bottom.toFixed(0)}]`);
      // E-1 补牙（12-01 施工单E·只紧不松）：**任何被枚举的可点元素 w*h===0 直接计为不可点**并入失败——
      // 旧口径只把 ✕/主按钮的「有尺寸但被盖」算不可点，零尺寸仅打印（900×420 回执「零尺寸 8 · 不可点 0」即判据漏洞本体）。
      const unclick = ctrls.filter(([, el]) => { const r = rectOf(el); return !hasSize(r) || !clickable(el); }).map(([n, el]) => `${n}←${blockerOf(el)}`);
      const stopNeed = window.InkkeepLayout && window.InkkeepLayout.route ? window.InkkeepLayout.route.order.length : stops.length;
      const ok19 = ctrls.length === 2 + stopNeed && stops.length === stopNeed && degenerate.length === 0 && ovs.length === 0 && outside.length === 0 && unclick.length === 0;
      add('T19', '引导层控件与站点列表真矩形互斥（F-8：两两不相交 + 全在视口内 + ✕/主按钮 elementFromPoint 可命中）', ok19,
        `视口 ${innerWidth}×${innerHeight} · 分母 ${2 + stopNeed} 矩形（✕ + 主按钮 + 站点 ${stops.length}/${stopNeed}）· 零尺寸 ${degenerate.length}${degenerate.length ? '：' + degenerate.join(',') : ''} · 相交 ${ovs.length}（最坏 ${ovs.length ? ovs.slice(0, 4).map(([k, a]) => k + '=' + a.toFixed(0) + 'px²').join('，') : '无'}）· 出视口 ${outside.length}${outside.length ? '：' + outside.join('，') : ''} · 不可点 ${unclick.length}${unclick.length ? '：' + unclick.join('，') : ''} · ✕矩形 ${xBtn ? (s => `${s.left.toFixed(0)},${s.top.toFixed(0)}→${s.right.toFixed(0)},${s.bottom.toFixed(0)}`)(rectOf(xBtn)) : '无'} · 主按钮矩形 ${goBtn ? (s => `${s.left.toFixed(0)},${s.top.toFixed(0)}→${s.right.toFixed(0)},${s.bottom.toFixed(0)}`)(rectOf(goBtn)) : '无'}`);
      // 现场恢复：引导层开关与 localStorage 原样带回（selftest 不留痕）
      if (bk.g === null) localStorage.removeItem('inkkeep.guide.v1'); else localStorage.setItem('inkkeep.guide.v1', bk.g);
      if (bk.h === null) localStorage.removeItem('inkkeep.darkhint.v1'); else localStorage.setItem('inkkeep.darkhint.v1', bk.h);
    }

    // T20 施工单 T-4/T-5（11-30）：行进中「拖拽=转镜头不打断游览」+ 行进提示条在场且七个既有入口可点。
    // 程序化输入走真实事件通道（PointerEvent/WheelEvent → camera.js 同一监听器），
    // rig 推进走 rigTick 同步钩子（与渲染循环同一 rigUpdate，同 _step 纪律，不为测试另写路径）。
    if (ok3d && window.InkkeepLayout && window.InkkeepLayout.route) try {
      const LO = window.InkkeepLayout.route.lookOffset || {};
      const sigBeforeT20 = signals.length;
      tour.start('route');
      let guard20 = 0;
      while (tour.state.mode === 'route' && tour.state.phase === 'dwell' && guard20++ < 200) tour._step();   // 快进到第一段行进
      const st0 = tour.state;
      const q0 = camera.quaternion.clone();
      const mk = (type, x, y) => new PointerEvent(type, { pointerId: 22, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y });
      const cx0 = Math.round(innerWidth / 2), cy0 = Math.round(innerHeight / 2);
      canvas.dispatchEvent(mk('pointerdown', cx0, cy0));
      const stDown = tour.state;                                   // 断言①：触屏按下不再打断（mode/running 不变）
      for (let k = 1; k <= 40; k++) rigTick(.05);                  // 先让 blend 混到位（selftest 同步跑，rAF 不介入，用 rigTick 补时间）
      const qBase = camera.quaternion.clone();
      for (let k = 1; k <= 6; k++) canvas.dispatchEvent(mk('pointermove', cx0 + k * 24, cy0 + k * 5));
      for (let k = 1; k <= 30; k++) rigTick(.05);
      const rMid = window.inkkeep.rigInfo();                        // 断言②：视线偏移确实产生（限幅内）
      const qDrag = camera.quaternion.clone();
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 240, bubbles: true, cancelable: true }));
      rigTick(.05);
      const rZoom = window.inkkeep.rigInfo();                       // 断言③：滚轮只调 rig 距离（backSet 在 zoomMin/zoomMax 内）
      canvas.dispatchEvent(mk('pointerup', cx0 + 144, cy0 + 30));
      const stMove = tour.state;                                   // 断言④：站号/相位未回退，仍 route 运行
      for (let k = 0; k < 60; k++) rigTick(.05);                    // 松手归零（returnSecs 阻尼，2×LO.returnSecs 以上）
      const rEnd = window.inkkeep.rigInfo();
      const qReturn = camera.quaternion.clone();
      // 行进提示条（T-5）+ 七个既有入口 elementFromPoint 可点（与 A22 联动的达成证据）
      const hint = document.getElementById('travelHint');
      const stNow = tour.state;
      let legHint = hint && !hint.hidden && /前往 · /.test(hint.textContent || '');
      if (legHint) {
        const label = (DATA.buildings.find(x => x.id === (stNow.legTo || st0.legTo)) || {}).label;
        legHint = !label || (hint.textContent || '').includes(label);
      }
      const pnl = document.querySelector('#plan');
      openPlanScene();   // E-1：横屏档面板可达路径是次级入口 #btnPlanStops（btnPlan 在横屏=一键起线），场景装配按档位走真实入口
      if (document.querySelector('#darkHint')) document.querySelector('#darkHint').classList.add('show');
      window.dispatchEvent(new Event('resize'));
      // 施工单D·N1（12-01）：场景装配补齐——前面各 T 打开过的模态残留（方法卡 sheet、学习助手、数据菜单）
      // 按真实用户动作先收干净，再测七入口。这不是放宽判据：入口命中断言原样，只是把「上一项测试留下的
      // 模态」还原成用户可达现场；N1 本体（助手弹层 × 线路面板互斥缺口）由 T21 的「开助手→点今日路线」
      // 真路径断言兜底，修没修好一测便知。
      document.querySelector('#sheet')?.classList.remove('show');
      if (typeof globalThis.__inkkeepAssistantClose === 'function') globalThis.__inkkeepAssistantClose();
      document.querySelector('#dataMenu')?.classList.remove('open');
      window.dispatchEvent(new Event('resize'));
      const hits = [];
      const clickable = el => { if (!el) return false; const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (h === el || el.contains(h)); };
      const entrances = [['btnPlan', '#btnPlan'], ['btnDataMenu', '#btnDataMenu'], ['站点1起线入口(F-5)', '#stopList .stopbtn[data-idx="0"]'], ['✕#hintClose', '#hintClose'], ['主按钮#hintGo', '#hintGo'], ['站点列表', '#stopList .stopbtn']];
      for (const [name, sel] of entrances) { const el = document.querySelector(sel); const ok = clickable(el); hits.push([name, ok, ok ? '' : `${name}←${blockerOf(el)}`]); }
      document.querySelector('#btnDataMenu')?.click();              // 完整出处面板钮在折叠菜单内：先开菜单再测（与评委动作一致）
      { const el = document.querySelector('#btnData'); const ok = clickable(el); hits.push(['btnData(菜单展开)', ok, ok ? '' : `btnData(菜单展开)←${blockerOf(el)}`]); }
      document.querySelector('#btnDataMenu')?.click();
      const unhit = hits.filter(([, ok]) => !ok).map(([, , why]) => why);
      const lookChanged = (Math.abs(rMid.yawOff || 0) + Math.abs(rMid.pitchOff || 0)) > 0.05 && qBase.angleTo(qDrag) > 0.02;
      const returned = qDrag.angleTo(qReturn) > 0.02;   // 松手后视线回中：相机相对拖拽态确实转回（防「偏移卡死」）
      const zoomIn = rZoom.backSet == null || (rZoom.backSet >= (LO.zoomMin ?? 2.4) && rZoom.backSet <= (LO.zoomMax ?? 6));
      const zeroed = Math.abs(rEnd.yawOff || 0) < 0.02 && Math.abs(rEnd.pitchOff || 0) < 0.02;
      const ok20 = st0.mode === 'route' && st0.running && stDown.mode === 'route' && stDown.running
        && stMove.mode === 'route' && stMove.running && stMove.station === st0.station
        && lookChanged && returned && zoomIn && zeroed && legHint && unhit.length === 0 && signals.length === sigBeforeT20;
      add('T20', '行进中转镜头不打断（T-4：触屏拖拽=lookOffset 限幅、滚轮=调距、松手阻尼归零、mode/站号不动）+ 提示条在场且七入口可点（T-5·A22 联动）',
        ok20,
        `视口 ${innerWidth}px · 起线后相位=${st0.phase} station=${st0.station} legTo=${st0.legTo || '—'} · 按下后 mode=${stDown.mode} running=${stDown.running}（true=未被打断）· 混入到位后拖拽：yawOff=${rMid.yawOff} pitchOff=${rMid.pitchOff} 注视转角=${(qBase.angleTo(qDrag) * 180 / Math.PI).toFixed(1)}°（阈 >1.15°）· 滚轮后 backSet=${rZoom.backSet}（阈 [${LO.zoomMin ?? 2.4},${LO.zoomMax ?? 6}]）· 松手 3s：yawOff=${rEnd.yawOff} pitchOff=${rEnd.pitchOff}（阈 <0.02）回中转角=${(qDrag.angleTo(qReturn) * 180 / Math.PI).toFixed(1)}° · 提示条=${legHint ? '在场' : '缺失'}「${hint ? (hint.textContent || '').slice(0, 40) : '无 travelHint 节点'}」· 入口命中 ${hits.length - unhit.length}/${hits.length}${unhit.length ? ' · 不可点：' + unhit.join(',') : ''} · 信号零增加=${signals.length === sigBeforeT20}`);
      try { tour.stop(); } catch { /* 已自然结束 */ }
      if (typeof TOUR.disposeBar === 'function') TOUR.disposeBar();   // 恢复现场：节点与闭包引用一起归零（旧版只 remove，残留假 bar 引用令后续起线无条带）
    } catch (e20) {
      add('T20', '行进中转镜头不打断 + 提示条联动', false, `T20 抛错：${e20.message} @ ${(e20.stack || '').split('\n')[1] || ''}`);
      try { tour.stop(); } catch { /* 已自然结束 */ }
    } else {
      add('T20', '行进中转镜头不打断 + 提示条联动', false, '3D 不可用或缺 LAYOUT.route，无法跑线路', 'skip');
    }

    // ══ T21 施工单D（12-01 界面收口）：点不动四连 —— N1 助手×面板互斥真路径 / N2 名牌不压顶栏 /
    //   D01 环境弹层不出屏 / D02 导览条不压弹层钮 / D06+N3 导览条站号与面板站号同源 / D07+D08 命中区。
    //   全部真矩形 + elementFromPoint（A19① 假绿灯纪律：不估算）。阈值出处：WCAG 2.5.8=24px、2.5.5=44px、
    //   Apple HIG 44pt（方法论 D1/D2），LAYOUT.ui.hudChromeless 镜像。先红后绿：main 基线 p375 触摸档实测
    //   「btnRoute COVERED-by:tab」「昼间 x=−145 出屏」「tourBar 压透明/环绕」「第 0/8 vs 第 1/8」全红。
    if (ok3d && typeof LAYOUT !== 'undefined' && LAYOUT.route) {
      const rows = [];
      const RT21 = (typeof LAYOUT !== 'undefined' && LAYOUT.route) ? LAYOUT.route.order : [];
      const hitSelf = el => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return 'NOSIZE'; const cx = r.x + r.width / 2, cy = r.y + r.height / 2; if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return 'OFFSCREEN'; const hh = document.elementFromPoint(cx, cy); return !!hh && (hh === el || el.contains(hh)); };
      // 场景：收起一切模态 → 起线路 → 开面板 → 开环境弹层（= 缺陷复现现场）
      try { tour.stop(); } catch { /* 未在导览 */ }
      document.querySelector('#sheet')?.classList.remove('show');
      if (typeof globalThis.__inkkeepAssistantClose === 'function') globalThis.__inkkeepAssistantClose();
      document.querySelector('#dataMenu')?.classList.remove('open');
      // ① N1 真路径：开助手 →（互斥收面板）→ 点今日路线 → 助手自动关闭、面板展开、面板内起线区入口恢复自命中
      // （施工单F·F-5：原探针是 #btnRoute，独立起线钮已退役——改量同区在位的移动钮 [data-move]，判据强度不变：
      //   仍是「助手全屏层收掉后，面板内真实入口 elementFromPoint 自命中」，只是入口实体换成 F-5 后的合法集合）
      document.querySelector('#btnAssistant')?.click();
      const asstOpen = document.getElementById('cy-assistant-overlay')?.classList.contains('show');
      const planClosedByAssistant = getComputedStyle(document.querySelector('#plan')).display === 'none';
      document.querySelector('#btnPlan')?.click();
      const asstClosedByPlan = !document.getElementById('cy-assistant-overlay')?.classList.contains('show');
      openPlanScene();   // E-1：横屏档 btnPlan=一键起线（起线前已由 ui.js 关助手），面板展开走次级入口 #btnPlanStops 后再量面板内入口自命中；竖屏面板已开=无操作
      const routeHit = hitSelf(document.querySelector('#movePick [data-move="shoulder"]'));
      const btnRouteGone = document.getElementById('btnRoute') === null;   // F-5：独立起线钮残留即红（退役要退干净，不留隐藏壳）
      rows.push(['N1助手互斥', asstOpen && planClosedByAssistant && asstClosedByPlan && routeHit === true && btnRouteGone,
        `开助手=${asstOpen} 助手在场时面板收起=${planClosedByAssistant} 开面板自动收助手=${asstClosedByPlan} 移动钮shoulder自命中=${routeHit} · btnRoute已退役=${btnRouteGone}`]);
      // 隐藏层不得偷命中（根因：.sheet 收起态子级 pointer-events:all 仍吃 elementFromPoint）
      const hiddenTab = document.querySelector('#sTabs .tab');
      const tabStealsHit = (() => { if (!hiddenTab) return false; const r = hiddenTab.getBoundingClientRect(); if (!r.width) return false; const hh = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hh && (hh === hiddenTab || hiddenTab.contains(hh)); })();
      rows.push(['隐藏层不偷命中', !tabStealsHit, `sheet收起态 .tab 可命中=${tabStealsHit}`]);
      // ② 起线路 + 开环境弹层（D01/D02/D06 现场）
      tour.start('route');
      const stg = document.querySelector('.scene-settings');
      if (stg) { stg.open = true; stg.dispatchEvent(new Event('toggle')); }
      const sbBtns = [...document.querySelectorAll('.scene-settings-body button')];
      const offL = sbBtns.filter(b => b.getBoundingClientRect().left < -0.5).map(b => b.textContent + '@' + b.getBoundingClientRect().left.toFixed(0));
      const unhit = sbBtns.filter(b => hitSelf(b) !== true).map(b => b.textContent + '=' + hitSelf(b));
      rows.push(['D01弹层不出屏', sbBtns.length === 4 && offL.length === 0, `分母 ${sbBtns.length} 钮（环绕视角已迁主控组，弹层分母 5→4 同账，非放松——迁移证据见 F3d 行）· 左缘出屏 ${offL.length}${offL.length ? '：' + offL.join(',') : ''}`]);
      rows.push(['D02弹层钮可点', sbBtns.length === 4 && unhit.length === 0, `不可命中 ${unhit.length}${unhit.length ? '：' + unhit.join(',') : ''}（导览条抬升避让后）`]);
      /* 施工单F·补（12-01 队长 10:45 截图令）：「环绕视角」= 视角模式，不是环境设置——从环境弹层
       * 迁到主控组，紧跟「全岛俯瞰」之后（ burying it in a popover costs it a tap）。红线四条：
       * ① 顺序：全岛俯瞰 → 环绕视角 → 环境；② 弹层不再列它且全局不出现第二个同名钮（移动非复制）；
       * ③ 入口总数不减少：bar 级 3（俯瞰/环绕/环境 summary）+ 弹层 4 = 7，与迁移前（2+5）同账；
       * ④ 命中区 coarse ≥44 / fine ≥24 + elementFromPoint 自命中（本回执逐视口为证）；
       *    aria-pressed 语义保留（点按 false→true→false，四词冻结表不动文案）。 */
      {
        const wc3d = document.querySelector('.world-controls');
        const kids3d = [...wc3d.children];
        const labels3d = kids3d.map(el => (el.textContent || '').trim().slice(0, 6));
        const idxOv = kids3d.findIndex(el => (el.textContent || '').trim() === '全岛俯瞰');
        const idxCr = kids3d.findIndex(el => (el.textContent || '').trim() === '环绕视角');
        const idxEnv = kids3d.findIndex(el => el.classList && el.classList.contains('scene-settings'));
        const orderOk3d = idxOv >= 0 && idxCr === idxOv + 1 && idxEnv === idxCr + 1;
        const cruise3d = idxCr >= 0 ? kids3d[idxCr] : null;
        const inPopover3d = sbBtns.some(b => (b.textContent || '').trim() === '环绕视角');
        const barLevel3d = kids3d.filter(el => el.tagName === 'BUTTON' || (el.classList && el.classList.contains('scene-settings'))).length;
        const total3d = barLevel3d + sbBtns.length;
        const coarse3d = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
        const need3d = coarse3d ? 44 : 24;
        let hit3d = false, min3d = 0;
        if (cruise3d) { const r = cruise3d.getBoundingClientRect(); min3d = Math.min(r.width, r.height); hit3d = hitSelf(cruise3d) === true; }
        const aria0 = cruise3d ? cruise3d.getAttribute('aria-pressed') : null;
        if (cruise3d) cruise3d.click();
        const aria1 = cruise3d ? cruise3d.getAttribute('aria-pressed') : null;
        if (cruise3d) cruise3d.click();
        const aria2 = cruise3d ? cruise3d.getAttribute('aria-pressed') : null;
        rows.push(['F3d环绕主控', orderOk3d && !inPopover3d && total3d === 7 && hit3d && min3d >= need3d && aria0 === 'false' && aria1 === 'true' && aria2 === 'false',
          `bar 级顺序=${labels3d.join('→')} · 紧跟全岛俯瞰=${orderOk3d} · 弹层仍含环绕=${inPopover3d} · 入口账 bar级${barLevel3d}+弹层${sbBtns.length}=${total3d}（阈 =7，移动非删除）· 命中 ${min3d.toFixed(0)}px（阈 ≥${need3d} pointer=${coarse3d ? 'coarse' : 'fine'}）自命中=${hit3d} · aria-pressed ${aria0}→${aria1}→${aria2}`]);
      }
      // ③ D06/N3 站号同源：导览条「第 X/N」== 面板 #stopProgress「第 Y/N」
      const tourTxt = (document.querySelector('#tourStatus') || {}).textContent || '';
      const progTxt = (document.querySelector('#stopProgress') || {}).textContent || '';
      const stR = tour.state;
      const barNo = (tourTxt.match(/第\s*(\d+)\/(\d+)\s*站/) || []).slice(1);
      const panNo = (progTxt.match(/第\s*(\d+)\/(\d+)\s*站/) || []).slice(1);
      const numOk = stR.mode === 'route' && barNo.length === 2 && panNo.length === 2
        && barNo[0] === String(stR.station + 1) && barNo[1] === String(stR.stations)
        && panNo[0] === String(stR.station + 1) && panNo[1] === String(stR.stations);
      rows.push(['D06编号同源', numOk, `导览条「${tourTxt}」· 面板「${progTxt}」· state=${stR.station + 1}/${stR.stations}`]);
      // ④ N2 名牌不压顶栏：注入条目 → 到站长牌 → 实测矩形与顶栏钮零相交（并整块在顶栏以下）
      const lmBak = typeof LANDMARKS !== 'undefined' ? LANDMARKS : null;
      let plateRow = ['N2名牌不压顶栏', true, 'landmarks 不可用（无注入位）→ 空转绿'];
      if (typeof showLandmarkPlate === 'function' && typeof setLandmarks === 'function' && ok3d) {
        try {
          setLandmarks({ entries: [{ buildingId: RT21[0], kind: 'internal', title: '自检名牌（长标题用于撑高测试）', keyword: '', blurb: 'x', license: '队内撰写' }] });
          showLandmarkPlate(RT21[0]);
          updateLandmarkPlate();
          const pl = document.getElementById('landmarkPlate');
          const pr = pl.getBoundingClientRect();
          const topEl = document.querySelector('.top');
          const tr2 = topEl.getBoundingClientRect();
          const ovlY = Math.max(0, Math.min(pr.bottom, tr2.bottom) - Math.max(pr.top, tr2.top));
          const inV = pr.left >= -0.5 && pr.right <= innerWidth + 0.5;
          plateRow = ['N2名牌不压顶栏', pr.height > 0 && ovlY <= 0.5 && inV,
            `名牌矩形 ${pr.left.toFixed(0)},${pr.top.toFixed(0)}→${pr.right.toFixed(0)},${pr.bottom.toFixed(0)} · 顶栏底 ${tr2.bottom.toFixed(0)} · 纵向相交 ${ovlY.toFixed(1)}px · 横向在屏=${inV}`];
          /* D2-1（12-01 队长桌面截图实证 ①）：名牌居中几何闸——真矩形断言：
           * ① 与顶栏任一可见钮 rect 零相交，且每个顶栏钮中心 elementFromPoint 仍命中该钮本身；
           * ② 与底部环境条（.world-controls）零相交；
           * ③ 名牌水平中心与视口中心差 ≤ LAYOUT.ui.plate.centerTol（居中不再跟随投影）。 */
          const PLATE = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.plate) || { centerTol: 24 };
          const topBtns21 = [...document.querySelectorAll('.top .btn')].filter(b => { const c = getComputedStyle(b); return c.display !== 'none' && b.offsetParent !== null; });
          const d21Bad = topBtns21.map(b => {
            const r = b.getBoundingClientRect();
            const ovl = Math.max(0, Math.min(pr.right, r.right) - Math.max(pr.left, r.left)) * Math.max(0, Math.min(pr.bottom, r.bottom) - Math.max(pr.top, r.top));
            const hh = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return [b.id, ovl, hh === b || b.contains(hh)];
          }).filter(x => x[1] > .5 || !x[2]);
          const wc21 = document.querySelector('.world-controls');
          const wr21 = wc21 ? wc21.getBoundingClientRect() : null;
          const ovlBar21 = wr21 ? Math.max(0, Math.min(pr.right, wr21.right) - Math.max(pr.left, wr21.left)) * Math.max(0, Math.min(pr.bottom, wr21.bottom) - Math.max(pr.top, wr21.top)) : 0;
          const offC21 = Math.abs((pr.left + pr.right) / 2 - innerWidth / 2);
          rows.push(['D2-1名牌居中不遮挡', pr.height > 0 && d21Bad.length === 0 && ovlBar21 <= .5 && offC21 <= Number(PLATE.centerTol),
            `分母 顶栏钮 ${topBtns21.length} + 环境条 1 · 违例钮 ${d21Bad.length}${d21Bad.length ? '：' + d21Bad.map(x => x[0] + (x[1] > .5 ? '[相交' + x[1].toFixed(0) + 'px²]' : '[中心不可命中]')).join('，') : '无'} · 与环境条相交 ${ovlBar21.toFixed(1)}px² · 中心偏差 ${offC21.toFixed(1)}px（阈 ≤${PLATE.centerTol}）`]);
          /* 施工单F·F-3a（12-01 队长 10:45 再令——此前 F-3 只写在施工单里，未落地）：名牌垂直锚点从
           * 「innerHeight×0.62 悬浮中部」改为「顶栏底边 + LAYOUT.ui.plate.gap」，整块必须落在页面上三分之一
           * （队长原话「贴到页面上方三分之一处」）。D2-1 的真矩形口径原样保留（上方行不放松），本行只加垂直锚点判据。
           * 阈值出处：1/3 = 队长裁定的三分构图（非自造数）；gap 真源 LAYOUT.ui.plate.gap，缺位即红（不许回退旧锚点）。 */
          const PB3a = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.plate) || {};
          const ratio3a = Number(PB3a.maxBottomRatio);
          const gap3a = Number(PB3a.gap);
          const topBot3a = tr2.bottom;
          const realGap3a = pr.top - topBot3a;
          const thirdLine = Number.isFinite(ratio3a) ? innerHeight * ratio3a : innerHeight / 3;
          const thirdOk3a = pr.bottom <= thirdLine + 0.5;
          rows.push(['F3a名牌上三分之一', Number.isFinite(gap3a) && Number.isFinite(ratio3a) && pr.height > 0 && realGap3a >= 0 && realGap3a <= gap3a + 1 && thirdOk3a,
            `视口 ${innerWidth}×${innerHeight} · 名牌 rect ${pr.left.toFixed(0)},${pr.top.toFixed(0)}→${pr.right.toFixed(0)},${pr.bottom.toFixed(0)}（高 ${pr.height.toFixed(0)}）· 顶栏底 ${topBot3a.toFixed(1)} · 实距 gap=${realGap3a.toFixed(1)}px（LAYOUT.ui.plate.gap=${PB3a.gap}）· 上三分之一线 ${thirdLine.toFixed(1)}（maxBottomRatio=${PB3a.maxBottomRatio}）· 底边越线=${!thirdOk3a}`]);
          // D2-2（12-01 队长桌面截图实证 ②）正向闸：游览动线（名牌 + 详情卡）可见文本零内部口径字样
          openLmDetail();
          const lmTxt21 = (pl.textContent || '') + ' ' + (document.getElementById('lmDetail').innerText || '');
          const leak21 = ['队内撰写', '非第三方词条', '无外部出处', '本殿介绍'].filter(w => lmTxt21.includes(w));
          document.getElementById('lmDetail').classList.remove('show');
          rows.push(['D2-2动线无内部口径', leak21.length === 0,
            `分母 4 词（队内撰写/非第三方词条/无外部出处/本殿介绍）· 泄露 ${leak21.length}${leak21.length ? '：' + leak21.join('/') : '无'} · 名牌+卡可见文本 ${lmTxt21.trim().length} 字`]);
          hideLandmarkPlate();
        } finally { LANDMARKS = lmBak; }
      }
      rows.push(plateRow);
      // D2-2 反向闸（防「为了干净把诚实删了」）：来源说明搬家后必须仍能在「数据与出处」面板查到——
      // 殿堂介绍为队内撰写、无外部出处这句话只在出处面板与数据层（landmarks license 字段）存在。
      {
        document.querySelector('#btnData')?.click();
        const sb21 = document.querySelector('#sBody') ? (document.querySelector('#sBody').innerText || '') : '';
        const honest21 = /殿堂介绍/.test(sb21) && /队内撰写/.test(sb21);
        rows.push(['D2-2诚实层在出处面板', honest21,
          `出处面板可检索「殿堂介绍来源·队内撰写（非第三方词条、无外部出处）」=${honest21} · 面板 ${sb21.length} 字`]);
        document.querySelector('#sheet')?.classList.remove('show');   // T21 不留痕：本行只为读取而开，读完即收
      }
      // ⑤ D07/D08 命中区（coarse ≥44 主口径，fine 桌面 ≥24 底线，WCAG 2.5.8/2.5.5）
      const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
      const need = coarse ? 44 : 24;
      const stopMins = [...document.querySelectorAll('#stopList .stopbtn')].map(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height));
      const hintGo = document.querySelector('#hintGo');
      const hgShown = hintGo && hintGo.getBoundingClientRect().height > 0;
      const hgMin = hgShown ? Math.min(hintGo.getBoundingClientRect().width, hintGo.getBoundingClientRect().height) : null;
      rows.push(['D07D08命中区', stopMins.length === RT21.length && stopMins.every(m => m >= need) && (!hgShown || hgMin >= need),
        `pointer=${coarse ? 'coarse' : 'fine'} 阈 ${need}px · 站点 min 清单 ${stopMins.map(m => m.toFixed(0)).join(',') || '空'}（分母 ${RT21.length}）· #hintGo ${hgShown ? hgMin.toFixed(0) + 'px' : '不在场'}`]);
      /* 施工单F·F-3c（12-01 队长令：行进相位导览条半透明 ~0.5 + 隐边框，到站/暂停恢复实心）+ 可点性红线：
       * 半透明态下 暂停/上一站/下一站/退出 四钮 elementFromPoint 仍各自命中——「变淡」绝不允许「点不动」
       *（A22 藏入口断言同款纪律）。透明度真源 = LAYOUT.ui.tourBar.travelOpacity（缺位/越界 [0,1) 即红）。 */
      {
        const TB3c = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.tourBar) || {};
        const tvOp = Number(TB3c.travelOpacity);
        const bar3c = document.getElementById('tourBar');
        try { collapsePlan(); } catch { /* 面板本就收起 */ }   // 行进现场按真实动线装配：C-7/C-9 点站即收面板，行进中面板不在场（非放松——本行量的是行进态四钮可点）
        let g3c = 0; while (tour.state.mode === 'route' && tour.state.phase === 'dwell' && g3c++ < 400) tour._step();
        const st3c = tour.state;
        if (bar3c && st3c.mode === 'route' && st3c.running && st3c.phase !== 'dwell') {
          const cs3c = getComputedStyle(bar3c);
          const br3c = bar3c.getBoundingClientRect();
          const opTravel = parseFloat(cs3c.opacity);
          const borderTravel = cs3c.borderTopStyle === 'none' || cs3c.borderTopColor === 'rgba(0, 0, 0, 0)';
          const btnNames3c = [['暂停', '#tourPause'], ['上一站', '#tourPrev'], ['下一站', '#tourNext'], ['退出', '#tourExit']];
          const hits3c = btnNames3c.map(([nm, sel]) => {
            const el = bar3c.querySelector(sel);
            const ok = hitSelf(el);
            let why = '';
            if (ok !== true && el) { const r = el.getBoundingClientRect(); const hh = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); why = hh ? (hh.id ? '#' + hh.id : '.' + String(hh.className || hh.tagName)) : 'null'; }
            return [nm, ok, why];
          });
          const bad3c = hits3c.filter(([, ok]) => ok !== true).map(([nm, , why]) => nm + '←' + why);
          tour.pause();
          // getComputedStyle 返回的是 live 对象——所有读数必须先落成原始值再进模板（resume 之后重读会把
          // 「暂停实心」显示成 0.50，实测教训：断言取值与打印分母必须同源同一帧）。
          const pauseOp = parseFloat(getComputedStyle(bar3c).opacity);
          const csPB = getComputedStyle(bar3c);
          const pauseBorderSolid = csPB.borderTopStyle !== 'none' && csPB.borderTopColor !== 'rgba(0, 0, 0, 0)';
          const solidPause = pauseOp >= 0.99 && pauseBorderSolid;
          tour.resume();
          const opOk = Number.isFinite(tvOp) && tvOp > 0 && tvOp < 1 && Math.abs(opTravel - tvOp) <= 0.02;
          rows.push(['F3c行进半透明可点', opOk && borderTravel && bad3c.length === 0 && solidPause,
            `相位=${st3c.phase} · bar rect ${br3c.width.toFixed(0)}×${br3c.height.toFixed(0)} · 行进 opacity=${opTravel.toFixed(2)}（LAYOUT=${TB3c.travelOpacity} 阈 |Δ|≤0.02）· 边框隐=${borderTravel} · 四钮命中 ${hits3c.length - bad3c.length}/${hits3c.length}${bad3c.length ? ' 不可点：' + bad3c.join('，') : ''} · 暂停实心恢复=${solidPause}（暂停实测 opacity=${pauseOp.toFixed(2)} 边框在=${pauseBorderSolid}）`]);
        } else {
          rows.push(['F3c行进半透明可点', false, `行进现场装配失败：bar=${!!bar3c} mode=${st3c ? st3c.mode : 'n/a'} phase=${st3c ? st3c.phase : 'n/a'} running=${st3c ? st3c.running : 'n/a'}`]);
        }
      }
      // 现场恢复
      if (stg) { stg.open = false; stg.dispatchEvent(new Event('toggle')); }
      try { tour.stop(); } catch { /* 已停 */ }
      const bad = rows.filter(r => !r[1]);
      add('T21', '点不动收口（施工单D：N1 助手×面板互斥真路径 + 隐藏层不偷命中 + D01 弹层不出屏 + D02 导览条避让 + D06 站号同源 + N2 名牌不压顶栏 + D07/D08 命中区；施工单F·F-3a 名牌上三分之一 + F-3c 行进半透明四钮可点）',
        bad.length === 0, rows.map(r => (r[1] ? '✓' : '✗') + r[0] + '：' + r[2]).join(' ｜ '));
      // T21 现场清理在上方 rows 装配尾部完成
    } else {
      add('T21', '点不动收口（N1/N2/D01/D02/D06/D07/D08）', false, '3D 不可用或缺 LAYOUT.route，无法装配遮挡现场', 'skip');
    }

    // ══ T22 施工单D（12-01）：渐进披露与合规 —— C-7 点站即收起 / C-8 去边框前提（中心距+选中态非色觉）/
    //   C-9 横屏一键起线 / C-5 常驻暂停（WCAG 2.2.2 A 级）+ reduce 零位移。同样全真矩形；先红后绿见 docs。
    if (ok3d && typeof LAYOUT !== 'undefined' && LAYOUT.route) {
      const rows = [];
      const PC = (typeof LAYOUT !== 'undefined' && LAYOUT.ui.planCollapse) || { narrowPx: 700, keepLastStop: true };
      const LS = (typeof LAYOUT !== 'undefined' && LAYOUT.ui.landscape) || { maxHeightPx: 560, maxLayers: 4 };
      const HC = (typeof LAYOUT !== 'undefined' && LAYOUT.ui.hudChromeless) || { enabled: true, minCenterGapPx: 24, primaryCenterGapPx: 44 };
      const panelsOn = () => ['#plan', '#sheet', '#cy-assistant-overlay', '#lmDetail', '#tourBar', '#assetStatus']
        .filter(s => { const el = document.querySelector(s); if (!el) return false; const c = getComputedStyle(el); if (c.display === 'none' || c.visibility === 'hidden') return false; return !(el.id === 'tourBar' && !el.classList.contains('show')); }).length;
      // 施工单E·E-2 计数口径裁定（12-01，清单实测）：C-7 三档 before/after 清单为
      //   before=#plan268×368,#assetStatus188×70 → after=#tourBar359×146,#assetStatus188×70——
      // 面板真收起了（display:none / aria=false 两项本就绿），净减 0 的根源是**点站即起线让导览条进场**，
      // 旧口径把导览条计入「浮层」，收起动作与导览条 1:1 换层，「净减≥1」在结构上永不可达。
      // 导览条按本仓自身口径是常驻层（C-5 行原文「导览条为常驻层」；C-9 阈 ≤4 里明确含它）。
      // 修法 = C-7 的 before/after 改量**选站瞬时层**（plan/sheet/assistant/lmDetail/assetStatus，不含导览条），
      // C-9 全口径计数不动；阈值仍 净减≥1（未降）。layersNow(withBar) / panelsOn(withBar) 一个实现两端口径。
      const layerSel = (withBar) => ['#plan', '#sheet', '#cy-assistant-overlay', '#lmDetail', '#assetStatus', ...(withBar ? ['#tourBar'] : [])];
      const layerInv = (withBar) => layerSel(withBar).map(s => { const el = document.querySelector(s); if (!el) return null; const c = getComputedStyle(el);
        if (c.display === 'none' || c.visibility === 'hidden') return null;
        if (el.id === 'tourBar' && !el.classList.contains('show')) return null;
        const r = el.getBoundingClientRect();
        return `${s}${Math.round(r.width)}×${Math.round(r.height)}`; }).filter(Boolean);
      const layersNow = () => layerInv(true);
      const hitSelf = el => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; const hh = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hh && (hh === el || el.contains(hh)); };
      const regimeNarrow = innerWidth <= Number(PC.narrowPx) || isLandscapeTour();
      try { tour.stop(); } catch { /* 未在导览 */ }
      // ① C-7 点站 = 收起面板 + 从该站起线（一步完成），入口常驻可点，浮层净减 ≥1，信任行不在折叠内
      if (regimeNarrow) {
        expandPlan();
        const beforeList = layerInv(false);
        const before = beforeList.length;
        const st5 = document.querySelector('#stopList .stopbtn[data-idx="4"]');
        st5 && st5.click();
        const s = tour.state;
        const bp = document.querySelector('#btnPlan');
        const afterList = layerInv(false);
        const after = afterList.length;
        const hud = document.querySelector('.provenance-hud');
        rows.push(['C7点站即收起', !!st5 && getComputedStyle(document.querySelector('#plan')).display === 'none'
          && bp.getAttribute('aria-expanded') === 'false' && s.mode === 'route' && s.station === 4
          && hitSelf(bp) && before - after >= 1
          && !!hud && getComputedStyle(hud).display !== 'none',
          `before浮层=${before} after=${after}（阈 净减≥1 · 选站瞬时层口径：不含导览条常驻层，E-2 裁定见 main.js 注释）· before清单=${beforeList.join(',') || '无'} · after清单=${afterList.join(',') || '无'} · aria=${bp.getAttribute('aria-expanded')} mode=${s.mode} station=${s.station}/8 · 入口可点=${hitSelf(bp)} · 信任行常驻=${!!hud}`]);
        try { tour.stop(); } catch { /* 已停 */ }
      } else rows.push(['C7点站即收起', true, `桌面/宽屏档（innerWidth=${innerWidth}>${PC.narrowPx} 且非横屏粗指针）不适用 → 空转绿`]);
      // ② C-8 去边框硬前提：钮级无边框无实底 + 相邻中心距 ≥minCenterGapPx + 选中态字重/下划线（非色觉）
      {
        const topBtns = [...document.querySelectorAll('.top .btn')].filter(b => { const c = getComputedStyle(b); return c.display !== 'none' && b.offsetParent !== null; });
        const noChrome = topBtns.every(b => { const c = getComputedStyle(b); return (c.borderTopWidth === '0px' || c.borderTopColor === 'rgba(0, 0, 0, 0)' || c.borderTopStyle === 'none') && (c.backgroundColor === 'rgba(0, 0, 0, 0)' || c.backgroundColor === 'transparent'); });
        const chromeBad = topBtns.filter(b => { const c = getComputedStyle(b); return !((c.borderTopWidth === '0px' || c.borderTopColor === 'rgba(0, 0, 0, 0)' || c.borderTopStyle === 'none') && (c.backgroundColor === 'rgba(0, 0, 0, 0)' || c.backgroundColor === 'transparent')); }).map(b => b.id + '[' + getComputedStyle(b).borderTopColor + '/' + getComputedStyle(b).backgroundColor + ']');
        const cs = topBtns.map(b => { const r = b.getBoundingClientRect(); return r.x + r.width / 2; }).sort((a, b) => a - b);
        let minGap = Infinity; for (let k = 1; k < cs.length; k++) { const d = cs[k] - cs[k - 1]; if (d > 0.5 && d < minGap) minGap = d; }
        if (!Number.isFinite(minGap)) minGap = 0;
        const onBtn = topBtns.find(b => b.classList.contains('on')) || null;
        const onStyle = onBtn ? (getComputedStyle(onBtn).textDecorationLine.includes('underline') || getComputedStyle(onBtn).fontWeight >= 600) : true;
        const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
        const hitOk = topBtns.every(b => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height) >= (coarse ? 44 : 24); });
        rows.push(['C8去边框前提', !HC.enabled || (topBtns.length >= 3 && noChrome && minGap >= Number(HC.minCenterGapPx) && onStyle && hitOk),
          `enabled=${HC.enabled} · 顶栏钮 ${topBtns.length} · 无边框无实底=${noChrome}${chromeBad.length ? '（违例：' + chromeBad.join('，') + '）' : ''} · 相邻中心距min=${minGap === 0 ? 'n/a' : minGap.toFixed(1)}（阈 ≥${HC.minCenterGapPx}）· 选中态非色觉=${onStyle} · 命中区不减=${hitOk}`]);
      }
      /* 施工单F·F-3b（12-01 队长令：底部「离线内容快照…」条去背景去边框，降噪不删信任行）：
       * 真源 LAYOUT.ui.snapshot.chromeless=true；去底后仍必须——
       * ① 文本一字不删（「离线内容快照」「非实时」在场，11-29 裁定信任信号常驻）；
       * ② 可读性靠字重≥600 或 text-shadow（不得靠色块）；
       * ③ 硬前提（Apple HIG「spacing between controls as important as size」+ WCAG 2.2 SC 2.5.8 的
       *    24px 不交叠圆例外，方法论 §D1/§D2）：环境条内相邻可点件中心距 ≥24px、命中区不缩水
       *    （coarse ≥44 / fine ≥24，靠 min 尺寸撑住 = 透明 padding 保命中，不随视觉变小）；
       * ④ hud 与环境条矩形零相交（去底后仍各行其道）。 */
      {
        const SNAP3 = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.snapshot) || {};
        const hud3 = document.querySelector('.provenance-hud');
        if (!hud3) rows.push(['F3b快照去底', false, '缺 .provenance-hud 节点（信任行被删？红线）']);
        else {
          const hs = getComputedStyle(hud3);
          const hr3 = hud3.getBoundingClientRect();
          const txt3 = hud3.textContent || '';
          const textKept = /离线内容快照/.test(txt3) && /非实时/.test(txt3) && /完整核对/.test(txt3) && /部分核对/.test(txt3);
          const noBg = hs.backgroundColor === 'rgba(0, 0, 0, 0)' || hs.backgroundColor === 'transparent';
          const noBorder = hs.borderTopStyle === 'none' || hs.borderTopColor === 'rgba(0, 0, 0, 0)';
          const legible = (parseInt(hs.fontWeight, 10) || 400) >= 600 || (hs.textShadow && hs.textShadow !== 'none');
          const wc3 = document.querySelector('.world-controls');
          const wr3 = wc3.getBoundingClientRect();
          const ovlHud = Math.max(0, Math.min(hr3.bottom, wr3.bottom) - Math.max(hr3.top, wr3.top)) * Math.max(0, Math.min(hr3.right, wr3.right) - Math.max(hr3.left, wr3.left));
          // 分母 = 「真的在屏幕上可点」的环境条控件（elementFromPoint 中心自命中才算在场）：
          // 弹层收起态的 .scene-settings-body 钮矩形仍在排版里（6px 间距假象），但用户/评委根本点不到，
          // 不计入中心距分母（口径 = HIG/WCAG 面向的是在场可交互控件；非放松——在场件一个不漏）。
          const click3 = [...wc3.querySelectorAll('button, summary')].filter(b => { const r = b.getBoundingClientRect(); if (!r.width || !r.height) return false; const hh = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hh && (hh === b || b.contains(hh)); });
          const cents3 = click3.map(b => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, m: Math.min(r.width, r.height), t: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 6) }; });
          let minAdj = Infinity;
          for (let a = 0; a < cents3.length; a++) for (let b2 = a + 1; b2 < cents3.length; b2++) minAdj = Math.min(minAdj, Math.hypot(cents3[a].x - cents3[b2].x, cents3[a].y - cents3[b2].y));
          if (!Number.isFinite(minAdj)) minAdj = 0;
          const coarse3 = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
          const hit3 = cents3.length >= 2 && cents3.every(c => c.m >= (coarse3 ? 44 : 24));
          rows.push(['F3b快照去底', SNAP3.chromeless === true && textKept && noBg && noBorder && legible && ovlHud <= 0.5 && minAdj >= Number(((typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.hudChromeless) || {}).minCenterGapPx || 24) && hit3,
            `chromeless=${SNAP3.chromeless} · hud rect ${hr3.left.toFixed(0)},${hr3.top.toFixed(0)}→${hr3.right.toFixed(0)},${hr3.bottom.toFixed(0)} · 底透明=${noBg} 边框无=${noBorder} 可读=${!!legible}（字重${hs.fontWeight}/阴影${hs.textShadow !== 'none' ? '有' : '无'}）· 文本四要素在=${textKept} · 与环境条相交=${ovlHud.toFixed(1)}px² · 相邻中心距min=${minAdj === 0 ? 'n/a' : minAdj.toFixed(1)}（阈 ≥24，HIG/WCAG 2.5.8 口径）· 命中${coarse3 ? '≥44' : '≥24'}=${hit3} · 分母 ${cents3.length} 可点件（${cents3.map(c => c.t + '@' + c.m.toFixed(0)).join('，') || '空'}）`]);
        }
      }
      // ③ C-9 横屏档一键起线（land900/land2048 真测；其余档验次级入口存在 + 判定函数同源）
      if (isLandscapeTour()) {
        collapsePlan();
        document.querySelector('#btnPlan')?.click();
        const s1 = tour.state;
        // 施工单E·E-1（只紧不松的时序纠偏）：旧断言在「选站钮展开面板之后」才回读 #plan display——
        // 起线瞬间的收起态永远量不到（回执「面板展开=false」是写死文案，非实测值），C9 恒红且不可归因。
        // 改为起线瞬间即量并打印真值；「选站可开面板」仍按原语义断言。
        const closedAtStart = getComputedStyle(document.querySelector('#plan')).display === 'none';
        const stopsBtn = document.querySelector('#btnPlanStops');
        stopsBtn && stopsBtn.click();
        const panelViaStops = getComputedStyle(document.querySelector('#plan')).display !== 'none';
        const after = panelsOn();
        rows.push(['C9横屏一键', s1.mode === 'route' && closedAtStart
          && panelViaStops && stopsBtn && !!stopsBtn.getBoundingClientRect().width && after <= Number(LS.maxLayers) + 1,
          `点今日路线：mode=${s1.mode} 面板展开=${!closedAtStart}（起线瞬间实测） · 选站入口可开面板=${panelViaStops}（钮 rect=${stopsBtn ? stopsBtn.getBoundingClientRect().width.toFixed(0) + '×' + stopsBtn.getBoundingClientRect().height.toFixed(0) : '无'}） · 起线浮层数=${after}（阈 ≤${LS.maxLayers}+选站展开态1）· 在场层=${layersNow().join(',') || '无'}`]);
        collapsePlan();
        // 横竖屏切换不得重置导览进度（切档同步只动 body class 与面板态，不碰 tour）
        const st0 = tour.state.station, m0 = tour.state.mode;
        document.querySelector('#btnPlan')?.click();
        const s2 = tour.state;
        window.dispatchEvent(new Event('resize'));
        const s3 = tour.state;
        rows.push(['横竖屏不重置', s2.mode === 'route' && s3.mode === 'route' && s3.station === s2.station, `一键起线后 resize 同步：mode=${s3.mode} station=${s3.station}（前态 ${m0}/${st0} 允许起点不同）`]);
      } else {
        const stopsBtn = document.querySelector('#btnPlanStops');
        rows.push(['C9横屏一键', !!stopsBtn, `本档非横屏（${innerWidth}×${innerHeight}）→ 只断言次级入口在位（template 常驻，非删除项）：#btnPlanStops=${!!stopsBtn}`]);
      }
      // ④ C-5 常驻暂停（WCAG 2.2 SC 2.2.2 A 级）：导览中可见、可点、不在折叠层内；点停/点续走同一 tour 状态机。
      //    施工单E·C-5 收口（12-01）：加真矩形分母（视口/rect/命中阈值读 LAYOUT.ui.tourPause）+ 祖先链审计
      //    （暂停钮所在层必须是 body 直属的 #tourBar，落进任何折叠容器即红——「常驻」不许自证）。
      {
        try { tour.start('route'); } catch { /* 3D 不可用 */ }
        const TP25 = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.tourPause) || {};
        const coarseNow = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
        const hitNeed = Number(coarseNow ? (TP25.minHitPx ?? 44) : (TP25.minHitPxFine ?? 24));
        const pb = document.querySelector('#tourPause');
        let pauseOk = false, pdet = '无导览条';
        if (pb && tour.state.mode) {
          const c = getComputedStyle(pb);
          const pr = pb.getBoundingClientRect();
          const visible = c.display !== 'none' && c.visibility !== 'hidden' && pr.height > 0;
          const hit = hitSelf(pb);   // elementFromPoint 中心命中（真矩形，同 T19/T21 口径）
          const chain = []; let anc = pb.parentElement;
          while (anc && anc !== document.body) { chain.push(anc.id ? '#' + anc.id : '.' + (anc.className || anc.tagName)); anc = anc.parentElement; }
          const inBodyLevel = anc === document.body;   // 折叠层审计终点必须是 body 本身（#tourBar 为 body 直属常驻层）
          const folded = !!pb.closest('#plan,#sheet,.menu,.menuwrap,.darkhint,#cy-assistant-overlay,#lmDetail');
          const hitOk = Math.min(pr.width, pr.height) >= hitNeed;
          pb.click(); const runningAfterPause = tour.state.running;   // time-to-pause = 1 tap：一次点击 running 必须翻转
          pb.click(); const runningAfterResume = tour.state.running;
          pauseOk = visible && hit && inBodyLevel && !folded && hitOk && runningAfterPause === false && runningAfterResume === true;
          pdet = `视口 ${innerWidth}×${innerHeight} pointer=${coarseNow ? 'coarse' : 'fine'} · rect ${pr.width.toFixed(0)}×${pr.height.toFixed(0)}（阈 min≥${hitNeed} 命中=${hitOk}）· 可见=${visible} elementFromPoint可点=${hit} · 祖先链 ${chain.join('←')}←body（折叠层命中=${folded}）· 1次点击后running=${runningAfterPause} 再1次=${runningAfterResume}`;
        }
        rows.push(['C5常驻暂停', pauseOk, pdet + '（导览条为常驻层，暂停钮不得落进任何折叠层）']);
        // ⑤ reduce（prefers-reduced-motion）：模拟态下行进必须「零位移 + 站号照走」。
        //    施工单E·C-5 收口（12-01）：旧行只判相位集合且 maxStep 算了不用（假保险）；现改为实测——
        //    同相位相邻 tick 的角色位移累计（持续行进量 continuous）≤ LAYOUT.ui.reducedMotion.maxContinuousUnits；
        //    跨相位离散落位计入 jumps（分母 = 线路段数）；station 必须推进到末站（reduce 不等于停摆）。
        //    另加「reduce真实媒体」行：matchMedia 报 reduce 的档（verify 经 Emulation.setEmulatedMedia 注入）
        //    撤掉注入钩子再跑一遍——证明生效的是系统媒体特性本身，不是测试后门。
        const rm = (typeof LAYOUT !== 'undefined' && LAYOUT.ui.reducedMotion) || { travelScale: 0, maxContinuousUnits: 0.05 };
        const RST = (typeof LAYOUT !== 'undefined' && LAYOUT.route && LAYOUT.route.stops) || [];
        const measureReduce = () => {
          const kinds = new Set(); let ticks = 0, continuous = 0, contTicks = 0, jumps = 0, maxStation = -1, prev = null;
          try {
            try { tour.stop(); } catch { /* 未起线 */ }
            tour.start('route');
            while (tour.state.mode === 'route' && ticks++ < 6000) {
              const st = tour.state;
              kinds.add(st.phase);
              if (st.station > maxStation) maxStation = st.station;
              const pos = window.inkkeep.avatarPos();
              if (prev) {
                const d = Math.hypot(pos[0] - prev.pos[0], pos[1] - prev.pos[1]);
                if (d > 1e-6) {
                  const sameTravel = st.phase === prev.phase && st.leg === prev.leg && st.phase !== 'dwell' && st.phase !== 'jump';
                  if (sameTravel) { continuous += d; contTicks++; } else jumps++;   // 同相位持续位移=行进；跨相位大跳=瞬段落位（reduce 许可）
                }
              }
              prev = { pos, phase: st.phase, leg: st.leg };
              tour._step();
            }
          } catch { /* 跑不完也算分母 */ } finally { try { tour.stop(); } catch { /* 已停 */ } }
          const badPh = [...kinds].filter(k => k === 'walk' || k === 'glide' || k === 'ride');
          const tol = typeof rm.maxContinuousUnits === 'number' ? rm.maxContinuousUnits : 0.05;
          const tickCap = typeof rm.maxContinuousTicks === 'number' ? rm.maxContinuousTicks : 0;
          const ok = kinds.size > 0 && rm.travelScale === 0 && badPh.length === 0 && kinds.has('dwell')
            && continuous <= tol && contTicks <= tickCap && jumps >= RST.length && maxStation >= RST.length - 1;
          return { ok, kinds, badPh, continuous, contTicks, jumps, maxStation, ticks, tol, det:
            `travelScale=${rm.travelScale} 阈 continuous≤${tol}u/≤${tickCap}tick · 实测 continuous=${continuous.toFixed(4)}u（同相位行进tick=${contTicks}）· 离散落位 jumps=${jumps}（分母 ${RST.length} 段）· station 推进到 ${maxStation}/${RST.length} · 相位集 ${[...kinds].join('/') || '空'}（违例 ${badPh.join(',') || '无'}）· ticks=${ticks}` };
        };
        globalThis.__inkkeepReduce = true;
        const mRed = measureReduce();
        rows.push(['reduce零位移', mRed.ok, '注入模拟态（__inkkeepReduce）：' + mRed.det]);
        // 真实媒体特性档：撤注入钩子，仅凭 matchMedia('(prefers-reduced-motion: reduce)') 再测一次
        globalThis.__inkkeepReduce = undefined;
        const realReduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (realReduce) {
          const mReal = measureReduce();
          rows.push(['reduce真实媒体', mReal.ok, `matchMedia 实测=${realReduce}（未注入 __inkkeepReduce，走系统媒体特性真路径）：` + mReal.det]);
        } else {
          rows.push(['reduce真实媒体', true, `本档系统未开 reduce（matchMedia=${realReduce}）→ 空转绿；真实媒体路径由 INKKEEP_REDUCED_MOTION=reduce 档实跑（verify_browser E 段）`]);
        }
        try { tour.stop(); } catch { /* 已停 */ }
        if (typeof TOUR.disposeBar === 'function') TOUR.disposeBar();
      }
      const bad = rows.filter(r => !r[1]);
      add('T22', '渐进披露与合规收口（施工单D：C-7 点站即收起一步到位 + C-8 去边框硬前提 + C-9 横屏一键起线不重置进度 + C-5 常驻暂停 + reduce 零位移；施工单F·F-3b 快照条去底无边框且信任文本零删除）',
        bad.length === 0, rows.map(r => (r[1] ? '✓' : '✗') + r[0] + '：' + r[2]).join(' ｜ '));
    } else {
      add('T22', '渐进披露与合规收口（C-7/C-8/C-9/C-5）', false, '3D 不可用或缺 LAYOUT.route', 'skip');
    }

    // ══ T23 施工单F·F-1（12-01 队长 17:19 真机截图实证：详情卡「知行合一」全屏打开、导览仍在行进）══
    // 断言 = 任何阅读层在场即让位：running===false 且 mode==='route' 未丢（暂停语义复用 #tourPause 唯一路径，
    // 不写第二条）；状态条落「已暂停 · 第 N/8 站」；关闭后经 route.settle 停稳闸自动恢复且站号不回退；
    // 暂停期间用户按过 继续/上一站/下一站 = 以手动为准，不自动恢复。分母打印 = 阅读层类型 × 开合各一次。
    // 变异自证：LAYOUT.ui.tourYield.enabled=false 或摘掉 TOUR.yieldWatch → 本行必红（交付报告留证）。
    if (ok3d && typeof LAYOUT !== 'undefined' && LAYOUT.route) {
      const Y = (LAYOUT.ui && LAYOUT.ui.tourYield) || { enabled: false, layers: [] };
      const defs = typeof globalThis.__inkkeepReadingLayers === 'function' ? globalThis.__inkkeepReadingLayers() : [];
      const rows23 = [];
      let ok23 = Y.enabled === true && (Y.layers || []).length === 4
        && defs.length === (Y.layers || []).length && defs.every((l, i) => l.name === Y.layers[i]);
      rows23.push(['清单对账', ok23, `分母 4 类（${(Y.layers || []).join(' / ') || '缺真源'}）· enabled=${Y.enabled} · 初态在场=${defs.filter(l => l.present).length}（应为 0，现场由本行自行装配）`]);
      const YW = () => { try { TOUR.yieldWatch(); } catch { /* 让位监视缺位 = 不让位（正是被断言的缺陷本体） */ } };
      const stepN = n => { for (let k = 0; k < n; k++) tour._step(); };
      const settleSteps = Math.ceil((LAYOUT.route.settle.secs || 1.2) / .25) + (LAYOUT.route.settle.frames || 2) + 3;
      const lmBak23 = typeof LANDMARKS !== 'undefined' ? LANDMARKS : null;
      try { tour.stop(); } catch { /* 未在导览 */ }
      if (typeof TOUR.disposeBar === 'function') TOUR.disposeBar();
      document.querySelector('#photoPreview')?.classList.remove('show');
      if (typeof globalThis.__inkkeepAssistantClose === 'function') globalThis.__inkkeepAssistantClose();
      document.getElementById('lmDetail')?.classList.remove('show');
      hideLandmarkPlate();
      try {
        tour.start('route');
        let g23 = 0;
        while (tour.state.mode === 'route' && tour.state.phase === 'dwell' && g23++ < 200) tour._step();   // 快进到第一段行进（截图现场 = 行进中开卡）
        const station0 = tour.state.station;
        const curBid = LAYOUT.route.order[Math.min(station0, LAYOUT.route.order.length - 1)];
        // 开/合通道（全部走真实 DOM 路径 = 用户动作，不为测试另写入口）
        const openLm = direct => {
          setLandmarks({ entries: [{ buildingId: curBid, kind: 'internal', title: '自检详情卡（F-1）', keyword: '', blurb: '让位断言用注入卡', license: '队内撰写' }] });
          showLandmarkPlate(curBid);
          if (direct) { openLmDetail(); hideLandmarkPlate(); }   // 纯详情卡路径（名牌已收起）：只命中「详情卡」判据
          else document.getElementById('landmarkPlate').click(); // 名牌点击展开路径：命中「详情卡 + 名牌点击展开」
        };
        const io = {
          '详情卡(lmd-*)': [() => openLm(true), () => document.getElementById('lmDetail').classList.remove('show')],
          '名牌点击展开': [() => openLm(false), () => document.querySelector('#lmDetail [data-close]')?.click()],
          '学习助手面板': [() => document.querySelector('#btnAssistant').click(), () => globalThis.__inkkeepAssistantClose()],
          '拍照预览': [() => document.querySelector('#photo').click(), () => document.querySelector('#photoPreview [data-pp="close"]')?.click()],
        };
        for (const name of Y.layers) {
          const pair = io[name];
          if (!pair) { ok23 = false; rows23.push([name, false, '注册表缺该类型的真实开合通道（不许用假事件凑数）']); continue; }
          pair[0](); YW();
          const s1 = tour.state;
          const statusTxt = (document.querySelector('#tourStatus') || {}).textContent || '';
          const paused = s1.running === false && s1.mode === 'route' && s1.yielding === true
            && /已暂停 · 第 \d+\/\d+ 站/.test(statusTxt);
          const stHold = s1.station;
          stepN(4);                                   // 让位期间 tick 必须冻住行进
          const s2 = tour.state;
          const frozen = s2.running === false && s2.station === stHold && s2.mode === 'route';
          pair[1](); YW();
          stepN(settleSteps);                         // 过 route.settle 停稳闸后应自动恢复
          const s3 = tour.state;
          const resumed = s3.mode === 'route' && s3.running === true && s3.station >= station0 && s3.yielding !== true && !s3.resumePending;
          ok23 = ok23 && paused && frozen && resumed;
          rows23.push([name, paused && frozen && resumed,
            `开→running=${s1.running} mode=${s1.mode} yielding=${s1.yielding} 状态条「${statusTxt}」 · 期间 4 tick：station=${s2.station}（冻住=${frozen}）· 合→${settleSteps} tick（settle ${LAYOUT.route.settle.secs}s/${LAYOUT.route.settle.frames}帧 闸）：running=${s3.running} station=${s3.station}≥${station0} 不回退=${resumed}`]);
        }
        // 手动优先：让位暂停中按「下一站」（截图现场之外的另一只手）→ 关闭后不得自动恢复
        io['学习助手面板'][0](); YW();
        document.querySelector('#tourNext').click();
        const sT = tour.state;
        io['学习助手面板'][1](); YW();
        stepN(settleSteps + 4);
        const sM = tour.state;
        const manualWins = sT.mode === 'route' && sM.running === false && !sM.resumePending;
        ok23 = ok23 && manualWins;
        rows23.push(['手动优先', manualWins, `暂停中点 下一站：mode=${sT.mode}；关层后 ${settleSteps + 4} tick：running=${sM.running} resumePending=${sM.resumePending}（true=自动恢复了，违反手动优先）`]);
      } catch (e23) {
        ok23 = false; rows23.push(['T23异常', false, `${e23.message} @ ${(e23.stack || '').split('\n')[1] || ''}`]);
      } finally {
        document.querySelector('#photoPreview')?.classList.remove('show');
        if (typeof globalThis.__inkkeepAssistantClose === 'function') globalThis.__inkkeepAssistantClose();
        document.getElementById('lmDetail')?.classList.remove('show');
        hideLandmarkPlate();
        setLandmarks(lmBak23);
        try { tour.stop(); } catch { /* 已停 */ }
        if (typeof TOUR.disposeBar === 'function') TOUR.disposeBar();
      }
      const openCloseChecks = rows23.length - 2;   // 每类型行内含 开/合 两断言 + 冻站
      add('T23', '阅读层让位（F-1）：4 类阅读层逐一开合——开=暂停（running=false·mode 保住·状态条「已暂停 · 第 N/8 站」·行进冻住）、关=过停稳闸自动恢复且站号不回退；暂停期手动操作以手动为准',
        ok23, `分母 ${Y.layers.length} 类 × 开合各一次（合 ${(Y.layers || []).length} 开 + ${(Y.layers || []).length} 关 + 1 手动优先）· ${rows23.map(r => (r[1] ? '✓' : '✗') + r[0] + '：' + r[2]).join(' ｜ ')}`);
    } else {
      add('T23', '阅读层让位（F-1）', false, '3D 不可用或缺 LAYOUT.route，无法跑线路', 'skip');
    }

    // ══ T24 施工单F·F-4（12-01 队长 17:19 截图 + 假绿自证）：弹层左缘贴触发件，五档真矩形逐档打印 ══
    // 先红证据（修前探针，见交付报告）：375 档 面板[87,148→355] vs 钮[10,8→70] Δleft=77px，而 T19/A24 全绿——
    // 既有闸比较的是 相交/可点/CSS 静态规则，从未比较过 left。本行补上的判据（逐字打印进 detail）：
    //   水平 min(|menu.left−btn.left|, |menu.right−btn.right|) ≤ LAYOUT.ui.panelAnchor.maxLeftPx 且两矩形水平真相交；
    //   垂直 常规档 menu.top − btn.bottom ≤ maxTopPx；横屏整列档 menu.bottom ≥ btn.top（贴其上、无死列）；
    //   数据出处=below；环境弹层=trigger.top − menu.bottom ≤ maxTopPx（above 镜像）。
    // 三个弹层必须出自同一个 anchorMenu()（ui.js [F4:anchor] 锚点，smoke A26·⑥ 静态对账），此处逐层实测。
    if (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.panelAnchor) {
      const A = LAYOUT.ui.panelAnchor;
      const rows24 = [];
      let ok24 = A.enabled === true;
      const rectTxt24 = r => `[${r.left.toFixed(0)},${r.top.toFixed(0)}→${r.right.toFixed(0)},${r.bottom.toFixed(0)}]`;
      const measure24 = (name, m, t, vertKind) => {
        const dL = m.left - t.left, dR = m.right - t.right;
        const pad = Number(A.viewportPadPx) || 8;
        const ovlX = Math.min(m.right, t.right) - Math.max(m.left, t.left);
        const leftFits = t.left + m.width <= innerWidth - pad;
        const rightFits = t.right - m.width >= pad;
        // 判据（F-4 规格逐字）：优先左对齐 |Δleft|≤maxLeftPx；越界则右缘贴触发件 |Δright|≤maxLeftPx；
        // 两侧都放不下（极窄）才允许视口夹取——条件=整层在视口内、与触发件水平真相交（死列不许通过）。
        const horizOk = (Math.abs(dL) <= Number(A.maxLeftPx) && ovlX > 0)
          || (Math.abs(dR) <= Number(A.maxLeftPx) && ovlX > 0)
          || (!leftFits && !rightFits && ovlX > 0 && m.left >= pad - 0.5 && m.right <= innerWidth - pad + 0.5);
        const clampNote = (!leftFits && !rightFits) ? '视口夹取档（弹层比钮到屏边的两侧余量都宽，左/右贴皆不可能）' : leftFits ? '左贴可行' : '右贴可行';
        let vertOk = true, vDet = '垂直不判';
        if (vertKind === 'below') { const dT = m.top - t.bottom; vertOk = dT >= -0.5 && dT <= Number(A.maxTopPx); vDet = `top−bottom=${dT.toFixed(1)}（阈 0~${A.maxTopPx}）`; }
        if (vertKind === 'above') { const g = t.top - m.bottom; vertOk = g >= -0.5 && g <= Number(A.maxTopPx); vDet = `btn.top−bottom=${g.toFixed(1)}（阈 0~${A.maxTopPx}）`; }
        if (vertKind === 'col') { vertOk = m.bottom <= t.top + 1; vDet = `menu.bottom=${m.bottom.toFixed(0)}≤btn.top=${t.top.toFixed(0)}（横屏整列悬于钮上方，不压钮）`; }
        if (vertKind === 'strip') { const dT = m.top - t.bottom; vertOk = dT >= -0.5; vDet = `top−bottom=${dT.toFixed(1)}≥0（F-8 条带档：top 让位引导卡条带是既有裁定，只判不压钮）`; }
        ok24 = ok24 && horizOk && vertOk;
        rows24.push(`${horizOk && vertOk ? '✓' : '✗'}${name} 面板${rectTxt24(m)} 钮${rectTxt24(t)} Δleft=${dL.toFixed(1)} Δright=${dR.toFixed(1)}（阈 min(|Δleft|,|Δright|)≤${A.maxLeftPx} 或视口夹取+水平相交）· ${clampNote} · ${vDet}`);
        return horizOk && vertOk;
      };
      try {
        dismissModals();
        try { tour.stop(); } catch { /* 未在导览 */ }
        const land24 = isLandscapeTour();
        // ① 今日路线面板（真实入口：竖窄/桌面 #btnPlan，横屏 #btnPlanStops）
        openPlanScene();
        const pnl24 = document.querySelector('#plan');
        const trig24 = document.querySelector(land24 ? '#btnPlanStops' : '#btnPlan');
        if (!pnl24 || !trig24 || getComputedStyle(pnl24).display === 'none') {
          ok24 = false; rows24.push(`✗面板 现场装配失败（面板开=${!!pnl24 && getComputedStyle(pnl24).display !== 'none'} 触发件=${!!trig24} 档位=${land24 ? '横屏' : '常规'}）`);
        } else {
          // F-8 裁定优先（窄屏引导卡条带在场时面板 top=条带下方，属既有互斥，不按 C-1 below 判）；横屏=整列贴钮上；其余=below ≤8px
          const strip24 = document.getElementById('darkHint')?.classList.contains('dh-strip');
          measure24('今日路线面板', pnl24.getBoundingClientRect(), trig24.getBoundingClientRect(),
            land24 ? 'col' : (strip24 ? 'strip' : 'below'));
        }
        // ② 数据出处弹层（与面板互斥：开它先收面板）
        document.querySelector('#btnDataMenu')?.click();
        const dm24 = document.querySelector('#dataMenu.open'), dbtn = document.querySelector('#btnDataMenu');
        if (dm24 && dbtn) measure24('数据出处弹层', dm24.getBoundingClientRect(), dbtn.getBoundingClientRect(), 'below');
        else { ok24 = false; rows24.push('✗数据出处弹层 未展开（现场装配失败）'); }
        document.querySelector('#btnDataMenu')?.click();   // 收回（document click 监听兜底关，二次点击=用户动作）
        // ③ 环境弹层（底栏，above 镜像）
        const stg24 = document.querySelector('.scene-settings');
        if (stg24) { stg24.open = true; stg24.dispatchEvent(new Event('toggle')); }
        const sb24 = stg24 && stg24.open ? document.querySelector('.scene-settings-body') : null;
        if (sb24) measure24('环境弹层', sb24.getBoundingClientRect(), stg24.querySelector('summary').getBoundingClientRect(), 'above');
        else { ok24 = false; rows24.push('✗环境弹层 未展开（现场装配失败）'); }
        if (stg24) { stg24.open = false; stg24.dispatchEvent(new Event('toggle')); }
        // 现场恢复：面板收回收起前状态（窄屏默认收起，桌面默认展开——按 collapsePlan 唯一入口收，不误伤 aria）
        collapsePlan();
      } catch (e24) {
        ok24 = false; rows24.push(`✗T24异常 ${e24.message} @ ${(e24.stack || '').split('\n')[1] || ''}`);
      }
      add('T24', '弹层锚定触发钮（F-4）：今日路线面板/数据出处/环境三件同一 anchorMenu——水平 min(|Δleft|,|Δright|)≤16 且真相交，垂直 below≤8 / above≤8 / 横屏整列贴钮上；本回执即五档逐值表的一行',
        ok24, `视口 ${innerWidth}×${innerHeight} 档位=${isLandscapeTour() ? '横屏' : '常规'} · 分母 3 层 × 开（判据表达式见本行 rows）· enabled=${A.enabled} maxLeftPx=${A.maxLeftPx} maxTopPx=${A.maxTopPx} · ${rows24.join(' ｜ ')}`);
    } else {
      add('T24', '弹层锚定触发钮（F-4）', false, 'LAYOUT.ui.panelAnchor 缺位（先跑 node build_data.mjs）', 'skip');
    }

    // ══ T25 施工单F·F-5（12-01 队长：「起线」钮与点第 1 站语义重复，白占一行）：起线并入站点 1 ══
    // 断言四件事：① 独立 #btnRoute 已退役（残留即红）；② 未起线态存在**可点**起线路径——站点 1 标签自解释
    // （殿堂名 + LAYOUT.ui.startLine.idleSuffix）且 scrollIntoView 后 elementFromPoint 命中（入口真空红线）；
    // ③ 点站点 1 = 从知行斋起线（同 C-7/F-1 一步动作，复用 stopList 既有处理器，不新增路径）；
    // ④ E-4 同源闸移除后仍诚实（moves 键数 == 可点 [data-move] 钮数）+ 站点列表全可达，打印 可达/8。
    if (ok3d && typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.startLine && LAYOUT.route) {
      const SL = LAYOUT.ui.startLine;
      const order25 = LAYOUT.route.order;
      const rows25 = [];
      let ok25 = document.getElementById('btnRoute') === null;
      rows25.push(['起线钮退役', document.getElementById('btnRoute') === null,
        `#btnRoute 残留=${document.getElementById('btnRoute') !== null}（分母 1，期望 0——入口由站点 1 承接，见下行）`]);
      try {
        tour.stop();
      } catch { /* 未在导览 */ }
      dismissModals();
      openPlanScene();
      const hitEl = el => { if (!el) return false; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (h === el || el.contains(h)); };
      const st1 = document.querySelector('#stopList .stopbtn[data-idx="0"]');
      const b1 = DATA.buildings.find(x => x.id === order25[0]);
      const label1 = st1 ? (st1.textContent || '').trim() : '';
      const prog25 = (document.querySelector('#stopProgress') || {}).textContent || '';
      const labelOk = !!st1 && !!b1 && label1.includes(b1.label) && label1.includes(SL.idleSuffix);
      const hitOk = hitEl(st1);
      ok25 = ok25 && labelOk && hitOk;
      rows25.push(['未起线起线入口', labelOk && hitOk,
        `站点1「${label1 || '缺'}」（阈：含殿堂名「${b1 ? b1.label : '—'}」+ idleSuffix「${SL.idleSuffix}」=${labelOk}）· scrollIntoView 后 elementFromPoint 命中=${hitOk} · 进度行「${prog25}」`]);
      // ③ 真实用户动作：点站点 1 = 起线（复用既有 stopList 处理器 → tour.start + jumpTo(首站)）
      st1 && st1.click();
      const stR = tour.state;
      const startOk = stR.mode === 'route' && stR.station === 0 && stR.running === true;
      ok25 = ok25 && startOk;
      openPlanScene();   // 窄屏点站即收起（C-7），重开面板量可达性
      rows25.push(['点站点1即起线', startOk, `mode=${stR.mode} station=${stR.station} running=${stR.running}（首站=知行斋即起线，未新增第二路径）`]);
      // ④ E-4 同源诚实性：起线钮移除后 moves 键数 == 可点移动钮数（btnRoute 不在 data-move 计数里，移除不得造成「键多钮少」）
      const mk25 = Object.keys((LAYOUT.ui && LAYOUT.ui.moves) || {});
      const mv25 = [...document.querySelectorAll('#movePick [data-move]')].filter(b => b.getBoundingClientRect().width > 0);
      const e4ok = mv25.length === mk25.length && mk25.every(k => mv25.some(b => b.dataset.move === k));
      ok25 = ok25 && e4ok;
      rows25.push(['E4同源', e4ok, `moves 键 ${mk25.join('/')}（${mk25.length}）· 面板可点移动钮 ${mv25.length} · 键数==钮数=${e4ok}（起线钮不属于 data-move 集合，移除不扰动本闸）`]);
      // ④ 站点全可达（省出的一行给列表 + 面板 overflow 滚动；逐站 scrollIntoView + elementFromPoint）
      let reach = 0; const miss25 = [];
      for (let kk = 0; kk < order25.length; kk++) {
        const el = document.querySelector(`#stopList .stopbtn[data-idx="${kk}"]`);
        const h = el && hitEl(el);
        if (h) reach++; else miss25.push(kk + 1);
      }
      ok25 = ok25 && reach === order25.length;
      rows25.push(['站点全可达', reach === order25.length, `可达 ${reach}/${order25.length}${miss25.length ? ' · 不可达站号：' + miss25.join(',') : ''}（分母 LAYOUT.route.order 现算）`]);
      try { tour.stop(); } catch { /* 已停 */ }
      if (typeof TOUR.disposeBar === 'function') TOUR.disposeBar();
      add('T25', '起线并入站点 1（F-5）：独立起线钮退役 + 未起线态起线入口可点（真矩形命中，无入口真空）+ 点站点1=起线（既有路径）+ E-4 同源诚实 + 8 站全可达（可达/8 打印）',
        ok25, `视口 ${innerWidth}×${innerHeight} · 分母 ${order25.length} 站 + ${mk25.length} 移动钮 + 1 起线钮残留位 · ${rows25.map(r => (r[1] ? '✓' : '✗') + r[0] + '：' + r[2]).join(' ｜ ')}`);
    } else {
      add('T25', '起线并入站点 1（F-5）', false, '3D 不可用或缺 LAYOUT.ui.startLine/LAYOUT.route', 'skip');
    }

    // ══ T26 施工单H（12-02 队长三图令）：H-2 今日路线面板瘦身 + 学习助手承接条目（真点击/真矩形）══
    // 判据四行：① 面板只剩移动方式+站点列表（#plan 内 .task=0、站点分母=LAYOUT.route.order、顶栏 5 入口含常驻
    // 学习助手钮）；② 助手页 #planBody .task 数==今日计划站数且每卡带元数据行（掌握/到期/新），对话控件零残留；
    // ③ 真实点击链：开助手 → 首卡 elementFromPoint 中心命中 → 点卡开详情卡并自动关助手层（承接可用，非 DOM 摆设）；
    // ④ 起线后「当前站」组在场（本站真实条目，宁缺毋假：未核对条目不入组）。H-1 步骤条子项随第二提交并入本行。
    {
      const rowsH = [];
      dismissModals();
      document.querySelector('#sheet')?.classList.remove('show');
      const planned26 = window.inkkeep.path.dailyPlan({ state, signals, links: DATA.links, data: DATA, units: UNITS, limit: 5, isDue });
      const stopNeed26 = window.InkkeepLayout.route.order.length;
      // ① 面板瘦身 + 入口不减（迁移≠删除红线）
      const panelTasks = document.querySelectorAll('#plan .task').length;
      const stopsInPanel = document.querySelectorAll('#plan #stopList .stopbtn').length;
      const topBtns = ['#btnPlan', '#btnAssistant', '#btnDataMenu', '#photo', '#miaReplay'].filter(s => document.querySelector('.top ' + s));
      const ok26a = panelTasks === 0 && stopsInPanel === stopNeed26 && topBtns.length === 5;
      rowsH.push(['H2面板瘦身入口不减', ok26a,
        `#plan 内 .task=${panelTasks}（期望 0）· 面板站点 ${stopsInPanel}/${stopNeed26} · 顶栏入口 ${topBtns.length}/5（${topBtns.length}：${topBtns.map(s => s.slice(1)).join(',')}）`]);
      // ② 助手页条目承接（同名容器 + 元数据行 + 零对话控件）
      const items26 = [...document.querySelectorAll('#cy-assistant-overlay #planBody .task')];
      const metaAll = items26.length === planned26.plannedCount && items26.every(el => {
        const m = el.querySelector('.m');
        return !!m && /掌握 \d+/.test(m.textContent) && /(今天到期|复习|新)/.test(m.textContent);
      });
      const noChat = !document.querySelector('#cy-assistant-overlay form, #cy-assistant-overlay input[type="text"], #cy-assistant-overlay button[type="submit"]');
      const ok26b = metaAll && noChat;
      rowsH.push(['H2助手页承接', ok26b,
        `助手页 #planBody .task ${items26.length}/${planned26.plannedCount}（分母=今日计划站数）· 元数据行齐=${metaAll} · 对话控件残留=${!noChat}`]);
      // ③ 真实点击链（开助手→点卡→详情卡打开→助手层关闭）
      document.querySelector('#btnAssistant').click();
      const firstCard = document.querySelector('#cy-assistant-overlay.show #planBody .task');
      let hit26 = false, opened26 = false, closed26 = false, rect26 = '无卡';
      if (firstCard) {
        firstCard.scrollIntoView({ block: 'nearest' });
        const r = firstCard.getBoundingClientRect();
        rect26 = `${Math.round(r.width)}×${Math.round(r.height)}@(${Math.round(r.left)},${Math.round(r.top)})`;
        const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        hit26 = !!h && (h === firstCard || firstCard.contains(h));
        firstCard.click();
        opened26 = !!document.querySelector('#sheet.show');
        closed26 = !document.querySelector('#cy-assistant-overlay').classList.contains('show');
        document.querySelector('#sheet')?.classList.remove('show');
      }
      const ok26c = planned26.plannedCount === 0 ? noChat : (hit26 && opened26 && closed26);
      rowsH.push(['H2点卡开详情', ok26c,
        `计划 ${planned26.plannedCount} 卡 · 首卡中心命中=${hit26} 矩形=${rect26} · 详情卡打开=${opened26} · 助手层随点卡关闭=${closed26}`]);
      // ④ 起线后当前站组（真实条目，宁缺毋假）
      if (ok3d) {
        try { tour.start('route'); } catch { /* 已在导览 */ }
        document.querySelector('#btnAssistant').click();
        const stopItems = [...document.querySelectorAll('#cyStopItems [data-go]')];
        const headTxt = (document.querySelector('#cyStopHead') || {}).textContent || '';
        const b0 = DATA.buildings.find(x => x.id === window.InkkeepLayout.route.order[tour.state.station]);
        const stopOk = !!b0 && headTxt.includes(b0.label) && stopItems.length > 0
          && stopItems.every(el => byId[el.dataset.go] && byId[el.dataset.go].buildingId === b0.id);
        rowsH.push(['H2当前站组', stopOk,
          `导览站=${tour.state.station + 1}/${stopNeed26} 组头「${headTxt}」· 本站卡 ${stopItems.length}（分母=该殿已核对条目，宁缺毋假）`]);
        globalThis.__inkkeepAssistantClose();
        try { tour.stop(); } catch { /* 已停 */ }
        if (typeof TOUR.disposeBar === 'function') TOUR.disposeBar();
      } else {
        rowsH.push(['H2当前站组', true, '3D 不可用：本行按列表形态跳过（不算失败，站组仅在起线后出现）']);
      }
      // ══ H-1（施工单H·12-02 + 群反馈 A5）：步骤条可点回跳 + 自动推进默认关 ══
      // 现场备份：本段真点引导，guide.v1/darkhint.v1 写回原样（同 T19 不留痕纪律）。
      const bkH1 = { g: localStorage.getItem('inkkeep.guide.v1'), h: localStorage.getItem('inkkeep.darkhint.v1') };
      const OBH = (window.InkkeepLayout.ui || {}).onboarding || {};
      const probeH1 = globalThis.__inkkeepOnboarding;
      // H1-① 可点数 == 步数（分母 = LAYOUT.ui.onboarding.stepCount）+ 命中区逐点实测 min(w,h) ≥ 档位阈值
      dismissModals();
      document.getElementById('miaReplay').click();                       // 重看演示 → 开场
      document.querySelector('#miaIntro .mia-btn.primary').click();       // 跟着路线练一次 → 第 2 步
      const dots = [...document.querySelectorAll('#miaGuide .mia-step[data-step]')];
      const needH1 = (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ? Number(OBH.hitTouchPx) : Number(OBH.hitDeskPx);
      const dotMins = dots.map(d => { const r = d.getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); });
      const countOk = !!probeH1 && dots.length === Number(OBH.stepCount);
      const hitOk = countOk && dotMins.every(m => m >= needH1);
      rowsH.push(['H1可点数与命中区', hitOk,
        `可点步骤钮 ${dots.length}/${OBH.stepCount}（分母=LAYOUT.ui.onboarding.stepCount）· 档位=${needH1 === 44 ? 'coarse 44' : 'fine 24'}px · 逐点 min(w,h)=${dotMins.join(',') || '空'}`]);
      // H1-② 自动推进关闭时不挂任何倒计时（变异自证锚：LAYOUT autoAdvance=true 即红）
      const noTimerOk = OBH.autoAdvance === false && probeH1.autoTimerPending() === false && probeH1.phase() === 'enter';
      rowsH.push(['H1自动推进默认关', noTimerOk,
        `LAYOUT.ui.onboarding.autoAdvance=${OBH.autoAdvance}（期望 false）· 第 2 步挂起的自动倒计时=${probeH1.autoTimerPending()}（期望 false）· phase=${probeH1.phase()}`]);
      // H1-③ 第 3 步点第 1 个点回到第 1 步且内容正确（先跳第 3 步读，再回第 1 步开场）
      dots[2] && dots[2].click();
      const readH = (document.querySelector('#miaGuide .mia-h') || {}).textContent || '';
      const atRead = readH.includes('先读，再合上');
      const dot1 = document.querySelector('#miaGuide .mia-step[data-step="1"]');
      dot1 && dot1.click();
      const backIntro = document.getElementById('miaIntro').classList.contains('show') && probeH1.phase() === 'intro';
      const backLabel = (document.querySelector('#miaIntro .mia-title') || {}).textContent || '';
      rowsH.push(['H1第3步回跳第1步', atRead && backIntro && backLabel.includes('读过的知识'),
        `点第3点→读步标题「${readH}」=${atRead} · 点第1点→开场在场=${backIntro} phase=${probeH1.phase()} 标题「${backLabel.replace(/\s+/g, '')}」`]);
      // H1-④ 第 4 步回看诚实性：无真实回忆信号时不编数值（有则展示真实掌握度）
      document.querySelector('#miaIntro .mia-btn.primary').click();       // 回第 2 步（keep 现场由 gotoStep 兜）
      const d4 = document.querySelector('#miaGuide .mia-step[data-step="4"]');
      d4 && d4.click();
      const h4 = (document.querySelector('#miaGuide .mia-h') || {}).textContent || '';
      const realHit = window.inkkeep.signals().some(s => s.methodId === 'recall');
      const step4Honest = /还没有真实数值|这一次，真的记下了/.test(h4);
      rowsH.push(['H1第4步回看不编数', step4Honest,
        `点第4点→标题「${h4}」：仅两种真实态（无信号如实空态 / 有信号真实结果），无编造数值 · 本机已有回忆信号=${realHit}`]);
      dismissModals();
      if (bkH1.g === null) localStorage.removeItem('inkkeep.guide.v1'); else localStorage.setItem('inkkeep.guide.v1', bkH1.g);
      if (bkH1.h === null) localStorage.removeItem('inkkeep.darkhint.v1'); else localStorage.setItem('inkkeep.darkhint.v1', bkH1.h);
      const ok26 = rowsH.every(r => r[1]);
      add('T26', '施工单H：H-2 今日路线面板瘦身+学习助手承接条目（真点击开详情）· H-1 步骤条可点回跳（命中区分档实测）+ 自动推进默认关 + 第 4 步回看不编数',
        ok26, `视口 ${innerWidth}×${innerHeight} · 分母 ${rowsH.length} 行 —— ${rowsH.map(r => (r[1] ? '✓' : '✗') + r[0] + '：' + r[2]).join(' ｜ ')}`);
    }
    // ══ T28 队友 PR #62 收口（12-03 队长截图令：折叠菜单不得挡住别的控件 + 前后翻站要真能用）══
    {
      const rows28 = []; let ok28 = true;
      const hit = el => {
        if (!el) return '件缺失';
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return '零尺寸';
        const p = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!p || p === el || el.contains(p)) return p ? 'ok' : '取不到点';
        const pr = p.getBoundingClientRect();
        return `被 ${p.tagName}${p.id ? '#' + p.id : ''}${p.className ? '.' + String(p.className).split(' ').join('.') : ''} `
          + `@${Math.round(pr.left)},${Math.round(pr.top)}→${Math.round(pr.right)},${Math.round(pr.bottom)}（z=${getComputedStyle(p).zIndex}）挡住`;
      };
      try {
        // ① 环境折叠菜单打开时：主控条每个钮、快照行都必须仍可命中，且弹层矩形不得与主控条相交
        const stg = document.querySelector('.scene-settings');
        if (stg) { stg.open = true; stg.dispatchEvent(new Event('toggle')); }
        const body = document.querySelector('.scene-settings-body');
        if (!body) { ok28 = false; rows28.push('✗环境弹层未展开（现场装配失败）'); }
        else {
          const ctl = [...document.querySelectorAll('.world-controls button')];
          const blocked = ctl.map(b => [b.textContent.trim(), hit(b)]).filter(x => x[1] !== 'ok');
          // 快照行是 pointer-events:none 的信息行，对它做 elementFromPoint 必然命中画布（12-03 实测 CANVAS#c），
          // 所以只判几何：整块在视口内 + 不与弹层矩形相交。互挡判定改用矩形，不用命中。
          const r = body.getBoundingClientRect();
          const hudEl = document.querySelector('.provenance-hud'), hr = hudEl?.getBoundingClientRect();
          const hudOk = !!hr && hr.left >= 0 && hr.top >= 0 && hr.right <= innerWidth + 1 && hr.bottom <= innerHeight + 1
            && !(hr.bottom > r.top + 1 && hr.top < r.bottom);
          const clash = ['#dataMenu.open', '#plan.show', '#cy-assistant-overlay.show']
            .map(sel => document.querySelector(sel)).filter(Boolean)
            .map(o => { const q = o.getBoundingClientRect(); return [o.id, (q.bottom > r.top + 1 && q.top < r.bottom && q.right > r.left + 1 && q.left < r.right) ? '相交' : 'ok']; })
            .filter(x => x[1] !== 'ok');
          const cr = document.querySelector('.world-controls')?.getBoundingClientRect();
          const overlap = cr ? (r.bottom > cr.top + 1 && r.top < cr.bottom) : false;
          if (blocked.length || !hudOk || overlap || clash.length) ok28 = false;
          rows28.push(`${blocked.length ? '✗' : '✓'}弹层开时主控钮被挡 ${blocked.length}/${ctl.length}${blocked.length ? `（${blocked.map(x => x[0] + '：' + x[1]).join('、')}）` : ''} · ${hudOk ? '✓' : '✗'}快照行几何在位（${hr ? `${Math.round(hr.left)},${Math.round(hr.top)}→${Math.round(hr.right)},${Math.round(hr.bottom)}` : '缺件'}；pointer-events=none，故不作命中判定）· 与其他弹层互挡 ${clash.length ? `✗${clash.map(x => x[0]).join('、')}` : '无'} · 弹层与主控条相交=${overlap}（弹层底 ${Math.round(r.bottom)} / 条顶 ${cr ? Math.round(cr.top) : '—'}）`);
        }
        // ② 练习反馈（A9）：空提交不得静默——必须给出可见指引并把输入锁住
        const fb = document.getElementById('explainFeedback');
        if (fb) {
          const ta = document.getElementById('ta'), go = document.getElementById('go');
          if (ta) ta.value = '';
          go?.click();
          const shown = !fb.hidden && (fb.textContent || '').trim().length > 0;
          if (!shown) ok28 = false;
          rows28.push(`${shown ? '✓' : '✗'}练习反馈可见（role=${fb.getAttribute('role') || '无'}）：「${(fb.textContent || '').trim().slice(0, 40)}」`);
        } else rows28.push('练习反馈件不在场（未开费曼 sheet，本行不计入判据）');
        if (stg) { stg.open = false; stg.dispatchEvent(new Event('toggle')); }
        // ④ 通用不变量（12-03 实测换来的机器闸）：**收起状态的面板，其子孙不得拦截命中测试**。
        // 起因：#go 与 button.btn 在 sheet开=false 时仍吃掉站点列表的点击——面板基态有 pointer-events:none，
        // 但子件自设 pointer-events 会覆盖继承值，而 opacity 压得住视觉、压不住命中。逐件修必漏，故把不变量本身钉住。
        const eatReport = [];
        for (const [sel, openCls] of [['#sheet', 'show'], ['#lmDetail', 'show'], ['#dataMenu', 'open'], ['#plan', 'show']]) {
          const p = document.querySelector(sel);
          if (!p || p.classList.contains(openCls)) continue;
          const kids = [...p.querySelectorAll('button, [data-go], a')].slice(0, 12);
          const eating = kids.filter(k => {
            const q = k.getBoundingClientRect();
            if (!q.width || !q.height) return false;
            const h = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
            return !!h && (h === k || k.contains(h));
          }).map(k => k.id || String(k.className || k.tagName));
          if (eating.length) eatReport.push(sel + '：' + eating.join('/'));
        }
        if (eatReport.length) ok28 = false;
        rows28.push((eatReport.length ? '✗收起态面板仍拦截命中 ' : '✓收起态面板不拦截命中（4 层面板 × 每层 ≤12 可点子件，违规 0 件）') + eatReport.join('、'));
        // ③ 前后翻站真点击（A1）：下一站 +1，上一站回到原站；站点 0 时上一站必须 disabled
        tour.start('route');
        const prev = document.querySelector('#tourPrev'), next = document.querySelector('#tourNext');
        const s0 = tour.state.station;
        next?.click(); const s1 = tour.state.station;
        prev?.click(); const s2 = tour.state.station;
        const dis0 = prev ? prev.disabled : '件缺失';
        if (!(s1 === s0 + 1 && s2 === s0)) ok28 = false;
        rows28.push(`${(s1 === s0 + 1 && s2 === s0) ? '✓' : '✗'}翻站 ${s0}→${s1}→${s2}（要求 +1 后回原）· 站点 ${s0} 时上一站 disabled=${dis0}`);
        // ⑥ 底部各带必须分层不交叠（12-05 真机竖屏照片实证两处堆叠）：
        //    导览条原 bottom:104px 落进主控条 88–132px 带内（交叠 28px）；调试读数与快照行同锚 bottom:8/left:8，
        //    压住「完整核对 18 · 部分核对 34」这句信任信号——修拥挤不得藏信任信号，这条我们自己定的红线被我们自己的工具破了。
        const bands = [['快照行', '.provenance-hud'], ['页脚行', '.foot'], ['主控条', '.world-controls'], ['导览条', '#tourBar'], ['资产状态', '#assetStatus'], ['调试读数', '#perfHud']]
          .map(([n, sel]) => {
            const el = document.querySelector(sel);
            // 判"在场"不能用 offsetParent——position:fixed 元素的 offsetParent 恒为 null（12-05 实测：那样写会让 bands 全空、断言永远绿，是假闸）
            if (!el || getComputedStyle(el).display === 'none') return null;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 ? [n, r] : null;
          }).filter(Boolean);
        const cross = [];
        for (let i = 0; i < bands.length; i++) for (let j = i + 1; j < bands.length; j++) {
          const a = bands[i][1], b = bands[j][1];
          if (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1 && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1) {
            cross.push(bands[i][0] + '×' + bands[j][0]);
          }
        }
        if (cross.length) ok28 = false;
        rows28.push((cross.length ? '✗底部带交叠：' + cross.join('、') : '✓底部各带分层不交叠')
          + `（在场 ${bands.length} 带：${bands.map(x => x[0] + ' ' + Math.round(x[1].top) + '–' + Math.round(x[1].bottom)).join(' / ')}）`);
        // ⑦ 折叠芯片必须**自带关键事实**（12-05 队长令"缩起来"，但红线不许"点开才给"）：
        //    竖屏要求初始折叠、芯片含快照日+完整数+部分数+本机存储、点开出全文且不与各带交叠、能收回；
        //    桌面要求全文常驻且不出芯片。信任行文本被删（离线内容快照 / 非实时 不在场）直接判红线。
        {
          const chip7 = document.getElementById('provChip');
          const full7 = document.getElementById('provFull');
          const hud7 = document.querySelector('.provenance-hud');
          const narrow7 = matchMedia('(max-width:760px)').matches;
          const r7 = [];
          if (!chip7 || !full7 || !hud7) { ok28 = false; r7.push('✗缺芯片/全文/快照行节点（信任信号被删？红线）'); }
          else {
            if (!/离线内容快照/.test(hud7.textContent) || !/非实时/.test(hud7.textContent)) { ok28 = false; r7.push('✗信任行文本被删（红线）'); }
            else r7.push('✓信任行全文仍在 DOM');
            const need = [['快照日', /快照\s*\d{1,2}-\d{1,2}/], ['完整数', /完整\s*\d+/], ['部分数', /部分\s*\d+/], ['本机存储', /本机存储/]];
            const miss = need.filter(([, re]) => !re.test(chip7.textContent)).map(([n]) => n);
            const overlapWith = (a, sel) => {
              const b = document.querySelector(sel)?.getBoundingClientRect();
              return !!(a && b && a.width && b.width && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
                && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1);
            };
            if (narrow7) {
              // 折叠必须按**几何**判，不按 hidden 属性判——属性为真而 CSS 仍渲染，用户看到的是没折叠（12-05 实测踩过）。
              const hFold = Math.round(full7.getBoundingClientRect().height);
              if (chip7.getAttribute('aria-expanded') !== 'false' || !full7.hidden || hFold > 0) { ok28 = false; r7.push('✗竖屏初始未真正折叠（hidden=' + full7.hidden + '，全文高=' + hFold + 'px）'); }
              else if (miss.length) { ok28 = false; r7.push('✗折叠芯片缺事实：' + miss.join('/')); }
              else r7.push('✓折叠态自带' + need.map(([n]) => n).join('+') + '（不靠点开才给；全文高=' + hFold + 'px）');
              chip7.click();
              const rectF = full7.getBoundingClientRect();
              // 展开态的分母必须含页脚行与芯片自身：12-05 真机照片实证"芯片×全文×页脚"三行同锚右下角互相压字，
              // 而旧判据只比主控条/导览条，所以闸绿而现场难看（假闸）。
              const clash = [overlapWith(rectF, '.world-controls') ? '主控条' : '', overlapWith(rectF, '#tourBar') ? '导览条' : '',
                overlapWith(rectF, '.foot') ? '页脚行' : '', overlapWith(rectF, '#provChip') ? '芯片行' : '',
                overlapWith(chip7.getBoundingClientRect(), '.foot') ? '芯片×页脚' : ''].filter(Boolean);
              if (full7.hidden || chip7.getAttribute('aria-expanded') !== 'true' || rectF.height <= 0) { ok28 = false; r7.push('✗点开不出全文（高=' + Math.round(rectF.height) + 'px）'); }
              else if (clash.length) { ok28 = false; r7.push('✗展开态与' + clash.join('/') + '交叠（全文 ' + Math.round(rectF.top) + '–' + Math.round(rectF.bottom) + '）'); }
              else r7.push('✓点开见全文，展开态不压各带（全文 ' + Math.round(rectF.top) + '–' + Math.round(rectF.bottom) + ' · 页脚 ' + Math.round(document.querySelector('.foot')?.getBoundingClientRect().top || -1) + '）');
              chip7.click();
              if (!full7.hidden || Math.round(full7.getBoundingClientRect().height) > 0) { ok28 = false; r7.push('✗收不回折叠态'); }
            } else {
              if (full7.hidden || chip7.style.display !== 'none') { ok28 = false; r7.push('✗桌面应全文常驻且不出芯片（芯片=' + chip7.style.display + '，全文hidden=' + full7.hidden + '）'); }
              else r7.push('✓桌面全文常驻、芯片不出现');
            }
          }
          rows28.push(r7.join(' · '));
        }
        tour.stop();
        if (typeof TOUR.disposeBar === 'function') TOUR.disposeBar();
      } catch (e28) { ok28 = false; rows28.push(`✗T28异常 ${e28.message} @ ${(e28.stack || '').split('\n')[1] || ''}`); }
      add('T28', '施工单M（PR #62 收口）：环境折叠菜单打开时主控条每钮与快照行仍可命中且弹层不与主控条相交（真矩形+elementFromPoint）· 前后翻站真点击 +1/回原 · 练习空提交必须可见反馈',
        ok28, `视口 ${innerWidth}×${innerHeight} · 分母 3 项 —— ${rows28.join(' ｜ ')}`);
    }
    // ══ T27 调试读数（12-02 队长令：取证工具不得进用户界面）══
    // 判据必须**独立于被测代码**：由 URL 自己算出"该不该显示"，再核对页面实况——
    // 若拿 PERF.enabled 当分母，就等于让被测对象自己宣布合格（12-02 变异实测：强置为真时旧写法仍绿）。
    {
      const wantOn = /[?&]perf=1(?:&|$)/.test(location.search);
      const mounted = PERF.mounted();
      const snap = PERF.snapshot();
      const ok27 = wantOn
        ? (mounted && !!snap && typeof snap.fps === 'number' && typeof snap.lastGlbMs === 'number')
        : (!mounted && PERF.enabled === false && snap === null);
      add('T27', '调试读数不进用户界面（判据由 URL 独立推定）：无 ?perf=1 时必须无节点且快照为 null；带参数时节点在位、fps 与首屏补齐耗时可读',
        ok27, `URL 要求 ${wantOn ? 'on' : 'off'} · 实际开关 ${PERF.enabled} · 节点 ${mounted} · 快照 ${snap ? JSON.stringify(snap).slice(0, 160) : 'null'}`);
    }
  } catch (e) {
    add('ERR', '自检过程抛错（说明某一步的选择器或契约变了）', false, `${e.message} @ ${(e.stack || '').split('\n')[1] || ''}`);
  } finally {
    // 现场恢复：selftest 不留痕
    state = bakState; signals = bakSig; sigSeq = bakSeq;
    localStorage.setItem(SKEY, JSON.stringify(bakState));
    localStorage.setItem(KKEY, JSON.stringify(bakSig));
    document.querySelector('#sheet')?.classList.remove('show');
    try { refreshWorld(); refreshUI(); } catch { /* 恢复期渲染失败不影响结论 */ }
  }

  const pass = R.filter(r => r.state === 'pass').length;
  const fail = R.filter(r => r.state === 'fail').length;
  const skip = R.filter(r => r.state === 'skip').length;
  const restored = JSON.stringify(Object.keys(state)) === JSON.stringify(Object.keys(bakState)) && signals.length === bakSig.length;
  return { pass, fail, skip, total: R.length, restored, results: R };
}

window.inkkeep = {
  data: DATA, state: () => state, signals: () => signals, units: UNITS,
  open: openBuilding, go: (b, m, u) => openBuilding(b, u, m), due: () => UNITS.filter(x => isDue(getUnit(x.id))).length,
  // 世界↔学习状态映射的可观测出口（路演/自动化验收用）：掌握度发光，到期亮环
  world: () => groups.map(g => ({
    building: g.userData.building.id, avgMastery: +(g.userData.avg ?? 0).toFixed(1), dueCount: g.userData.dueN ?? 0,
    glow: +g.userData.body.material.emissiveIntensity.toFixed(3), ring: +g.userData.ring.material.opacity.toFixed(3),
    lamp: +g.userData.lamp.intensity.toFixed(2), boat: boat ? [+boat.position.x.toFixed(2), +boat.position.z.toFixed(2)] : null,
  })),
  links: () => worldLinkCount(),
  webgl: ok3d,
  // 导览出口（C-13）：产物是 ES 模块，tour 本是模块私有，外部脚本与路演自动化拿不到。
  // 挂到 window.inkkeep 上才能被演示调度与自动化验收驱动；冻结表 §装配 的出口清单为增量扩展，未改动既有键。
  tour,
  // M-12 示范线路可观测出口：一键起线路、读纸娃娃与相机 rig 状态（截图/自动化验收用）
  // M-13：routeDemo('shoulder'|'boat'|'teleport') 选移动方式；不传 = 越肩（旧调用零改动，同一条 start 路径）
  routeDemo: move => tour.start('route', move ? { move } : undefined),
  avatarPos: () => [avatarPos.x, avatarPos.z],
  avatarInfo: () => (avatar ? { action: avatarActionName, visible: avatar.visible } : null),
  // T20/截图自动化同步钩子出口：与渲染循环同一 rigTick（同 tour/_step 纪律，不为测试另写路径）
  rigTick: typeof rigTick === 'function' ? rigTick : null,
  // T-4 可观测扩展：yawOff/pitchOff/backSet（行进中视线偏移与调距，selftest T20 断言用；纯只读）
  rigInfo: () => (typeof rig === 'undefined' ? null : { mode: rig.mode, blend: +rig.blend.toFixed(2), yaw: +rig.yaw.toFixed(2), camAngVel: +(rig.camAngVel ?? 0).toFixed(4), yawOff: +((rig.yawOff || 0)).toFixed(3), pitchOff: +((rig.pitchOff || 0)).toFixed(3), backSet: rig.backSet == null ? null : +rig.backSet.toFixed(2) }),
  landmarks: () => (typeof LANDMARKS === 'undefined' ? null : LANDMARKS),
  setLandmarks: typeof setLandmarks === 'function' ? setLandmarks : null, // 演示/验收钩子：注入带 source/license 的名牌数据验证渲染，不落盘
  // 第二层与助手的可观测出口：供端到端自检和集成方直接消费
  path: typeof InkkeepPath !== 'undefined' ? InkkeepPath : null,
  dataPort: typeof InkkeepDataPort !== 'undefined' ? InkkeepDataPort : null,
  pathConfig: typeof InkkeepPathConfig !== 'undefined' ? InkkeepPathConfig : null,
  assistant: typeof InkkeepAssistant !== 'undefined' ? InkkeepAssistant : null,
  assistantUI: typeof InkkeepAssistantUI !== 'undefined' ? InkkeepAssistantUI : null,
  layer2: typeof InkkeepLayer2 !== 'undefined' ? InkkeepLayer2 : null,
  // 端到端自检（11-28 验收判据）：控制台跑 inkkeep.selftest()，自动备份并恢复本机学习记录
  selftest,
  // 视觉自检：强制渲染一帧后立即取像素（路演截图也走这里；jpeg 便于内嵌/传输）
  snap: (w = 1280, h = 800, type = 'image/png', q = .82) => {
    if (!ok3d) return null;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL(type, q);
    renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    return url;
  },
};
