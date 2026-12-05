// M-10（2026-11-28 布局改版）：建筑区 14×11 → 22.5×16.2 后重算轨道参数——
//   半径区间 6–24 → 9–34（≈×1.42，与 site 变换后最远殿堂 √(12²+8.2²)≈14.5 匹配：近不过桥、远可观全岛）
//   默认 rr 14 → 20；lookAt 从旧密集框中心 (0,1.1,-1) 移到新场地中心 (0,1.2,-0.4)
let th = .32, ph = .62, rr = 20, drag = false, lx = 0, ly = 0, tt = 0;
/* ── M-11 移动端触控适配（2026-11-29）──
 * 轨道范式（同 three.js OrbitControls 的 touches.ONE=ROTATE / TWO=DOLLY，不做 pan）：
 *   单指 orbit、双指 pinch 改 rr、tap 拾取 + 屏幕空间吸附。
 * Pointer Events 统一鼠标与触摸：系数（.008/.006 每像素）与 clamp（ph .14–1.35、rr 9–34）
 * 与桌面端完全一致，桌面手感不变。只在 canvas 上拦截——HUD 按钮、面板、滚动区域照常能点能滚。
 * 不在文档级做裸 preventDefault：Chrome 56+ / iOS Safari 11.3+ 起文档级 touchmove 默认 passive，
 * 裸 preventDefault 会静默失效；拦截触摸手势的确定性闸门是 CSS `#c{touch-action:none}`（见 ui.css）。 */
const SNAP_PX = 44;   // tap 吸附阈值：Apple HIG 最小触控目标 44（WCAG 2.5.8 AA 下限为 24 CSS px，取严的 44）

/* ══════════════ M-12 相机 rig：orbit（默认轨道）/ shoulder（越肩跟随）/ boat（坐船观望）══════════════
 * 防晕三要素落实：①匀速——route 机按 LAYOUT.route.travel.secs 匀速推进；②阻尼转向——yaw/pos 均走
 * 指数阻尼（1-exp(-damp·dt)），系数在 LAYOUT.route.shoulder/boatCam，不在此另写一套；③到站先停稳再讲解
 * ——dwell 相位 anchor 不动，镜头自然收敛。载体段（boat）镜头不自转：yaw 只来自船的位移切线。
 * 进出 rig 用 blend（smoothstep）与轨道位连续混合，禁止跳切；本文件内 camera.position 的写入只发生在
 * rigUpdate 一处（smoke A18·③ 静态检查 tour 区零 camera.position）。
 */
const ORBIT_LOOK = new THREE.Vector3(0, 1.2, -0.4);
const rig = { mode: 'orbit', blend: 0, yaw: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), lastAnchor: new THREE.Vector3(), inited: false, camAngVel: 0, yawOff: 0, pitchOff: 0, backSet: null };
let lastMs = 0;
// tour 在下方以 const 定义；渲染循环 IIFE 会在模块求值期同步跑第一帧，那时 tour 还在 TDZ，
// 故用一个提前声明的可变句柄 tourApi（求值完成后回填），循环里只经它访问导览，避免 TDZ 抛错。
let tourApi = null;
// T-4（11-30 施工单）行进中「拖拽=视线偏移」的持有标记：拖拽期间保持偏移，松手按 lookOffset.returnSecs 阻尼归零。
let lookHold = false;
function rigEnter(mode) {
  const prev = rig.mode;
  rig.mode = mode;
  if (mode === 'orbit') { rig.inited = false; rig.yawOff = rig.pitchOff = 0; rig.backSet = null; return; }   // 交还相机：视线偏移与调距复位（T-4：退出导览/暂停回到轨道默认）
  if (prev !== 'orbit') return;                     // rig→rig 相位切换保持机位连续（T-2④ G5 根治：旧版每相位重置 inited，dock→ride 等边界 |Δy| 实测 0.62>0.25）
  if (mode === 'teleport') {
    // T-6（11-30 施工单）：接管后点名传送不再从轨道位缓慢混入——从当前相机位起滑（rig.pos 续位 + maxStep 钳速），
    // blend 预算取 route.teleport.blend（τ 下限 0.4 → 97% 位移 ≈0.87s ≤0.9s，A23·⑩ 现算）。
    rig.pos.copy(camera.position);
    rig.blend = Math.min(rig.blend, .05);
    rig.inited = true;
  } else rig.inited = false;                        // orbit→非传送：首帧落位由 blend 连续混入（原设计不变）
}
function rigUpdate(dt, orbitPos, orbitLook) {
  const RT = LAYOUT.route;
  // M-13 机位真源（清单 #5；施工单E·E-4 后移动方式=越肩/传送，「泛舟第一视角」退役）：boat=船（锚在船）、
  // teleport=传送到位（越肩参数 + route.teleport 的高阻尼，≤1.2s 到位）；bridge=T-2 过桥机位；其余一律越肩。
  const low = rig.mode === 'boat';
  const P = low ? RT.boatCam
    : rig.mode === 'bridge' ? (RT.bridgeCam || RT.shoulder)
    : rig.mode === 'teleport' ? Object.assign({}, RT.shoulder, RT.teleport) : RT.shoulder;
  const target = rig.mode === 'orbit' ? 0 : 1;
  rig.blend += (target - rig.blend) * Math.min(1, dt / Math.max(.4, P.blend));
  if (rig.mode === 'orbit' && rig.blend < .002) {
    camera.position.copy(orbitPos); camera.lookAt(orbitLook); return;
  }
  // T-4 视线偏移（限幅/回中速度全读 LAYOUT.route.lookOffset，禁写死）：拖拽由 pointermove 写入 rig.yawOff/pitchOff，
  // 未持有（松手）时按 returnSecs 阻尼归零；不触碰 rt.hold / rt.idx / pause（行进不被打断，A23·⑧ / selftest T20）。
  const LO = RT.lookOffset || { yawMax: 1.15, pitchMin: -.35, pitchMax: .5, returnSecs: .8, zoomMin: 2.4, zoomMax: 6 };
  if (!lookHold && (rig.yawOff || rig.pitchOff)) {
    const kd = 1 - Math.exp(-dt * 3 / Math.max(.2, LO.returnSecs));
    rig.yawOff -= rig.yawOff * kd; rig.pitchOff -= rig.pitchOff * kd;
    if (Math.abs(rig.yawOff) < 1e-4) rig.yawOff = 0;
    if (Math.abs(rig.pitchOff) < 1e-4) rig.pitchOff = 0;
  }
  const anchor = rig.mode === 'boat' ? boat.position : avatarPos;
  const dx = anchor.x - rig.lastAnchor.x, dz = anchor.z - rig.lastAnchor.z;
  if (Math.hypot(dx, dz) > 1e-4) {                    // 行进方位：由 anchor 位移导出，延迟阻尼转向（防晕核心）
    let d = Math.atan2(dx, dz) - rig.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    rig.yaw += d * (1 - Math.exp(-P.yawDamp * dt));
  }
  rig.lastAnchor.copy(anchor);
  const yawEff = rig.yaw + (rig.yawOff || 0);
  const dir = new THREE.Vector3(Math.sin(yawEff), 0, Math.cos(yawEff));
  const perp = new THREE.Vector3(dir.z, 0, -dir.x);
  const backEff = Math.max(LO.zoomMin, Math.min(LO.zoomMax, (rig.backSet != null ? rig.backSet : P.back))); // 捏合/滚轮只调 rig 距离（T-4），不动全局 orbit radius
  const wantPos = anchor.clone().addScaledVector(dir, -backEff).addScaledVector(perp, P.side)
    .setY(anchor.y + P.up - (rig.pitchOff || 0) * backEff * .6);
  const wantLook = anchor.clone().addScaledVector(dir, rig.mode === 'boat' ? 2.6 : 1.6)
    .setY(anchor.y + (P.lookUp || P.up * .7) + (rig.pitchOff || 0) * 2.2);
  if (!rig.inited) { rig.pos.copy(wantPos); rig.look.copy(wantLook); rig.inited = true; }
  const k = 1 - Math.exp(-(P.posDamp || 4.5) * dt);
  const before = rig.pos.clone();
  rig.pos.lerp(wantPos, k); rig.look.lerp(wantLook, k);
  if (rig.mode === 'teleport' && P.maxStep) {         // T-6 钳速：传送到位不跳切（A23·⑩ maxStep ≤0.6，同 A18 XZ 步长口径）
    const mv = rig.pos.distanceTo(before);
    if (mv > P.maxStep) rig.pos.copy(before).add(rig.pos.clone().sub(before).setLength(P.maxStep));
  }
  const s = rig.blend * rig.blend * (3 - 2 * rig.blend);
  const b = rig.mode === 'orbit' ? 1 - s : s;         // 退出 rig 时反向混合，同样连续
  camera.position.copy(orbitPos).lerp(rig.pos, b);
  camera.lookAt(orbitLook.clone().lerp(rig.look, b));
}
// T20/自动化同步钩子（与渲染循环同一 rigUpdate + 同一轨道位算式，同 _step 纪律，不为测试另写路径）
function rigTick(dt) {
  const viewRadius = rr * (innerWidth < 760 ? 2.2 : 1.75);
  const orbitPos = new THREE.Vector3(viewRadius * Math.sin(th) * Math.cos(ph), viewRadius * Math.sin(ph) + 1.2, viewRadius * Math.cos(th) * Math.cos(ph));
  rigUpdate(dt, orbitPos, ORBIT_LOOK);
}
// 无操作超时 → 瞌睡（动作映射之一）；任何输入唤醒回待机。导览运行中不触发（讲解优先）。
let lastActMs = 0, sleeping = false;
function markActivity() { lastActMs = performance.now(); if (sleeping) { sleeping = false; if (avatar && tourApi && !tourApi.state.mode) setAvatarAction('idle'); } }
function avatarIdleTick(dt) {
  void dt;
  if (sleeping || !avatar || !tourApi || tourApi.state.mode) return;
  if ((performance.now() - lastActMs) / 1000 > LAYOUT.route.avatar.restAfter) { sleeping = true; setAvatarAction(LAYOUT.route.avatar.restAct); }
}

if (ok3d) {
  const pointers = new Map();   // pointerId -> {x,y}：当前按在 canvas 上的活动点
  let pinchD0 = 0, pinchR0 = 0, pinchBack0 = 0, moved = 0, lastPT = 'mouse', snapCard = null;
  const clampRR = v => Math.max(9, Math.min(34, v));
  function hideSnapCard() { if (snapCard) { snapCard.remove(); snapCard = null; } }
  // M-13（清单 #5）传送模式的点名接管：导览中（route+teleport）点殿堂 → 相机 ≤1.2s 飞到该站继续导览；
  // 其余情形（未导览 / 越肩 / 非线路殿）维持原有「打开详情」行为，不改任何判据路径。（E-4：泛舟第一视角已退役）
  function clickBuilding(bid) { if (tour.jumpTo(bid)) return; openBuilding(bid); }
  // T-4（11-30 施工单）显式改向说明：撤销 11-29「触屏任意单指触控即暂停游览且不自动归还」的裁定在 route 模式的应用——
  // 线上试玩反馈「行进中一按就断」，route 运行中改为「拖拽=转镜头不打断」；preset 导览仍保留一按即接管（TOUR.takeover→pause）。
  const tourRunning = () => !!(tourApi && tourApi.state.mode === 'route' && tourApi.state.running);
  addEventListener('pointerdown', e => {
    if (e.target !== canvas) return;
    lastPT = e.pointerType || 'mouse';
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* 无 capture 的旧环境不影响拖拽 */ }
    hideSnapCard();
    if (pointers.size === 1) { drag = true; lx = e.clientX; ly = e.clientY; moved = 0; if (tourRunning()) lookHold = true; }
    else { drag = false; const ps = [...pointers.values()]; pinchD0 = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y); pinchR0 = rr; if (tourRunning()) { lookHold = true; pinchBack0 = rig.backSet != null ? rig.backSet : (LAYOUT.route[rig.mode === 'boat' ? 'boatCam' : rig.mode === 'bridge' ? 'bridgeCam' : 'shoulder'].back); } }
    if (lastPT !== 'mouse' && !tourRunning()) TOUR.takeover();   // route 行进中触屏不打断（见上方 11-30 改向注释）；preset 保持原裁定
  });
  addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size >= 2) {
      const ps = [...pointers.values()];
      const d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      if (pinchD0 > 0 && d > 0) {
        if (tourRunning()) {
          // T-4：route 中双指捏合 = 只调 rig 的 back 距离（clamp 进 LAYOUT lookOffset.zoomMin/zoomMax），不动全局 orbit radius
          const LO = LAYOUT.route.lookOffset || {};
          const zMin = LO.zoomMin ?? 2.4, zMax = LO.zoomMax ?? 6;
          rig.backSet = Math.max(zMin, Math.min(zMax, pinchBack0 * pinchD0 / d));
        } else rr = clampRR(pinchR0 * pinchD0 / d);   // 双指：按两指距离比映射 rr，不用浏览器页面缩放
      }
      moved = Infinity;                        // pinch 过程中的位移不算 tap
    } else if (drag) {
      moved += Math.abs(dx) + Math.abs(dy);
      if (tourRunning() && rig.mode !== 'orbit') {
        // T-4：行进中拖拽 = rig 之上叠加视线偏移（限幅读 LAYOUT.route.lookOffset）；不改 th/ph、不改 rt.hold/rt.idx、不 pause
        const LO = LAYOUT.route.lookOffset || { yawMax: 1.15, pitchMin: -.35, pitchMax: .5 };
        rig.yawOff = Math.max(-(LO.yawMax ?? 1.15), Math.min(LO.yawMax ?? 1.15, rig.yawOff - dx * .006));
        rig.pitchOff = Math.max(LO.pitchMin ?? -.35, Math.min(LO.pitchMax ?? .5, rig.pitchOff - dy * .005));
        lookHold = true;
      } else {                                 // 单指/鼠标 orbit：与旧 mousemove 同系数同 clamp
        th -= (e.clientX - lx) * .008;
        ph = Math.max(.14, Math.min(1.35, ph - (e.clientY - ly) * .006));
      }
      lx = e.clientX; ly = e.clientY;
    }
  });
  const dropPointer = e => {
    pointers.delete(e.pointerId);
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* 同上 */ }
    if (pointers.size < 2) pinchD0 = 0;
    if (pointers.size === 0) drag = false;
    if (pointers.size === 0) lookHold = false; // T-4：松手后 rigUpdate 按 returnSecs 阻尼归零
  };
  addEventListener('pointerup', dropPointer);
  addEventListener('pointercancel', dropPointer);
  addEventListener('wheel', e => {
    if (e.target !== canvas) return;
    if (tourRunning() && rig.mode !== 'orbit') {       // T-4：route 中滚轮只调 rig back（不动 orbit radius，也不响应页面位移）
      const LO = LAYOUT.route.lookOffset || {};
      const zMin = LO.zoomMin ?? 2.4, zMax = LO.zoomMax ?? 6;
      const cur = rig.backSet != null ? rig.backSet : (LAYOUT.route[rig.mode === 'boat' ? 'boatCam' : rig.mode === 'bridge' ? 'bridgeCam' : 'shoulder'].back);
      rig.backSet = Math.max(zMin, Math.min(zMax, cur + e.deltaY * .012));
    } else rr = clampRR(rr + e.deltaY * .012);
  }, { passive: true });
  // T-4：移动类输入（WASD/方向键/空格翻页）在 route 相位一律不响应——仓内现无键盘位移入口（11-30 逐入口实查：
  // camera.js 键盘只有 markActivity、ui/layer2 无位移键），这里确定性拦住页面滚动/翻页这一条真实入口，
  // 不靠「反正被 blend 吃掉」的假保险。站点列表点名/pause/继续/✕/点建筑开详情等控制类入口保持原样。
  addEventListener('keydown', e => {
    if (!tourRunning() || e.target?.closest?.('#sTabs button')) return;
    if ([' ', 'Spacebar', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D'].includes(e.key) && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) e.preventDefault();
  }, { passive: false });
  addEventListener('keyup', markActivity);
  addEventListener('keydown', markActivity);
  addEventListener('pointerdown', markActivity);
  addEventListener('click', e => {
    if (e.target !== canvas) return;
    const isTap = moved <= 12; moved = 0;
    if (!isTap) return;
    if (lastPT === 'mouse') {
      const m = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      const rc = new THREE.Raycaster(); rc.setFromCamera(m, camera);
      for (const g of groups) if (rc.intersectObjects(g.children, true).length) return clickBuilding(g.userData.building.id);
      return;
    }
    const m = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(m, camera);
    for (const g of groups) if (rc.intersectObjects(g.children, true).length) return clickBuilding(g.userData.building.id);
    snapPick(e.clientX, e.clientY);            // raycast 未命中 → 屏幕空间吸附（见 SNAP_PX）
  });
  // 屏幕空间吸附：把 8 座殿堂投影到视口，取距触点 < SNAP_PX 的最近者；命中先弹确认卡，确认后才进详情。
  // 密集布局下（longtext 距广场外接圆 4.1）宁可多点一次确认，也不误开别的殿堂。
  function snapPick(x, y) {
    let best = null;
    for (const g of groups) {
      const b = g.userData.building;
      const sp = new THREE.Vector3(b.pos[0], 1.4, b.pos[2]).project(camera);
      if (sp.z > 1) continue;                  // 相机背面的殿堂不参与吸附
      const d = Math.hypot((sp.x * .5 + .5) * innerWidth - x, (-sp.y * .5 + .5) * innerHeight - y);
      if (d < SNAP_PX && (!best || d < best.d)) best = { d, b };
    }
    if (!best) return;
    hideSnapCard();
    snapCard = document.createElement('div');
    snapCard.id = 'snapCard';
    snapCard.innerHTML = `<span class="sc-q">进入「${esc(best.b.label)}」？（吸附命中 ${best.d.toFixed(0)}px）</span>
      <button class="btn pri" data-a="yes" type="button">进入</button>
      <button class="btn" data-a="no" type="button">取消</button>`;
    snapCard.onclick = ev => {
      const a = ev.target.closest('[data-a]'); if (!a) return;
      const yes = a.dataset.a === 'yes'; const bid = best.b.id;
      hideSnapCard();
      if (yes) clickBuilding(bid);
    };
    document.body.appendChild(snapCard);
    setTimeout(hideSnapCard, 5000);
  }
  // 首帧延后到 rAF 执行：本循环体会引用后序模块（ui.js 的 landmark 名牌、下方 tour）的 let 绑定，
  // 若在模块求值期同步跑第一帧会踩 TDZ。延后一拍后，所有跨模块句柄都已初始化完毕。
  requestAnimationFrame(function loop() {
    requestAnimationFrame(loop);
    const nowMs = performance.now(), dt = Math.min(.05, (nowMs - lastMs) / 1000) || .016; lastMs = nowMs;
    tt += .01;
    groups.forEach((g, i) => g.position.y = Math.sin(tt + i * 1.1) * .05);
    if (boat.userData.light) boat.userData.light.position.set(boat.position.x, boat.position.y + .35, boat.position.z);
    if (boatT) {
      boatT.t = Math.min(1, boatT.t + (boatT.rate ? boatT.rate * dt : .018));
      const routeT = THREE.MathUtils.lerp(boatT.start, boatT.end, boatT.t);
      boat.userData.routeT = routeT;
      boat.position.copy(riverCourse.getPointAt(routeT)).setY(.18);
      const heading = riverCourse.getTangentAt(routeT);
      boat.rotation.y = -Math.atan2(heading.z, heading.x) + (boatT.end < boatT.start ? Math.PI : 0);
      if (boatT.t >= 1) {
        if (boatT.ride) {                      // M-12 线路船段：到岸交回 route 机（不点亮、不自动返航）
          const cb = boatT.onDone; boatT = null; if (cb) cb();
        } else if (boatT.back) { boatT = null; }
        else {
          const ud = boatT.target.userData;
          ud.body.material.emissiveIntensity = 1.5; ud.lamp.intensity = 12; ud.ring.material.opacity = .85;
          setTimeout(() => refreshWorld(), 620);
          boatT = { t: 0, start: boat.userData.routeT, end: .12, target: null, back: true };
        }
      }
    }
    // M-12 相机 rig：轨道/越肩/过桥/泛舟连续过渡（tour 机只写状态，镜头写入集中在 rigUpdate 一处）
    if (tourApi) tourApi.tick(dt);
    TOUR.yieldWatch();   // 施工单F·F-1：阅读层在场即让位（暂停/恢复全走 tour 状态机，与 _step 同一闸）
    if (avatar) { stepAvatar(dt); avatarIdleTick(dt); }
    rigTick(dt);   // 轨道位算式与 T20 同步钩子同一入口（原循环内联计算收口进 rigTick，杜绝两处漂移）
    // M-14 到站先停稳判据的实测源：相机朝向单帧角位移（rad/s）写入 rig.camAngVel，
    // route 讲解闸读它（LAYOUT.route.settle），inkkeep.rigInfo() 对外可观测——不为测试另写路径。
    { const q = camera.quaternion;
      if (!rig._q) rig._q = new THREE.Quaternion().copy(q);
      const ang = 2 * Math.acos(Math.min(1, Math.abs(rig._q.dot(q))));
      rig.camAngVel = dt > 0 ? ang / dt : 0;
      rig._q.copy(q); }
    if (typeof updateLandmarkPlate === 'function') updateLandmarkPlate();
    renderer.render(scene, camera);
  });
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
}

/* ══════════════ 导览（C-13）══════════════
 * 接手自内核与导览侧（该文件在本仓从未有过提交记录，2026-11-27 由构建与集成侧代做）。
 * 设计约束：
 *   · 只读学习状态，绝不写状态——写只能走 kernel 的 apply 系列与 emit，否则单写者原则就破了。
 *   · 讲解里的每个数字都从 getUnit() 与 isDue() 取，不许硬编码，也不许自己算一套口径。
 *   · 动画复用 sailTo() 的 boatT 状态机，不另造第二条运镜路径。
 *   · _step() 是给 selftest 与路演用的同步钩子：定时器走的是同一个函数，
 *     所以 T10 判据验的是真路径，不是为测试另写一遍。
 */
const tour = (() => {
  const DWELL = 2600;                       // 每站停留：sailTo 去程约 0.93s + 回程约 0.93s
  let mode = null, seq = [], i = 0, timer = null, cbs = [], stateFns = [];
  const ping = () => { for (const f of stateFns) { try { f(); } catch { /* 状态回调出错不拖死导览 */ } } };

  /* ── M-12 route 模式：示范旅游线路（空间就近单向闭合环线）──
   * 相位序列 = [dwell 站0, travel 段0, dwell 站1, …, travel 段7(回 longtext), 收尾 dwell]。
   * 行进全部走连续状态机：walk 沿折线匀速（standPoint/bridgeEnds 从 LAYOUT 与 DATA.buildings 推导，
   * 不写第二套坐标）；boat 段复用 boatT 状态机（rate 由 secs 反推）；船段角色不入画
   * （素材没有坐船/骑乘姿态，不许硬凑）。镜头切换只经 rigEnter，禁瞬移由 smoke A18·③ 静态把关：
   * 本 IIFE 内不得直接写镜头位——镜头写入由 rigUpdate 单点收口。
   */
  const RT = LAYOUT.route;
  let rt = null;                            // { ph, idx, t, hold }
  // 施工单D·C-5（12-01）：reduce 判定的单点真源——媒体查询为真，或 selftest/自动化经 globalThis.__inkkeepReduce 注入模拟态
  // （C-5 断言要求「模拟 prefers-reduced-motion 时线路不产生位移」，浏览器内 matchMedia 不可程序改写，注入位即其等价物）。
  const motionReduce = () => globalThis.__inkkeepReduce === true ||
    (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  let routeMove = 'shoulder';               // M-13（清单 #5·E-4 现算自 LAYOUT.ui.moves）：越肩 shoulder / 传送 teleport。只换行进相位种类，线路与 dwell 不动，_step/tick 同源驱动
  const repUnit = bid => { const items = UNITS.filter(u => u.buildingId === bid); return items.find(u => isDue(getUnit(u.id))) || items[0]; };
  const polyLen = pts => pts.reduce((s, p, k) => k ? s + Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]) : 0, 0);
  const polyAt = (pts, cum, d) => {
    for (let k = 1; k < pts.length; k++) {
      const seg = cum[k] - cum[k - 1];
      if (d <= cum[k] || k === pts.length - 1) {
        const t = seg ? Math.max(0, Math.min(1, (d - cum[k - 1]) / seg)) : 1;
        return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t, k - 1, t];
      }
    }
    return [pts[0][0], pts[0][1], 0, 0];
  };
  // T-2③：bridge 行进段中「桥面段」的段索引（pts 里与 bridgeEnds 两端精确重合的那一段），与 world.js 拱高真源配套
  const deckSegOf = (pts, bridgeIdx) => {
    const e = bridgeEnds(bridgeIdx);
    if (!pts || !e) return -1;
    const m = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
    for (let k = 1; k < pts.length; k++)
      if ((m(pts[k - 1], e[0]) && m(pts[k], e[1])) || (m(pts[k - 1], e[1]) && m(pts[k], e[0]))) return k - 1;
    return -1;
  };
  function buildPhases() {
    const ph = [];
    RT.stops.forEach((stop, k) => {
      ph.push({ kind: 'dwell', stop, secs: stop.dwell });
      const tr = RT.travel[k], A = standPoint(tr.from), B = standPoint(tr.to);
      if (routeMove === 'teleport') {
        // 传送：站间不再连续行进，直接落位到目标殿前，相机按 route.teleport 高阻尼 ≤1.2s 到位（清单 #5）
        ph.push({ kind: 'jump', tr, leg: k, pts: [A, B], secs: Math.min(RT.teleport.secs, tr.secs), act: RT.avatar.walkAct });
      } else if (tr.type === 'walk') {
        // T-1：via 取自 LAYOUT.walks 真源点（A → via → B），bridge 段另插桥两端。E-4：glide 分支已删（泛舟第一视角退役），行进一律 walk
        ph.push({ kind: 'walk', tr, leg: k, pts: [A, ...(tr.via || []), B], secs: tr.secs, act: RT.avatar.walkAct });
      } else if (tr.type === 'bridge') {
        const ends = bridgeEnds(tr.bridge);
        const ref = (tr.via || []).length ? tr.via[tr.via.length - 1] : A;
        const near = Math.hypot(ends[0][0] - ref[0], ends[0][1] - ref[1]) <= Math.hypot(ends[1][0] - ref[0], ends[1][1] - ref[1]) ? 0 : 1;
        ph.push({ kind: 'walk', tr, leg: k, pts: [A, ...(tr.via || []), ends[near], ends[1 - near], ...(tr.viaBack || []), B], secs: tr.secs, act: RT.avatar.bridgeAct });
      } else {                              // boat：步行到码头 + 船接驳 → 乘船（角色隐藏）→ 下船步行（步行子段同样沿 via 走，T-1；E-4 后岸腿一律 walk）
        const tNear = RT.boat.tNear, tFar = RT.boat.tFar;
        const dock = riverCourse.getPointAt(tNear), far = riverCourse.getPointAt(tFar);
        const shore = 'walk';
        ph.push({ kind: shore, tr, leg: k, pts: [A, ...(tr.via || []), [dock.x, dock.z]], secs: tr.secs * .3, sail: { end: tNear }, act: RT.avatar.walkAct });
        ph.push({ kind: 'ride', tr, leg: k, secs: tr.secs * .5, sail: { end: tFar } });
        ph.push({ kind: shore, tr, leg: k, pts: [[far.x, far.z], ...(tr.viaBack || []), B], secs: tr.secs * .2, act: RT.avatar.walkAct });
      }
    });
    ph.push({ kind: 'dwell', stop: { id: RT.returnTo, dwell: 8, point: 'lead', closing: true }, secs: 8 });
    return ph;
  }
  function enterPhase() {
    const ph = rt.ph[rt.idx]; rt.t = 0;
    // 施工单D·C-5（12-01 · WCAG 2.2 SC 2.2.2 + MDN prefers-reduced-motion / 方法论 E2）：
    // reduce 下行进位移时长置 0 —— 任何行进段改写为 jump 瞬段落位（secs 取 LAYOUT.ui.reducedMotion.travelScale 口径的地板值），
    // 切站由 rig teleport 阻尼接管（等效淡入淡出换位），不产生持续位移。rAF 与 _step 同一闸，不开第二条路径。
    if (ph.kind !== 'dwell' && ph.kind !== 'jump' && motionReduce() && ph.tr) {
      const scale = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.reducedMotion) ? Number(LAYOUT.ui.reducedMotion.travelScale) : 0;
      rt.ph[rt.idx] = { kind: 'jump', tr: ph.tr, pts: ph.pts || null,
        secs: Math.max(0.01, (ph.secs || RT.teleport.secs) * (Number.isFinite(scale) ? scale : 0)),
        act: RT.avatar.walkAct, to: ph.tr.to };
      return enterPhase();
    }
    if (ph.kind === 'dwell') {
      rigEnter(routeMove === 'teleport' ? 'teleport' : 'shoulder');
      setAvatarAction(ph.stop.act || RT.avatar.dwellAct);
      avatarVisible(true);
      const u = repUnit(ph.stop.id);
      i = dwellCountBefore(rt.idx);          // 当前站号（0 起；收尾站与首站同 id，覆盖 seq 末位）
      seq[i] = u;
      // M-14（11-30 试玩优先）：到站不再边走边讲——讲解与名牌交给 routeTick 的 settle 闸，
      // 待 LAYOUT.route.settle 条件（站内驻留 ≥secs 且相机实测角速度连续 frames 帧 ≤eps，即"停稳"）满足才放行。
      rt.narrated = false; rt.calmN = 0; rt.narr = { stop: ph.stop, u };
      if (typeof ensureHallModel === 'function') ensureHallModel(ph.stop.id);   // 到殿补拉模型（按需加载入口之一）
      ping();                                // T-5：进入 dwell 即让位（travelHint 收起，讲解由 settle 闸放行）
    } else if (ph.kind === 'jump') {
      // 传送落位：角色直接到目标殿前（点位仍从 standPoint 真源推导），相机到位由 rigUpdate 单点收口
      hideLandmarkPlateSafe();
      rigEnter('teleport');
      setAvatarAction(RT.avatar.dwellAct);
      avatarVisible(true);
      placeAvatar(...standPoint(ph.to ?? ph.tr.to));
      if (typeof ensureHallModel === 'function') ensureHallModel(ph.tr.to);
      // 施工单E·C-5（12-01，真实 prefers-reduced-motion 档 T20 红扫抓出）：jump 分支此前不 ping——
      // reduce 下所有行进段都改写成 jump，导览条/提示条状态残留（T-5 提示条契约破口）。与 walk/ride 分支同式补同步。
      ping();
    } else {
      hideLandmarkPlateSafe();
      if (ph.tr && typeof ensureHallModel === 'function') ensureHallModel(ph.tr.to);   // 行进段预取下一殿模型（8–20s 段长足够落地）
      if (ph.kind === 'walk') {
        // T-2：bridge 型行进段用 LAYOUT.route.bridgeCam 参数集（side 归 0 走桥面中线 + 提快阻尼），仍走 rigEnter 单一入口
        rigEnter(rigModeFor(ph));
        setAvatarAction(ph.act || RT.avatar.walkAct);
        avatarVisible(true);   // E-4：glide 相位已删除，walk 腿角色始终入画；ride 腿不入画纪律保留在下方 ride 分支
        ph.cum = [0]; ph.pts.forEach((p, k) => k && ph.cum.push(ph.cum[k - 1] + Math.hypot(p[0] - ph.pts[k - 1][0], p[1] - ph.pts[k - 1][1])));
        ph.deckK = ph.tr && ph.tr.type === 'bridge' ? deckSegOf(ph.pts, ph.tr.bridge) : -1;   // T-2③ 桥面段索引（落位随拱）
        if (ph.sail && boat) boatT = { t: 0, start: boat.userData.routeT, end: ph.sail.end, ride: true, rate: 1 / ph.secs, onDone: null };
      } else {                              // ride：船动镜头动，角色不入画（无坐船姿态素材，不硬凑）
        rigEnter('boat');
        avatarVisible(false);
        // 起点固定为 tNear：实时播放时上一 walk+sail 相位已把船送到 tNear（此处等价），
        // 同步快进（selftest/截图）下则保证船段自洽，不依赖渲染循环先前是否推进过 boatT。
        if (boat) boatT = { t: 0, start: RT.boat.tNear, end: ph.sail.end, ride: true, rate: 1 / ph.secs, onDone: null };
      }
      ping();                                // T-5：进入行进相位即同步 tourBar/travelHint（提示条「前往 · X · 约 Ns」）
    }
  }
  function hideLandmarkPlateSafe() { if (typeof hideLandmarkPlate === 'function') hideLandmarkPlate(); }
  function narrateRoute(stop, u) {
    const b = DATA.buildings.find(x => x.id === stop.id);
    const un = u ? getUnit(u.id) : null;
    const m = u ? METHODS[u_methodOf(u.id)] : null;
    const dueCount = b ? UNITS.filter(x => x.buildingId === b.id && isDue(getUnit(x.id))).length : 0;
    const c = { building: stop.id, unitId: u ? u.id : null, mastery: un ? (un.mastery ?? 0) : 0, dueCount, routeStop: stop.id, closing: !!stop.closing };
    toast(`示范线路 ${stop.closing ? '收尾' : (rtStationNo() + 1) + '/' + RT.stops.length} · ${b ? b.label : ''} · 掌握 ${c.mastery} · 到期 ${c.dueCount}${m ? ' · ' + m.name : ''}`);
    cbs.forEach(f => { try { f(c); } catch { /* 回调出错不拖死导览 */ } });
    ping();
  }
  const rtStationNo = () => (rt ? dwellCountBefore(rt.idx) : 0);
  const dwellCountBefore = idx => rt.ph.slice(0, idx).filter(p => p.kind === 'dwell').length;
  function flushStationNarration() {
    if (!rt || rt.narrated || !rt.narr) return;
    rt.narrated = true;
    narrateRoute(rt.narr.stop, rt.narr.u);
    if (typeof showLandmarkPlate === 'function') showLandmarkPlate(rt.narr.stop.id);
  }
  function routeTick(dt) {
    if (!rt) return null;
    // 施工单F·F-1 恢复闸：阅读层关闭后不立刻窜——按 route.settle（M-14 同参数真源）补一次停稳再 resume。
    // rAF 与 _step 同一入口（同 M-14 纪律）；无渲染数值环境（camAngVel 非数值）按时间闸放行，绝不永久卡死。
    if (rt.resumePending) {
      rt.settleT += dt;
      const calm = typeof rig.camAngVel !== 'number' || rig.camAngVel <= RT.settle.eps;
      if (calm) rt.calmN2++; else rt.calmN2 = 0;
      if (rt.settleT >= RT.settle.secs && rt.calmN2 >= RT.settle.frames) { rt.resumePending = false; resume(); }
      return null;
    }
    if (rt.hold) return null;
    const ph = rt.ph[rt.idx];
    rt.t += dt;
    // M-14 到站先停稳再开口（smoke A20·⑥）：rAF 与 _step 走同一个闸——驻留满 settle.secs 且
    // rigUpdate 实测相机角速度连续 settle.frames 帧 ≤ settle.eps 才放行讲解+名牌；
    // 无渲染循环环境（纯同步钩子/降级页）camAngVel 未产生数值时按时间闸放行，绝不永久禁声。
    if (ph.kind === 'dwell') {
      if (!rt.narrated) {
        const calm = typeof rig.camAngVel !== 'number' || rig.camAngVel <= RT.settle.eps;
        if (rt.t >= RT.settle.secs && calm) { if (++rt.calmN >= RT.settle.frames) flushStationNarration(); }
        else rt.calmN = 0;
      }
      if (rt.t >= ph.secs) {
        if (rt.idx >= rt.ph.length - 1) { toast('线路结束 · 可自由查看'); stop(); return null; }   // T-5 收尾提醒（复用 toast 通道，非常驻层）
        rt.idx++; enterPhase();
      }
      return null;
    }
    const p = Math.min(1, rt.t / ph.secs);
    if (ph.kind === 'walk') {
      const [x, z, seg, lt] = polyAt(ph.pts, ph.cum, p * ph.cum[ph.cum.length - 1]);
      placeAvatar(x, z);
      // T-2③：bridge 相位落在桥面段时，角色与 rig anchor 同调 bridgeHeightAt（world.js 拱高唯一真源），镜头跟拱抬升
      if (seg === ph.deckK) setAvatarDeckY(bridgeHeightAt(lt));
      else if (avatarPos.y !== 0) setAvatarDeckY(0);
    } else if (ph.kind === 'ride') {
      // 船段角色不入画（素材无坐船姿态），但位置仍要连续：直接按河道弧长插值（与 boatT 同曲线同起终点），
      // 这样 rAF 实时与 _step 同步两条路径都连续，不依赖渲染循环推进 boat.position。
      const routeT = THREE.MathUtils.lerp(RT.boat.tNear, RT.boat.tFar, p);
      const pt = riverCourse.getPointAt(routeT);
      placeAvatar(pt.x, pt.z);
    }
    if (p >= 1) {
      if (rt.idx >= rt.ph.length - 1) { stop(); return null; }
      rt.idx++; enterPhase();
    }
    return null;
  }

  const buildingOf = unit => {
    const g = ok3d ? groups.find(x => x.userData.building.items.some(it => it.id === unit.id)) : null;
    return g ? g.userData.building : DATA.buildings.find(b => b.id === unit.buildingId);
  };

  function buildSeq(m) {
    if (m === 'follow') {
      // 跟随推荐链：每站由 nextStop 决定，复用今日路线三级排序 + 薄弱判据
      // 契约签名是 nextStop(currentUnitId, state, signals, links, deps)，deps 是 { units, data } 选项对象
      const out = []; let cur = null;
      for (let k = 0; k < UNITS.length && out.length < 8; k++) {
        const nx = nextStop(cur, state, signals, DATA.links, { units: UNITS, data: DATA });
        if (!nx || !nx.unitId || out.some(u => u.id === nx.unitId)) break;
        const u = byId[nx.unitId]; if (!u) break;
        out.push(u); cur = nx.unitId;
      }
      return out;
    }
    // preset：每座殿堂取一条代表内容，顺序与世界里的一致
    return DATA.buildings.map(b => {
      const items = UNITS.filter(u => u.buildingId === b.id);
      return items.find(u => isDue(getUnit(u.id))) || items[0];
    }).filter(Boolean);
  }

  function context() {
    const u = seq[i]; if (!u) return null;
    const b = buildingOf(u);
    const un = getUnit(u.id);
    // dueCount 与页面 HUD 同口径：按 isDue(getUnit()) 数本殿堂到期条数。
    // 冻结表 §M3 写的 worldState() 在 src/world.js 里并不存在（实测 0 命中），
    // 这里不引用未实现的接口、也不另算一套，直接用与 ui.js 一致的判据。
    const dueCount = b ? UNITS.filter(x => x.buildingId === b.id && isDue(getUnit(x.id))).length : 0;
    return { building: b ? b.id : null, unitId: u.id, mastery: un.mastery ?? 0, dueCount };
  }

  function narrate(c) {
    if (!c) return;
    const b = DATA.buildings.find(x => x.id === c.building);
    const m = METHODS[u_methodOf(c.unitId)];
    toast(`导览 ${i}/${seq.length} · ${b ? b.label : ''} · 掌握 ${c.mastery} · 到期 ${c.dueCount}${m ? ' · ' + m.name : ''}`);
    cbs.forEach(f => { try { f(c); } catch { /* 回调出错不拖死导览 */ } });
  }

  const u_methodOf = uid => (byId[uid] || {}).method;

  function _step(dt) {
    if (!mode) return null;
    if (mode === 'route') return routeTick(typeof dt === 'number' ? dt : .25); // 同步钩子与 rAF 走同一个 routeTick，只是 dt 固定
    if (i >= seq.length) { stop(); return null; }
    const u = seq[i];
    if (ok3d) sailTo(u.id);
    const c = context();
    i++;
    narrate(c);
    ping();                                  // M-11：逐站推进也要刷状态条，否则文案停在第 1 站
    return c;
  }

  function advanceTimer() {
    if (!document.getElementById('sheet')?.classList.contains('show')) _step();
  }

  function start(m, opts) {
    clearInterval(timer); timer = null;
    if (m === 'route') {                     // M-12 示范线路：连续行进状态机，由渲染循环 tick 驱动（_step 同函数，测试不另开路）
      mode = 'route';
      const mv = opts && opts.move;          // M-13（清单 #5·E-4）：opts.move ∈ shoulder|teleport（「泛舟第一视角」已退役，无兼容壳），缺省越肩
      routeMove = mv === 'teleport' ? mv : 'shoulder';
      rt = { ph: buildPhases(), idx: 0, t: 0, hold: false, yielding: false, resumePending: false, manualDuringYield: false, settleT: 0, calmN2: 0 };
      // T-4：每次起线复位视线偏移与调距（「退出导览恢复默认」的起点侧保证）
      rig.yawOff = rig.pitchOff = 0; rig.backSet = null; lookHold = false;
      seq = RT.stops.map(repUnit); i = 0;
      avatarVisible(true);
      const [sx, sz] = standPoint(RT.order[0]);   // 起点复位到首殿殿前（镜头经 rig blend 连续接入，角色不闪现于半途）
      placeAvatar(sx, sz);
      enterPhase();                          // 首站 greet + 讲解；镜头从当前轨道位 blend 进入越肩，不闪现
      ping();
      return;
    }
    mode = m === 'follow' ? 'follow' : 'preset';
    seq = buildSeq(mode); i = 0;
    _step();
    timer = setInterval(advanceTimer, DWELL);
    ping();
  }
  function stop() {
    clearInterval(timer); timer = null;
    const done = mode;
    if (mode === 'route') {
      rt = null;
      routeMove = 'shoulder';                // M-13：线路结束即复位默认移动方式（越肩）
      if (boatT && boatT.ride) boatT = null; // 只收线路自己的船段（rate/ride 标记），不碰 preset 的 sailTo 回程
      rigEnter('orbit');
      avatarVisible(true);
      if (typeof hideLandmarkPlate === 'function') hideLandmarkPlate();
    }
    mode = null; ping(); return done;
  }
  function pause() {
    clearInterval(timer); timer = null;
    if (mode === 'route' && rt) { rt.hold = true; rigEnter('orbit'); }   // 接管即交还相机：blend 连续回轨道，机位冻结
    ping();
  }
  /* ── 施工单F·F-1 阅读层让位（12-01 队长 17:19 截图：详情卡全屏在场、条带仍写「前往 · 目标殿」行进提示）──
   * 判据在 src/ui.js [F1:yield]（有哪些层），动作在这里（让位/恢复），驱动点只有一个：本文件的 pause/resume
   * 状态机——与 #tourPause 完全同一条路径（rt.hold 只在 pause/resume 内写，yieldPause 不碰），不建第二条暂停链。
   * 恢复闸复用 route.settle（M-14 到站停稳同一参数真源）：关闭阅读层后先补一次「角速度连续 frames 帧 ≤eps
   * 且驻留预算走满 secs」再 resume，相机不窜。暂停期间用户按过 继续/上一站/下一站（markYieldManual）= 手动赢，
   * 本段不再自动恢复；全部阅读层离场后标记自动复位，下一段开合照常让位。
   */
  function yieldPause() {
    const Y = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.tourYield) || {};
    if (!Y.enabled || mode !== 'route' || !rt || rt.hold || rt.manualDuringYield) return false;
    pause();                                   // 唯一 pause 入口（rigEnter('orbit') + ping，条带落「已暂停 · 第 N/8 站」）
    rt.yielding = true; rt.resumePending = false;
    return true;
  }
  function yieldRelease() {
    if (!rt || !rt.yielding) return false;
    rt.yielding = false;
    if (!rt.manualDuringYield) { rt.resumePending = true; rt.settleT = 0; rt.calmN2 = 0; }
    return true;
  }
  function markYieldManual() { if (rt) { rt.manualDuringYield = true; rt.resumePending = false; } }
  function yieldActive() { return !!(rt && (rt.yielding || rt.resumePending)); }
  function yieldIdleReset() { if (rt && !rt.yielding && !rt.resumePending) rt.manualDuringYield = false; }
  // T-2：相位 → rig 模式映射的单一真源（enterPhase 与 resume 共用，杜绝「恢复后 bridge 掉回 shoulder」）
  function rigModeFor(ph) {
    if (!ph) return 'shoulder';
    if (ph.kind === 'ride') return 'boat';
    if (ph.kind === 'jump' || (ph.kind === 'dwell' && routeMove === 'teleport')) return 'teleport';
    if (ph.kind === 'walk') {
      if (ph.tr && ph.tr.type === 'bridge') return 'bridge';            // T-2 bridgeCam
      return 'shoulder';
    }
    return routeMove === 'teleport' ? 'teleport' : 'shoulder';
  }
  function resume() {
    if (mode === 'route' && rt) {
      rt.hold = false;
      const ph = rt.ph[rt.idx];
      // M-13/T-2：接管恢复时按当前相位种类回原位（bridge 型行进段恢复为 bridgeCam，与 enterPhase 同一映射）
      rigEnter(rigModeFor(ph));
      if (ph.kind === 'ride' && boat && !boatT) boatT = { t: Math.min(1, rt.t / ph.secs), start: RT.boat.tNear, end: ph.sail.end, ride: true, rate: 1 / ph.secs, onDone: null };
      ping(); return;
    }
    if (mode && !timer) { timer = setInterval(advanceTimer, DWELL); ping(); }
  }
  // M-11 离散步进：上一站 / 下一站。自动播放即停（用户手动翻页），会话保留、可再 resume。
  // _step 用 seq[i] 后 i++，所以「回看上一站」整体要退两格。
  function jump(delta) {
    if (mode === 'route' && rt) {
      const step = delta < 0 ? -1 : 1;
      let idx = rt.idx + step;
      while (rt.ph[idx] && rt.ph[idx].kind !== 'dwell') idx += step;
      if (!rt.ph[idx]) {
        if (step > 0) stop();
        return null;
      }
      const destination = rt.ph[idx].stop;
      if (boatT && boatT.ride) boatT = null;
      hideLandmarkPlateSafe();
      placeAvatar(...standPoint(destination.id));
      rt.idx = idx;
      enterPhase();
      flushStationNarration();
      pause();
      return context();
    }
    if (!mode) return null;
    clearInterval(timer); timer = null;
    if (delta < 0) i = Math.max(0, i - 2);
    const c = _step();                       // 越界时 _step 走 stop() 返回 null
    ping();
    return c;
  }
  function interrupt() { return stop(); }                    // 语义即"立刻退出"，保留两个名字给 UI 与快捷键
  // M-13（清单 #5）传送模式点名直达：导览运行中点殿堂＝接管到该站继续导览，不是结束导览。
  // 相机到位仍由 rigUpdate 单点收口（teleport 机位高阻尼，LAYOUT.route.teleport.secs ≤ 1.2s），
  // 本函数只改状态机指针——与 _step/tick 同一套相位推进，不为传送另写第二条路径。
  // F-1（11-30）：opts.teleport=true 时，越肩线路中点站点列表同样按传送路径接管——把该站前一段
  // 替换为 jump 相位（复用 buildPhases 对 jump 的同款构造与 enterPhase 的 'jump' 分支，≤teleport.secs 到位），
  // 到站后仍按原移动方式往下走；不带 opts 时行为与 M-13 完全一致（殿堂点选只在传送模式下接管）。
  function jumpTo(bid, opts) {
    const viaTp = !!(opts && opts.teleport);
    if (mode !== 'route' || !rt || (routeMove !== 'teleport' && !viaTp)) return false;
    const idx = rt.ph.findIndex(p => p.kind === 'dwell' && p.stop.id === bid);
    if (idx < 0) return false;
    clearInterval(timer); timer = null;                      // route 模式本就由 tick 驱动，此处只清历史遗留计时
    rt.hold = false;                                         // 正在被触摸接管 → 点名传送视为恢复导览
    if (routeMove !== 'teleport' && viaTp && idx > 0) {
      // 点名接管（非传送线路）：该站前一段改 jump，落位点位仍从 standPoint 真源推导；jump 走完自然进本站 dwell
      const k = dwellCountBefore(idx);
      const tr = RT.travel[k - 1] || { from: RT.stops[k - 1] && RT.stops[k - 1].id, to: bid, secs: RT.teleport.secs };
      rt.ph[idx - 1] = { kind: 'jump', tr, pts: [standPoint(tr.from), standPoint(bid)],
        secs: Math.min(RT.teleport.secs, tr.secs || RT.teleport.secs), act: RT.avatar.walkAct, to: bid };
      rt.idx = idx - 1;
      enterPhase();                                          // jump 分支：rigEnter('teleport') + placeAvatar 到殿前
      ping();
      return true;
    }
    rt.idx = idx;
    enterPhase();                                            // 落位 + rigEnter('teleport')，相机阻尼到位
    if (routeMove !== 'teleport' && viaTp) placeAvatar(...standPoint(bid)); // 回点首站：无前置段可改，直接落位（相机仍由 rigUpdate 收口）
    ping();
    return true;
  }
  function onNextStop(cb) { if (typeof cb === 'function') cbs.push(cb); }

  return {
    start, stop, pause, resume, interrupt, jump, jumpTo, onStop: onNextStop, context,
    // 施工单F·F-1：让位状态机出口（只包 pause/resume，无第二写点；TOUR.yieldWatch 与 selftest T23 消费）
    yieldPause, yieldRelease, yieldActive, markYieldManual, yieldIdleReset,
    tick: dt => (mode === 'route' ? routeTick(dt) : null),   // 渲染循环驱动 route；其它模式返回 null
    // A23 同款联绑出口（纯只读观测，同 routePts≡buildPhases 输出）：冒烟 mirror 与真机相位几何一致性核对用
    routePts: () => (rt ? rt.ph.map(p => ({ kind: p.kind, secs: p.secs, leg: p.leg ?? null, pts: p.pts || null, deckK: p.deckK ?? -1 })) : null),
    onState: f => { if (typeof f === 'function') stateFns.push(f); },
    // 同步钩子：selftest T10/T16 与路演脚本走这里，判据与真实定时器/rAF 路径同源
    _step, get move() { return mode === 'route' ? routeMove : null; },
    get state() {
      const base = { mode, index: i, length: seq.length, running: !!timer };
      if (mode === 'route' && rt) {
        base.running = !rt.hold;
        base.station = dwellCountBefore(rt.idx);
        base.phase = rt.ph[rt.idx].kind;
        base.stations = RT.stops.length;
        base.progress = rt.t / rt.ph[rt.idx].secs;
        base.move = routeMove;
        base.narrated = !!rt.narrated;      // M-14：讲解是否已停稳放行（自动化断言用，纯可观测不改行为）
        base.yielding = !!rt.yielding;      // F-1：阅读层让位在场标记（T23 断言用，纯可观测）
        base.resumePending = !!rt.resumePending;
        base.manualDuringYield = !!rt.manualDuringYield;
        // T-5 提示条可观测出口：当前行进腿（纯只读，不改状态机）——目标殿 label 由 UI/测试查 DATA，禁在此硬编码
        const ph = rt.ph[rt.idx];
        base.leg = ph && ph.tr ? ph.leg : null;
        base.legTo = ph && ph.tr ? ph.tr.to : null;
        base.legSecs = ph && ph.tr ? (ph.kind === 'jump' ? ph.secs : ph.tr.secs) : null;
        base.closing = ph && ph.kind === 'dwell' ? !!ph.stop.closing : false;
      }
      return base;
    },
  };
})();
tourApi = tour;   // 回填渲染循环句柄（循环首帧同步跑时 tour 尚在 TDZ，见上方 tourApi 注释）

/* ══════════════ M-11 移动端导览壳（2026-11-29）══════════════
 * 参照 Matterport Story Mode：触屏设备首屏默认进入导览态（preset 8 站自动走 + 逐站讲解），
 * 让用户"按一下就走完全场"，而不是面对一个不会转的 3D 场景。
 * 接管纪律（本次最重要的产品动作）：
 *   · 任何单指触摸 canvas → tour.pause()（pause 不是 stop，随时能续）；
 *   · 接管后停在用户处，绝不自动回归——自动回归是失控感的主要来源；
 *   · 导览状态常驻可见：状态条 + 上一站 / 下一站 / 继续 / 退出四个离散按钮；
 *   · 桌面（鼠标）行为完全不变：不自动起导览，也不给鼠标用户强加导览壳。
 * 判据注：smoke A17 用 `pointer: coarse` / `tour.pause()` / tourPrev·tourNext·tourExit / SNAP_PX=44 做特征。
 */
const TOUR = (() => {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const params = typeof URLSearchParams === 'function' ? new URLSearchParams(location.search) : null;
  const wantTour = coarse || params?.get('tour') === '1';   // ?tour=1：自动化与桌面演示强制进导览壳
  let bar = null, statusEl = null, hintEl = null, resumeBtn = null, pauseBtn = null, takenOver = false;
  // 施工单E·C-5 收口（12-01，WCAG 2.2 SC 2.2.2 A 级）：暂停钮文案/热区阈值全部读 LAYOUT.ui.tourPause（smoke A25 判据源），
  // 本文件不得出现写死的「暂停/继续」字面量兜底之外的第二真源。
  const tpCfg = () => (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.tourPause) || {};
  const tpLabel = (key, fallback) => { const v = tpCfg()[key]; return typeof v === 'string' && v ? v : fallback; };
  function build() {
    if (bar) return;
    bar = document.createElement('nav');
    bar.id = 'tourBar'; bar.setAttribute('aria-label', '导览控制');
    bar.innerHTML = `<span id="travelHint" role="status" aria-live="polite" hidden></span><span id="tourStatus"></span>
      <button class="btn" id="tourPause" type="button">${tpLabel('labelPause', '暂停')}</button>
      <button class="btn" id="tourPrev" type="button">上一站</button>
      <button class="btn" id="tourNext" type="button">下一站</button>
      <button class="btn pri" id="tourResume" type="button" hidden>继续导览</button>
      <button class="btn" id="tourExit" type="button">退出</button>`;
    document.body.appendChild(bar);
    statusEl = bar.querySelector('#tourStatus');
    hintEl = bar.querySelector('#travelHint');
    resumeBtn = bar.querySelector('#tourResume');
    pauseBtn = bar.querySelector('#tourPause');
    bar.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      // 施工单F·F-1 手动优先：暂停期间按过 上一站/下一站/继续（本条四个离散入口任一）= 以手动为准，
      // 本段阅读层让位不再自动恢复（避免双重控制打架）；标记由 yieldWatch 在全层离场后复位。
      if (b.id === 'tourPrev') { tour.markYieldManual(); takenOver = true; tour.jump(-1); }
      else if (b.id === 'tourNext') { tour.markYieldManual(); takenOver = true; tour.jump(1); }
      else if (b.id === 'tourResume') { tour.markYieldManual(); takenOver = false; tour.resume(); }
      // 施工单D·C-5（WCAG 2.2 SC 2.2.2 A 级）：导览期间常驻可发现的暂停/继续（1 tap 可达，不折叠进任何菜单/弹层）。
      else if (b.id === 'tourPause') {
        if (tour.state.mode && !tour.state.running) { tour.markYieldManual(); takenOver = false; tour.resume(); }   // 让位暂停中按「继续」= 手动赢，不再被让位反复暂停
        else if (tour.state.mode && tour.state.running) tour.pause();
        sync();
      }
      else if (b.id === 'tourExit') { takenOver = false; tour.stop(); }
    });
    tour.onState(sync);
  }
  function sync() {
    // route 在桌面也能获得导览壳（T-5 提示条复用既有 tourBar，不新增抢位常驻层）：起线即建壳
    if (!bar) { if (tour.state.mode === 'route') build(); else return; }
    const st = tour.state;
    bar.querySelector('#tourPrev').disabled = st.mode === 'route' && st.phase === 'dwell' && st.station === 0;
    bar.classList.toggle('show', !!st.mode);
    // F-1：让位/恢复闸期间状态条抬到阅读层之上（ui.css #tourBar.tour-yield），「已暂停」对用户可见；其余层序不动。
    if (bar.classList.contains('show')) bar.classList.toggle('tour-yield', st.mode === 'route' && !st.running && (st.yielding === true || st.resumePending === true || st.manualDuringYield === true));
    if (!st.mode) { takenOver = false; hintEl.hidden = true; return; }   // 会话结束（走完 / 被停）：收条，接管标记归零
    // T-5 行进提醒（非阻断、无操作）：travel/jump 相位显示「前往 · <目标殿名> · 约 Ns · 无需操作，可拖动转镜头」；
    // 站名取 DATA.buildings.label（禁硬编码站名数组），秒数取本腿全程 tr.secs（Math.round）。dwell 停稳放行讲解后自动让位。
    const travel = st.mode === 'route' && st.phase && st.phase !== 'dwell' && st.running && !takenOver && st.legTo;
    // 施工单F·F-3c（12-01 队长令）：行进相位（walk/jump/ride）导览条降噪 = travel 布尔同一闸——
    // 半透明度真源 LAYOUT.ui.tourBar.travelOpacity（inline，CSS 不写死数值），边框由 travel-ghost class 隐去；
    // dwell（到站）/暂停/接管 → travel=false → inline opacity 清空回 1、边框实心（同一次 sync 自然恢复）。
    // 可点性红线：只降视觉（opacity/border），不碰 display/visibility/pointer-events——
    // 暂停/上一站/下一站/退出四钮在 0.5 透明度下 elementFromPoint 仍各自命中（selftest T21·F3c 实测）。
    const TB3c = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.tourBar) || {};
    const dimOp = Number(TB3c.travelOpacity);
    const dim = travel && Number.isFinite(dimOp) && dimOp > 0 && dimOp < 1;
    bar.classList.toggle('travel-ghost', !!dim);
    bar.style.opacity = dim ? String(dimOp) : '';
    if (travel) {
      const b = DATA.buildings.find(x => x.id === st.legTo);
      hintEl.textContent = `前往 · ${b ? b.label : ''} · 约 ${Math.round(st.legSecs || 0)}s · 无需操作，可拖动转镜头`;
      hintEl.hidden = false;
    } else hintEl.hidden = true;
    // 施工单D·D06（12-01 真机微信实锤）：站号显示 1 基真源 —— route 用 station+1/stations，
    // 与面板 #stopProgress（renderStopList 的 cur+1）同式；preset/follow 用 index+1/length。
    // 差一（0 基 st.index 直接进模板）是「第 0/8 站」缺陷的根因，smoke A24 与本条文案互锁（selftest T21 断言两数一致）。
    const stNo = st.mode === 'route' ? st.station + 1 : st.index + 1;
    const stTot = st.mode === 'route' ? st.stations : st.length;
    statusEl.textContent = takenOver
      ? `已接管 · 相机由你控制 · 第 ${stNo}/${stTot} 站`
      : (st.running ? `导览中 · 第 ${stNo}/${stTot} 站 · ${st.move === 'route' || st.mode === 'route' ? '拖动可转镜头' : '触摸接管'}` : `已暂停 · 第 ${stNo}/${stTot} 站`);
    resumeBtn.hidden = !takenOver;
    if (pauseBtn) { pauseBtn.textContent = st.running ? tpLabel('labelPause', '暂停') : tpLabel('labelResume', '继续'); pauseBtn.setAttribute('aria-pressed', String(!st.running)); }
  }
  function takeover() {                            // 触屏 pointerdown 调用：暂停并交还相机，不自动回归
    if (tour.state.mode && tour.state.running) { tour.pause(); takenOver = true; sync(); }
  }
  // 施工单F·F-1 让位监视（渲染循环每帧一调，selftest T23 同函数——不为测试另写路径）：
  // 判据源 = src/ui.js [F1:yield] 注册表（与 LAYOUT.ui.tourYield.layers 对账，smoke A26·①）。
  function yieldWatch() {
    const Y = (typeof LAYOUT !== 'undefined' && LAYOUT.ui && LAYOUT.ui.tourYield) || {};
    if (!Y.enabled) return;
    if (tour.state.mode !== 'route') return;       // 只管示范线路行进；preset/follow 与未导览不涉
    const practicing = document.getElementById('sheet')?.classList.contains('show');
    const present = practicing || typeof globalThis.__inkkeepReadingLayers === 'function' &&
      globalThis.__inkkeepReadingLayers().some(l => l.present);
    if (present) { if (tour.yieldPause()) sync(); return; }
    if (tour.yieldActive()) { if (tour.yieldRelease()) sync(); return; }
    tour.yieldIdleReset();                         // 全层离场且非让位态：复位「以手动为准」，下一段开合恢复让位
  }
  function enter() {                               // 移动端默认导览态：建壳 + 起 preset
    build();
    try { tour.start('preset'); } catch { /* 数据为空起成空导览：不展示条即可 */ }
    if (!tour.state.mode) bar.classList.remove('show');
  }
  tour.onState(sync);   // 11-30 T-5：桌面 route 起线也自动建壳（原 build 仅在 enter/移动端调用），提示条不另起浮层
  // 施工单D（12-01 探针实证）：旧 selftest 清理只做 bar.remove()，闭包引用残留 → 之后 sync 判 bar 真值
  // 不再重建，真实导览条带/提示条/暂停钮在 selftest 跑过后永久失联（本次 T20 红扫里 tourBarShown=false 即它）。
  // disposeBar 把节点与引用一起归零，后续 sync 到 route 态自动重建。
  function disposeBar() { if (bar) bar.remove(); bar = statusEl = hintEl = resumeBtn = pauseBtn = null; takenOver = false; }
  return { takeover, sync, enter, disposeBar, yieldWatch, get coarse() { return coarse; }, get wantTour() { return wantTour; } };
})();

// 移动端默认导览态。延后一拍执行：本模块与 ui.js 同处一个脚本体，导览第一站的讲解链路会用到
// ui.js 里的 const（$ / toast 依赖），脚本求值期间调用会踩 TDZ（真机实测：start 内 narrate 抛
// "Cannot access '$' before initialization"，被 enter 的 catch 吞掉 → 导览起不来）。DOMContentLoaded 必在整段求值完成后触发。
// 施工单E·C-5（12-01，首访真机取证补洞）：开场引导层 miaIntro 是全屏 modal，盖住导览条——引导层在场时
// 自动起 tour，等于「自动播放的移动内容没有可触达的暂停入口」（WCAG 2.2 SC 2.2.2 现场）。
// 修法不是抬层（抬层会撞 overlay 互斥与 A19/A22 入口预算红线），而是让位：引导层关闭后再起 preset。
// 引导层自身有 ✕/跳过（其动效同时受 ui.css prefers-reduced-motion 档关停），等待期间无自动移动内容在场。
if (ok3d && TOUR.wantTour) {
  const bootTour = () => {
    if (document.body.classList.contains('mia-intro-on')) {
      const mo = new MutationObserver(() => {
        if (!document.body.classList.contains('mia-intro-on')) { mo.disconnect(); TOUR.enter(); }
      });
      mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      return;
    }
    TOUR.enter();
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', bootTour);
  else setTimeout(bootTour, 0);   // 理论上到不了这里（模块求值早于 DCL），兜底给未来拆分留路
}


