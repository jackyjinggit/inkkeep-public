// Parser for the project's static GLB models.
function createBuildingModel(buffer, size) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const length = view.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
  const bin = 28 + length;
  const attribute = index => {
    const a = doc.accessors[index], b = doc.bufferViews[a.bufferView];
    const width = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type];
    const Type = {5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType];
    if (!Type || b.byteStride || a.sparse) throw new Error('Unsupported dome accessor');
    return new THREE.BufferAttribute(new Type(bytes.buffer.slice(bin + (b.byteOffset || 0) + (a.byteOffset || 0), bin + (b.byteOffset || 0) + (a.byteOffset || 0) + a.count * width * Type.BYTES_PER_ELEMENT)), width);
  };
  const texture = (index, color) => {
    const image = doc.images[doc.textures[index].source], b = doc.bufferViews[image.bufferView];
    const url = URL.createObjectURL(new Blob([bytes.subarray(bin + (b.byteOffset || 0), bin + (b.byteOffset || 0) + b.byteLength)], {type:image.mimeType}));
    const map = new THREE.TextureLoader().load(url, () => URL.revokeObjectURL(url), undefined, () => URL.revokeObjectURL(url));
    map.flipY = false;
    if (color) map.colorSpace = THREE.SRGBColorSpace;
    return map;
  };
  const primitive = doc.meshes[0].primitives[0], geo = new THREE.BufferGeometry();
  geo.setAttribute('position', attribute(primitive.attributes.POSITION));
  geo.setAttribute('normal', attribute(primitive.attributes.NORMAL));
  geo.setAttribute('uv', attribute(primitive.attributes.TEXCOORD_0));
  geo.setIndex(attribute(primitive.indices));
  const material = doc.materials[primitive.material];
  const pbr = material.pbrMetallicRoughness;
  const packed = texture(pbr.metallicRoughnessTexture.index, false);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    map: texture(pbr.baseColorTexture.index, true),
    normalMap: material.normalTexture ? texture(material.normalTexture.index, false) : null,
    roughnessMap: packed,
    metalnessMap: packed,
    metalness: 1,
    roughness: 1,
    side: material.doubleSided ? THREE.DoubleSide : THREE.FrontSide
  }));
  geo.computeBoundingBox();
  const bounds = geo.boundingBox;
  const span = bounds.getSize(new THREE.Vector3());
  const scale = size / Math.max(span.x, span.z, span.y * .75);
  mesh.scale.setScalar(scale);
  mesh.position.set(-(bounds.min.x + bounds.max.x) * scale / 2, .17 - bounds.min.y * scale, -(bounds.min.z + bounds.max.z) * scale / 2); mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
/* ══════════════ 3D 世界（沿用 prototype/roam.html 的 three.js + 手写轨道） ══════════════ */
/* ── 布局常量真源（M-9 / 冒烟 A16 判据源）──
 * 广场 / 河道 / 路 / 桥 / 树丛的几何常量收口在 LAYOUT 一处：下面的渲染代码与 scripts/smoke.mjs 的 A16
 * 读同一份。LAYOUT 必须是纯 JSON 字面量（无函数、无变量引用）——smoke 用正则抠出该字面量 JSON.parse 后直接断言，
 * 判据与渲染同源，杜绝「改了场景没改表」的假绿。改这里等于改判据，须同步跑 smoke 复核。
 */
const LAYOUT = {
  site: { scaleX: 1.32, scaleZ: 1.32, centerZ: -0.5 }, // 主岛岸线/外延小岛控制点围绕 (0,centerZ) 的整体缩放（§五：建筑区 14×11 → 22.5×16.2，线性 ≈×1.6 由基线岛形 ×1.32 承接）
  plaza: { x: 0, z: 4.1, rTop: 2.05, rBottom: 2.19 }, // 广场保留原位原径（§三·可执行「保留圆心(0,4.1) R≈2.1」；外接圆 rBottom=绝对禁建线）
  river: { y: 0.09, pts: [[-11, -2.8], [-7, -2.1], [-3, -0.2], [1, -0.85], [4, -3.2], [10.8, -4.2]] }, // 河道不动（§五）
  walks: [
    { tier: "main", w: 0.6, pts: [[-4.6, -9.2], [-3.9, -6.2], [-3.4, -3.6], [-2.85, -1.25], [-3.15, 0.85], [-2.2, 1.7], [-0.9, 2.2], [0, 2.05]] }, // 主轴：入口—桥（正交跨河）—广场南缘
    { tier: "main", w: 0.6, pts: [[0, 6.2], [0, 7.05]] }, // 主轴尽端：广场北缘—知行斋对景
    { tier: "secondary", w: 0.34, pts: [[-8.45, 2.68], [-7.6, 3.6], [-6.9, 4.6], [-5.6, 6.2], [-3.2, 6.2], [0, 6.2]] }, // 北环：feynman/question—广场
    { tier: "secondary", w: 0.34, pts: [[-2.85, -1.25], [-3.9, -2.9], [-4.6, -4.4], [-5.0, -6.0], [-5.7, -6.15], [-7.6, -6.9]] }, // 桥头—西团（spaced/chunking）
    { tier: "secondary", w: 0.34, pts: [[-2.85, -1.25], [-0.5, -2.3], [2.8, -3.6], [5.8, -4.8], [8.2, -5.4], [9.7, -6.9]] }, // 桥头—东团（pkm）
    { tier: "secondary", w: 0.34, pts: [[10.4, -2.3], [7, -2.05], [4, -1.55], [1, 0.9], [-2.3, 1.3], [-3.15, 0.85]] }, // 东滨步道—桥北端
    { tier: "branch", w: 0.2, pts: [[4.55, 1.95], [4.3, 0.3], [4.2, -0.9]] }, // recall 门前径
    { tier: "branch", w: 0.2, pts: [[10.4, -2.3], [10.8, -1.3], [11.0, -0.45]] }, // ai 门前径
    { tier: "branch", w: 0.2, pts: [[-7.6, -6.9], [-8.9, -6.8], [-9.7, -6.8]] }, // chunking 门前径
    { tier: "branch", w: 0.2, pts: [[-6.52, 6.62], [-6.1, 6.15]] }, // question 门前径
    { tier: "secondary", w: 0.34, pts: [[9.98, -3.04], [10.2, -2.6], [10.4, -2.3]] }, // 东桥北端—ai 门前径/东滨步道汇合口（M-8 第二桥）
    { tier: "secondary", w: 0.34, pts: [[9.76, -5.14], [9.7, -6.9]] }, // 东桥南端—东团（pkm）通路（M-8 第二桥）
    { tier: "secondary", w: 0.34, pts: [[-8.45, 2.68], [-6.59, 2.22], [-4.68, 1.33], [-3.15, 0.85]] }, // T-1（11-30 施工单）北岸连路：feynman 门前—西桥北端（此前无路，段3 野穿 2.58 的根治）
    { tier: "branch", w: 0.2, pts: [[-5.1, -5.0], [-4.6, -5.6], [-6.0, -5.3], [-7.6, -5.4], [-9.0, -5.9], [-9.9, -4.6]] }, // G6（12-01）spaced—chunking 北侧支径：南岸次路本身离 spaced 殿心仅 0.90（路穿塔基），此径全程 ≥1.6 并接两殿门前（chunking 门前实测 (-9.02,-5.87)）
    { tier: "branch", w: 0.2, pts: [[-9.7, -6.8], [-9.9, -4.6], [-9.2, -3.1]] }, // T-1 西码头支径：chunking 门前径—河道 tNear 上船点（船段步行子段必须沿路）
    { tier: "branch", w: 0.2, pts: [[8.2, -5.4], [7.65, -4.05]] }, // T-1 东码头支径：东岸次路—河道 tFar 下船点
    { tier: "branch", w: 0.2, pts: [[3.5, 2.45], [4.6, 3.2], [6.0, 3.2], [7.4, 2.2], [8.4, -0.1], [9.8, -0.5]] }, // G6（12-01 队长令「旁边加一条小路」）：recall 门前—ai 殿前的**绕殿外侧径**。原北岸连路首点 (4.55,1.95) 离 recall 殿心仅 1.05，路本身就穿殿；此径全程 ≥1.6（实测最近 1.71 @6.0,3.2），并把 ai→recall 从「殿心 0.08 穿过」改为从殿前西北侧正面进
    { tier: "branch", w: 0.2, pts: [[9.8, -0.5], [10.4, -2.3]] }, // T-1 ai 殿前短枝（北岸连路与东滨步道的接头）
    { tier: "secondary", w: 0.34, pts: [[3.5, 2.45], [3.6, 3.9], [2.4, 5.4], [0, 6.2]] }, // G6 同批：recall—广场北缘连路首点由 (4.55,1.95)（离 recall 殿心 1.05，出门先穿自家殿）改为门前 (3.5,2.45)，出发腿不再折回殿心
  ], // 三级路 4:2:1（主轴.60 / 次路.34 / 支径.20，§五）
  bridge: { mode: "fixed", ts: [], half: 1.06, deckW: 1.02, arch: { rise: 0.55 }, fixed: [[-3, -0.2, -0.14], [9.87, -4.09, 0.103]] }, // 桥落 (-3,-0.2) 控制点、yaw=-atan2(tangent)≈-0.14 → 正交跨河，两端接主轴与次路（§五）；第二桥落东段 (9.87,-4.09)@t0.96、yaw=曲线切线正交≈0.103，北端接 ai 门前径、南端接东团通路（M-8 东西双桥）；arch.rise=T-2 桥拱高真源（渲染桥面与相机落位同调 bridgeHeightAt，smoke A23·⑦ 同式断言）
  targets: { axis: [0, 4.1], sub: [6.8, -0.2] }, // faces 命名目标：axis=主轴线（广场心）、sub=东团次轴点；plaza/bridge 由 plaza 常量与 fixed 桥位推导
  trees: {
    band: 1.4, spread: 0.39, golden: 2.39996, squash: 0.72, per: 8, avoidBuilding: 1.6, avoidPlaza: 2.49, avoidBridgeHead: 1.3, avoidStand: 0.9, // avoidStand=T-3（11-30 施工单）：树冠对「每站落位机位 + 机位→注视线段」的净距下限，渲染与 smoke A16/A23·⑥ 同式真源
    clumps: [[-6.4, -3.4, 6], [-1.5, -4.2, 7], [0.6, -3.4, 8], [3.4, -4.7, 7], [4.9, -6.6, 7], [9.6, -5.5, 7],
      [-9.0, -0.2, 6], [-5.0, 0.4, 6], [2.0, 0.2, 6], [5.6, -0.9, 6], [7.6, -2.4, 6], [-9.3, -0.7, 6], [-9.9, -4.4, 7], [-6.4, 0.9, 6]], // 贴两岸草坡带外缘的 clump（§五：6-9 棵/团）；T-3 位移：[-7.8,1.9,6]→[-9.0,-0.2,6]（让开 feynman 机位射线；实测西北向落点大半撞 feynman 殿基/广场禁植圈，改西南——见 docs 实施偏差）、[-6.9,-3.2,8]→[-6.4,-3.4,6]（收缩并西移，不压 chunking 视线）
    belt: [[-12.2, 5.7], [-10.4, 7.5], [-8.0, 8.8], [-5.4, 9.7], [-2.4, 10.0], [0.6, 9.9], [3.8, 9.1], [6.6, 7.6], [8.9, 5.5], [10.6, 3.0], [11.9, -0.2], [12.2, -3.4], [10.7, -6.7], [8.2, -8.7], [4.8, -9.4], [1.2, -9.6], [-2.7, -9.5], [-5.7, -9.6], [-9.5, -7.4], [-11.6, -4.6], [-12.9, -1.1]], // 岛形外缘勾边林带；T-3：[-6.5,-9.1]→[-5.7,-9.6]（南移，出 spaced 落位射线）
    specimens: [[-1.8, 5.0], [1.9, 5.2], [-1.3, 1.5], [-2.2, -2.9]] // 广场—河轴线上的孤植树
  },
  ui: { // M-13 UI 折叠改版布局真源（smoke A19 判据源，2026-11-29 清单 #4）——渲染（template/ui.css）与判据共读这一份
    topbar: {
      viewportMin: 420, sidePad: 10, gap: 3, fontPx: 11, padX: 7, // ≤420px 窄屏档参数（与 ui.css ≤420 媒体查询一致；11-30 F-7：gap 从实际 8px 收口为 4px 入 LAYOUT，估算≠达成——单行达成证据见 main.js selftest T18·① 真矩形。施工单D·D05（12-01）：360px 实测钮组止于 352.5 > 可用右缘 350 → gap 4→3、padX 8→7，配合 C-8 去边框把 5 钮压回单行；本行与 ui.css F-7/D 段媒体查询必须同数）
      foldButtons: [ // 折叠态顶栏按钮（顺序即视觉顺序；徽章与 KPI 列在 #dataMenu 内，不占行）
        { id: "btnPlan", label: "今日路线" },
        { id: "btnAssistant", label: "学习助手" },
        { id: "btnDataMenu", label: "数据出处 ▾" }, // F-7：400px 实测渲染宽 93.6 → 缩两字保单行；菜单面板内仍写全「数据与出处」，入口不丢失
        { id: "photo", label: "拍照" },
        { id: "miaReplay", label: "重看演示" }
      ]
    },
    planCollapse: { // 施工单D·C-7（12-01 队长真机截图令）：窄屏/横屏点站点 = 一步「收起面板 + 从该站起线」。
      // 展开态只服务选站；收起后「今日路线」入口常驻可点（入口不减，A22⑤ 红线仍成立）。
      // stripDurMs = 收起动画时长（0 = 立即收起）；keepLastStop = 收起态是否在入口上保留最后所选站名。
      narrowPx: 700, stripDurMs: 160, keepLastStop: true
    },
    landscape: { // 施工单D·C-9（12-01）：横屏档「今日路线」= 一键起线、不弹面板；选站降级为顶栏小「选站」钮（#btnPlanStops）。
      // 判定 = orientation:landscape 且（粗指针 或 高度 ≤ maxHeightPx）——1440×900 桌面（fine 指针）不落入本档，保持旧交互。
      // maxLayers = 起线后常驻浮层数上限（顶栏/环境条/出处行/导览条 = 4；面板与弹层不得在场）。
      maxHeightPx: 560, maxLayers: 4, stripHint: true // stripHint（施工单E·E-1，12-01）：横屏档引导卡恒收条带（false=回退旧整卡态，供变异自证用）
    },
    hudChromeless: { // 施工单D·C-8（12-01）：顶栏钮与环境条去描边去实心底（降噪），选中态改字重+下划线（不依赖色觉）。
      // 硬前提（Apple HIG「spacing between controls as important as size」+ WCAG 2.5.8 的 24px 圆互不交叠例外）：
      // 去边框后相邻钮中心距 ≥ minCenterGapPx（主操作区 ≥ primaryCenterGapPx）；命中区不得随视觉变小（min 见 ui.css coarse 档）。
      enabled: true, minCenterGapPx: 24, primaryCenterGapPx: 44, hitMinPx: 24, primaryHitMinPx: 44
    },
    plate: { // 施工单D2-1（12-01 队长桌面截图实证：名牌投影定位跑右上角盖「重看演示」）：水平居中（left:50% + translate(-50%,0)）。
      // 施工单F·F-3a（12-01 队长 10:45 再令，本条此前未落地）：垂直锚点从「innerHeight×0.62 悬浮中部」改为
      // **顶栏底边 + gap** 贴顶锚定（原话「贴到页面上方三分之一处」）。gap = 名牌顶边与顶栏底边的间距（px，
      // 渲染与 selftest T21·F3a 同读这份）；maxBottomRatio = 名牌底边允许的最深位置占视口高度比（1/3 三分构图，
      // selftest F3a 断言 底边 ≤ innerHeight×本值 +0.5）。centerTol = D2-1 水平中心容差（px），判据不放松。
      gap: 8, centerTol: 24, maxBottomRatio: 0.333
    },
    tourBar: { // 施工单F·F-3c（12-01 队长令：行进相位导览条降噪，到站/暂停恢复实心）：
      // travelOpacity = walk/jump/ride 行进态 #tourBar 的不透明度（施工单F 原文「降至 ~0.5」）；
      // 边框同行隐去（ui.css #tourBar.travel-ghost），只降视觉不碰 pointer-events——
      // 四钮可点性由 selftest T21·F3c elementFromPoint 逐个实测保护（A22 藏入口红线）。
      travelOpacity: 0.5
    },
    snapshot: { // 施工单F·F-3b（12-01 队长令：底部「离线内容快照…」条去背景去边框）：
      // chromeless=true → ui.js 挂 body.snapshot-chromeless，ui.css 去底去框改纯文字（可读性靠字重+text-shadow）。
      // 硬前提（Apple HIG spacing-as-important + WCAG 2.2 SC 2.5.8 24px 例外，方法论 §D1/D2）：相邻可点件
      // 中心距 ≥24px、命中区不缩水（透明 padding 保命中）；信任文本本体永不删除（11-29 裁定）。
      chromeless: true
    },
    reducedMotion: { // 施工单D·C-5（WCAG 2.2 SC 2.2.2 A 级 + MDN prefers-reduced-motion）：
      // reduce 下行进相位时长 ×travelScale（0 = 位移时长置 0，切站即落位，走 route.teleport.blend 覆盖式过渡，PR #44 同机制）；
      // maxContinuousUnits = selftest T22「reduce零位移实测」允许的同相位持续位移总量（真值应为 0，留浮点容差）；
      // maxContinuousTicks = 连续同相位行进 tick 上限（>0 即存在持续行进段）。暂停入口常驻导览条（#tourPause，不在任何折叠层内）。
      travelScale: 0, maxContinuousUnits: 0.05, maxContinuousTicks: 0
    },
    tourPause: { // 施工单E·C-5 收口（12-01 方法论 E3 / WCAG 2.2 SC 2.2.2 A 级）：常驻暂停钮的可调项全部进 LAYOUT（smoke A25 判据源）。
      // labelPause/labelResume = 钮文案真源（camera.js TOUR 只读这里，不得写死）；minHitPx = 粗指针档暂停钮命中区下限（WCAG 2.5.5 口径，与 ui.css coarse 档同数）；
      // minHitPxFine = 精细指针档下限（WCAG 2.5.8 底线 24px）。time-to-pause = 1 tap：导览条常驻期间点一下即停（selftest T22·④ 实测 running 翻转）。
      labelPause: '暂停', labelResume: '继续', minHitPx: 44, minHitPxFine: 24
    },
    tourYield: { // 施工单F·F-1（12-01 队长 17:19 真机截图实证：详情卡「知行合一」全屏打开，导览仍在行进）：
      // 任何阅读层在场即让位暂停——复用 #tourPause 的同一 pause 语义（只调 tour.pause/resume，不写第二条暂停路径），
      // 关闭后恢复前必须重新通过 route.settle 停稳闸（复用 M-14 同参数，不另设第二套阈值）。
      // layers = 阅读层分母真源（src/ui.js [F1:yield] 注册表与 selftest T23 逐层开合的清单必须与此一致，smoke A26 对账单）。
      // enabled=false = 整体停用让位（仅供变异自证与回退，默认必须为 true）。
      enabled: true,
      layers: ["详情卡(lmd-*)", "名牌点击展开", "学习助手面板", "拍照预览"]
    },
    panelAnchor: { // 施工单F·F-4（12-01 队长 17:19 截图实证：今日路线钮 x≈10–70，面板左缘 x≈87，左侧空出一条死列；
      // 探针五档实测 Δleft 62–134px，而既有闸没有一条比较过 left——T19 只判相交/可点，A24⑤c 只看环境弹层 CSS，属假绿）：
      // 弹层（今日路线面板 / 数据出处菜单 / 环境弹层）贴触发件的同一条锚定函数（src/ui.js [F4:anchor]，不写第二份）。
      // 优先左对齐（menu.left = trigger.left）；越界改贴 trigger 右缘；仍放不下才按视口夹取。
      // maxLeftPx = C-1 规格 |Δ边| 上限；maxTopPx = menu.top − button.bottom 上限（Material 贴锚带）；viewportPadPx = 夹取留白。
      // enabled=false = 锚定整体停用（变异自证开关，默认必须 true）。
      enabled: true, maxLeftPx: 16, maxTopPx: 8, viewportPadPx: 8
    },
    startLine: { // 施工单F·F-5（12-01 队长：「起线」与点第 1 站语义重复、白占一行）：独立起线钮退役，站点 1 = 起线入口。
      // idleSuffix = 未起线时站点 1 标签后缀（自解释，配合 #stopProgress 的行进态提示）；起线动作复用 stopList
      // 既有点击路径（tour.start('route')+jumpTo，C-7/F-1 同一步），不新增代码路径。
      // 入口真空红线 = selftest T25 断言：未起线态下存在可点起线路径（elementFromPoint 命中）+ 可达站点 n/8 打印。
      idleSuffix: " · 点击起线"
    },
    onboarding: { // 施工单H·H-1（12-02 队长图1 令 + 群反馈 A5）：首次引导步骤条可点击回跳 + 节奏默认不自动推进。
      // 原话「最上面的标签页点击那几个小横杠可以跳转……哪怕读的时间比较长我们可以退回去」。
      // 两次独立试玩反馈同因：第 2 步镜头动画未完（旧代码写死 setTimeout(showRead,1900)）就自动跳第 3 步，
      // 读的速度比推进慢——这是产品节奏错（pacing bug），不是文案字数或字号问题。
      // 裁定：autoAdvance 默认 false（每步显式「继续」主操作）；可选自动倒计时时长 dwellMs 进本真源
      // （ui.js 只读这里，写死即未完成）。stepCount = 步骤点分母（渲染与 selftest T26 同账）；
      // hitTouchPx/hitDeskPx = 步骤点命中区下限（WCAG 2.5.5 44 / 2.5.8 24，与 ui.css coarse/fine 双档同数；
      // 透明 padding 撑命中，视觉小横杠不放大——C-8 同条硬前提）。
      autoAdvance: false, dwellMs: 1900, stepCount: 5, hitTouchPx: 44, hitDeskPx: 24
    },
    moves: { // T-7（11-30 队长令）单一真源。施工单E·E-4（12-01 队长令 D3-1）：「泛舟第一视角」退役删除（不留兼容壳），
      // 移动方式=越肩/传送；线路 type:'boat' 过河段保留，越肩下照走 walk→ride→walk（ride 用下方 boatCam）。
      // 按钮按 data-move id 匹配，标签/tooltip 取这份真源（smoke A23·⑨ + selftest T17 现算 Object.keys，禁写死名单）。
      shoulder: { label: "越肩", hint: "第三人称越肩跟随，角色入画" },
      teleport: { label: "传送", hint: "站点间直接落位，高阻尼 ≤1.2s 到位" }
    },
    overlay: { // F-8（11-30 负责人线上截图实证：400px 下引导卡 ✕/「去练第一条」被今日路线面板压住=看得见点不到）窄屏浮层互斥真源（smoke A22 / selftest T19 判据源）
      // ≤narrowPx 且引导卡与面板同时在场 → 引导卡收为一行条带（✕+主按钮恒可见可点，正文收起但入口不减），
      // 面板顶到条带下方、高度限到底部控件条上方；间距与底部预留由 src/ui.js syncOverlayExclusion 按真实矩形写 inline。
      narrowPx: 700, stripGap: 8, planGap: 8, bottomReserve: 12
    }
  },
  assets: { // M-14 可玩性优先（11-30）：33MB GLB 全家桶不得首屏并发全拉（慢网白屏=试玩失败）
    // eager = 首屏必需白名单：线路首站 longtext（模型名 knowledge-dome）+ 第二站 question，共 2 件（≈8.4MB，8 件的 1/4）；
    // 其余进 modelQueue，按「开殿 / 到站 / 空闲」补拉（deferMs 兜底渐进，正常网络几秒内补齐，慢网不抢首屏带宽）。
    eager: ["knowledge-dome", "question"],
    deferMs: 1500
  },
  route: { // M-12 示范旅游线路（smoke A18/A23 判据源 · 空间就近单向闭合环线）
    note: "直线总长 71.30 单位（站心段之和，smoke A18·② 口径）、含 via 改道后实际门前折线 67.17 单位、过河恰好 2 次（西桥 feynman→spaced、东桥 pkm→ai）；八段 travel 的 via 全部取自 walks 真源点且**起讫两殿正面进**（smoke A23·①②⑪ 沿路/不穿旁殿/正面进殿现算复核），内容逻辑交给讲解词", // G6（12-01）：两个总长口径并列写明，避免"改道变短"被误读成闸坏；旧结论 66.75（西桥 feynman→chunking）已作废
    order: ["longtext", "question", "feynman", "spaced", "chunking", "pkm", "ai", "recall"], // 队长 11-30 建议序（过西桥即达 spaced，再沿小路到 chunking）
    returnTo: "longtext", // 收尾回起点，环线闭合
    stops: [ // 每站停留秒数 + 讲解要点 id（point 对齐 METHODS 注册表；lead=开场）。T-1：stops 与 order 同步换序（A23·③ 对齐断言，禁只改 order）
      { id: "longtext", dwell: 12, point: "lead", act: "greet" }, // 首次见面打招呼
      { id: "question", dwell: 10, point: "contrast" },
      { id: "feynman", dwell: 10, point: "feynman" },
      { id: "spaced", dwell: 12, point: "recall" },
      { id: "chunking", dwell: 10, point: "chunk" },
      { id: "pkm", dwell: 10, point: "chunk" },
      { id: "ai", dwell: 12, point: "contrast", act: "computer" }, // 「数据与出处」台前敲电脑
      { id: "recall", dwell: 10, point: "recall" }
    ],
    travel: [ // 站间行进段：全部声明连续类型（walk=同岸步行 / bridge=过桥绕行 / boat=泛舟接驳），禁跳切；secs=匀速时长；via/viaBack=T-1 沿路点（全部取自 walks 真源点，A23·① 容差 ≤1.2 现算）
      { from: "longtext", to: "question", type: "walk", secs: 9, via: [[0, 6.2], [-3.2, 6.2]] }, // 北环次路真源点
      { from: "question", to: "feynman", type: "walk", secs: 8, via: [[-7.6, 3.6]] },
      { from: "feynman", to: "spaced", type: "bridge", bridge: 0, secs: 14, via: [[-6.59, 2.22], [-4.68, 1.33]], viaBack: [[-3.9, -2.9], [-4.6, -4.4], [-5.0, -6.0]] }, // 西桥 (-3,-0.2)：T-1 新增北岸连路接桥北端，下桥走桥头—西团小路进 spaced 门前
      { from: "spaced", to: "chunking", type: "walk", secs: 8, via: [[-4.6, -5.6], [-6.0, -5.3], [-7.6, -5.4]] }, // 队长说的「小路」：桥头—西团次路 + chunking 门前径
      { from: "chunking", to: "pkm", type: "boat", secs: 20, via: [[-9.0, -5.9], [-9.9, -4.6], [-9.2, -3.1]], viaBack: [[7.65, -4.05], [8.2, -5.4], [9.7, -6.9]] }, // 南岸最长段：沿西码头支径上船（tNear 0.08）→ 贴河泛舟（角色不入画，素材无坐船姿态不硬凑）→ 东码头下船沿东岸次路到 pkm
      { from: "pkm", to: "ai", type: "bridge", bridge: 1, secs: 10, via: [], viaBack: [[10.2, -2.6], [10.4, -2.3], [9.8, -0.5]] }, // 东桥 (9.87,-4.09)
      { from: "ai", to: "recall", type: "walk", secs: 11, via: [[8.4, -0.1], [7.4, 2.2], [6.0, 3.2], [4.6, 3.2]] }, // T-1 新增北岸连路（原 2.72 无路野穿）
      { from: "recall", to: "longtext", type: "walk", secs: 10, via: [[3.6, 3.9], [2.4, 5.4], [0, 6.2]] } // 收尾回 longtext：T-1 新增 recall—广场北缘连路（原 2.78 无路野穿）
    ],
    shoulder: { back: 3.6, side: 1.0, up: 1.7, lookUp: 1.2, yawDamp: 2.2, posDamp: 4.5, blend: 1.8 }, // 越肩机位：角色位+固定后偏移+延迟阻尼转向（防晕三要素的数据源，smoke A18·④）；11-30 试玩复核后 back 3.2→3.6（角色偏近，镜头后撤半米，判据只锁 back>0）
    bridgeCam: { back: 2.4, side: 0, up: 1.5, yawDamp: 8, posDamp: 8, blend: 1.2 }, // T-2（11-30 施工单）过桥机位：side 归 0（走桥面中线）+ 提快阻尼。施工单建议 back 2.6/yawDamp 4.5 实测回放离轴 1.88>1.3（引桥转角 yaw 滞后主导），按实测收紧为 back 2.4/yawDamp 8/posDamp 8 → 0.85（见 docs 实施偏差）
    lookOffset: { yawMax: 1.15, pitchMin: -0.35, pitchMax: 0.5, returnSecs: 0.8, zoomMin: 2.4, zoomMax: 6.0 }, // T-4：行进中拖拽=视线偏移限幅与回中速度（rigUpdate 单一参数入口消费，camera.js 不写死数值）
    boatCam: { back: 1.6, side: 0.7, up: 0.9, yawDamp: 1.4, blend: 1.6 }, // 船段低机位（up 必须低于 shoulder，镜头不自转）
    teleport: { secs: 1.1, yawDamp: 8, posDamp: 8, blend: 0.4, maxStep: 0.6 }, // M-13 传送到位预算（清单 #5：点名字 ≤1.2s 到位，smoke A19·③ 读此数）。T-6 诊断（11-30）：「慢慢动」根因＝相位切换后 blend 从 0 按 shoulder.blend τ=1.8s 重混，97% 位移实测 ≈3.7–4.1s（非 secs/posDamp 之过）；修法＝teleport 自带 blend 0.4（τ 下限 0.4 → 97% ≈0.87s ≤0.9）+ maxStep 0.6 钳速防跳切
    settle: { secs: 1.2, eps: 0.02, frames: 2 }, // M-14 到站先停稳再开口（smoke A20·⑥ 判据源）：站内驻留 ≥secs 且 rigUpdate 实测相机角速度连续 frames 帧 ≤eps(rad/s) 才放行讲解与名牌
    hallApproachMin: 1.6, // G6 正面进殿（施工单D3-2 · 12-01 队长真机实证）：到达殿前 standPoint 之前，折线离**终点殿殿心**不得近于此半径。取值与 `trees.avoidBuilding=1.6` 同口径（= 仓内既有的"殿基避让半径"，不另发明一个数）。**不得取 2.0**：standPoint 天然距殿心 2.2，阈 2.0 会把一切正常进殿路径误杀（实测 longtext→question 门前 1.98 即中招）。G2 只禁非起讫殿，终点殿是自家门——那是判据盲区（ai→recall 实测 0.08 从殿心穿过）
    avatar: { height: 1.2, walkAct: "swing", bridgeAct: "dribble", dwellAct: "idle", greetAct: "greet", restAct: "sleep", restAfter: 45 }, // 纸娃娃动作映射；restAfter=无操作超时切瞌睡（秒）；11-30 试玩复核 height 1.5→1.2（相对殿堂/树丛偏大）
    boat: { tNear: 0.08, tFar: 0.86 } // 船段航程：河道弧长参数区间（T-1 重排后上船点＝chunking 侧西码头 0.08——原 0.24 码头离最近步道 3.03，步行子段不达 G1≤1.2；下船点仍贴 pkm 南岸），复用 sailTo/boatT 状态机
  }
};
const canvas = document.getElementById('c');
let renderer, scene, camera, groups = [], boat, boatT = null, ok3d = true;
let avatar = null, avatarActionName = 'idle';
const avatarPos = new THREE.Vector3(); // 由 placeAvatar 写入；出生点见文件末尾 standPoint(route 首站) —— 坐标全部从 DATA.buildings 推导，不另写真源
let riverCourse;
let refreshRoads = () => {};
let rebuildChunkLinks = null, worldLinkCount = () => ({ dataEdges: 0, chunkEdges: 0 });
// M-14 按需加载的跨模块入口（同 setWorldLinks 模式：顶层 let，try 内赋值）：ui.openBuilding 与 camera.route 机消费。
let ensureHallModel = () => {};
let worldLinksOn = false; // M-13 连线开关默认态：12-05 队长真机令改为**默认关**（黄色关系边在竖屏抢视觉、且首屏看不出含义），「环境」里一键可开
let setWorldLinks = () => {}; // M-13 连线开关（表现层：只切 Group.visible，不碰材质/计数/判据，smoke A19·④）
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia('(max-width: 760px), (pointer: coarse)').matches ? 1.25 : 2));
  renderer.shadowMap.enabled = !matchMedia('(max-width: 760px), (pointer: coarse)').matches;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070b12);
  scene.fog = new THREE.Fog(0x070b12, 18, 46); // M-10：版图 ×1.32 后雾锥同步外推（旧 14/34）
  camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, .1, 140);

  scene.add(new THREE.AmbientLight(0xffffff, 0.5));
  scene.add(new THREE.HemisphereLight(0xe4f4ff, 0x9da883, 1.0));
  const dir = new THREE.DirectionalLight(0xffe2b8, 2.0); dir.position.set(10, 16, 8); dir.castShadow = true;
  // M-10：阴影正交相机覆盖放大后的岛（旧 ±14/12、far 38）
  Object.assign(dir.shadow.camera, {left:-20,right:20,top:16,bottom:-16,far:60});
  dir.shadow.mapSize.set(1024,1024); dir.shadow.normalBias = .045; scene.add(dir);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), new THREE.MeshStandardMaterial({ color: 0x63a4a1, roughness: .28, metalness: .15 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  // A miniature archipelago, with a shared promenade and forested edges.
  const stone = new THREE.MeshStandardMaterial({color:0xd6c6a5,roughness:.92});
  const grass = new THREE.MeshStandardMaterial({color:0x89986b,roughness:1});
  const earth = new THREE.MeshStandardMaterial({color:0x8c785c,roughness:1});
  const foliage = [0x405d45,0x567650,0x748961].map(color => new THREE.MeshStandardMaterial({color,roughness:1}));
  const trunkMat = new THREE.MeshStandardMaterial({color:0x76634b,roughness:1});
  // 岸线控制点 = 基线坐标围绕 (0, centerZ) 按 LAYOUT.site 缩放（基线为改版前 14×11 布局的岛形，§五：版图 ×1.6 后建筑区必须仍在岛上）
  const SITE = LAYOUT.site;
  const sc = p => [p[0] * SITE.scaleX, (p[1] - SITE.centerZ) * SITE.scaleZ + SITE.centerZ];
  const shore = new THREE.Shape();
  shore.moveTo(...sc([-10, 3]));
  shore.bezierCurveTo(...sc([-12, -1]), ...sc([-10.7, -7.8]), ...sc([-6, -8]));
  shore.bezierCurveTo(...sc([-1.8, -8.4]), ...sc([1.5, -6.5]), ...sc([4, -7.5]));
  shore.bezierCurveTo(...sc([10, -9.8]), ...sc([11.2, -5]), ...sc([10.3, -.2]));
  shore.bezierCurveTo(...sc([9.5, 4]), ...sc([6.8, 6.1]), ...sc([3.4, 6.8]));
  shore.bezierCurveTo(...sc([-1.7, 8.5]), ...sc([-3.9, 6.1]), ...sc([-6.1, 6.4]));
  shore.bezierCurveTo(...sc([-8.6, 6.4]), ...sc([-9.3, 5.2]), ...sc([-10, 3]));
  ground.scale.setScalar(8);
  ground.position.y = -.38;
  const land = new THREE.Mesh(new THREE.ExtrudeGeometry(shore, {
    depth: .26, bevelEnabled: true, bevelThickness: .08, bevelSize: .14, bevelSegments: 2, curveSegments: 20
  }), [grass, earth]);
  land.rotation.x = -Math.PI / 2;
  land.scale.y = -1;
  land.position.y = -.27;
  land.receiveShadow = true;
  scene.add(land);

  const river = new THREE.CatmullRomCurve3(
    LAYOUT.river.pts.map(([x, z]) => new THREE.Vector3(x, LAYOUT.river.y, z)));
  riverCourse = river;
  function ribbon(curve, width, material) {
    const points = curve.getPoints(64);
    const vertices = [], indices = [];
    points.forEach((point, i) => {
      const direction = points[Math.min(i + 1, 64)].clone().sub(points[Math.max(0, i - 1)]).normalize();
      for (const side of [-1, 1]) vertices.push(point.x + direction.z * width * side, point.y, point.z - direction.x * width * side);
      const j = i * 2;
      if (i > 0) indices.push(j - 2, j, j - 1, j - 1, j, j + 1);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  stone.side = THREE.DoubleSide;
  ribbon(river, .87, new THREE.MeshStandardMaterial({color:0xb7a789,roughness:.95,side:THREE.DoubleSide}));
  const shallows = river.clone();
  shallows.points.forEach(point => point.y += .007);
  ribbon(shallows,.78,new THREE.MeshStandardMaterial({color:0x76b8a3,roughness:.47,side:THREE.DoubleSide}));
  const stream = river.clone();
  stream.points.forEach(point => point.y += .012);
  ribbon(stream, .63, new THREE.MeshStandardMaterial({color:0x398f89, roughness:.24, side:THREE.DoubleSide}));
  const foam = new THREE.MeshBasicMaterial({color:0xd1e8d9,transparent:true,opacity:.42,depthWrite:false});
  for (let i = 1; i < 37; i++) {
    const t = i / 38;
    const point = river.getPointAt(t);
    const direction = river.getTangentAt(t);
    const offset = Math.sin(i * 2.39) * .49;
    const ripple = new THREE.Mesh(new THREE.PlaneGeometry(.12 + (i % 5) * .047,.014),foam);
    ripple.rotation.set(-Math.PI/2,0,Math.atan2(direction.z,direction.x));
    ripple.position.set(point.x+direction.z*offset,.105,point.z-direction.x*offset);
    scene.add(ripple);
  }
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(LAYOUT.plaza.rTop, LAYOUT.plaza.rBottom, .11, 48), stone);
  plaza.position.set(LAYOUT.plaza.x, .07, LAYOUT.plaza.z);
  plaza.receiveShadow = true;
  scene.add(plaza);
  for (const walk of LAYOUT.walks) {
    ribbon(new THREE.CatmullRomCurve3(walk.pts.map(([x, z]) => new THREE.Vector3(x, .073, z))), walk.w, stone);
  }
  const TREE = LAYOUT.trees;
  function placeTree(name, x, y, z, scale, rotation) {
    const tree = new THREE.Group();
    const tall = name === 'cypress';
    const trunk = new THREE.Mesh(trunkGeometry, trunkMat);
    trunk.scale.set(.74, tall ? .63 : .49, .74);
    trunk.position.y = trunk.scale.y / 2;
    tree.add(trunk);
    const clusters = tall ? 5 : 7;
    for (let i = 0; i < clusters; i++) {
      const angle = i * 2.4;
      const radius = tall ? .07 : .21;
      const leaf = new THREE.Mesh(crownGeometry, foliage[(i + (tall ? 0 : 1)) % foliage.length]);
      leaf.position.set(Math.cos(angle)*radius, tall ? .43+i*.16 : .46+(i%3)*.14, Math.sin(angle)*radius);
      leaf.scale.set(tall ? .42-i*.048 : .43, tall ? .61-i*.048 : .34, tall ? .41-i*.045 : .4);
      leaf.castShadow = true;
      tree.add(leaf);
    }
    tree.position.set(x,y,z);
    tree.scale.setScalar(scale);
    tree.rotation.y = rotation;
    scene.add(tree);
  }
  const trunkGeometry = new THREE.CylinderGeometry(.045,.08,1,6);
  const crownGeometry = new THREE.IcosahedronGeometry(.55,1);
  // 树位散布纯函数（与 scripts/smoke.mjs A16 的 treeSpots/segDist 逐字同式，两处必须一起改）
  const segDist = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    let t = L2 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
  };
  const riverClear = (x, z) => {
    const P = LAYOUT.river.pts;
    let d = Infinity;
    for (let i = 0; i < P.length - 1; i++) d = Math.min(d, segDist(x, z, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]));
    return d;
  };
  function treeSpots(cx, cz, index, per) {
    const out = [];
    for (let i = 0; i < per; i++) {
      const angle = i * TREE.golden + index;
      const radius = TREE.spread * Math.sqrt(i);
      out.push([cx + Math.cos(angle) * radius, cz + Math.sin(angle) * radius * TREE.squash, angle, i]);
    }
    return out;
  }
  // 植树禁区（与 scripts/smoke.mjs A16·⑤ 同式）：殿基避让 / 草坡入水带 / 广场禁植圈 / 桥头集散空地
  // T-3（11-30 施工单）追加站景净距：树冠（半径 = 0.55×渲染缩放）对「每站落位机位 + 机位→注视线段」的净距 ≥ avoidStand，
  // 传送与落位不被树冠压镜。smoke A16⑤/A23·⑥ 与本处同式，改动必须两处一起改。
  const bridgeHeadClear = LAYOUT.bridge.mode === "fixed"
    ? LAYOUT.bridge.fixed.map(b => {
        const hx = Math.sin(b[2]) * LAYOUT.bridge.half, hz = Math.cos(b[2]) * LAYOUT.bridge.half;
        return [[b[0] + hx, b[1] + hz], [b[0] - hx, b[1] - hz]];
      }).flat()
    : [];
  // 八站越肩落位机位与 cam→look 注视线段（与 _diag_route/smoke A23·⑥ 同式；standPoint 为脚本级函数声明，此处可用）
  const SH = LAYOUT.route.shoulder;
  const stopViews = LAYOUT.route.order.map(id => {
    const [sx, sz] = standPoint(id);
    const bb = DATA.buildings.find(x => x.id === id) || {};
    const d = [Math.sin(bb.rot || 0), Math.cos(bb.rot || 0)];
    return { cam: [sx - d[0] * SH.back + d[1] * SH.side, sz - d[1] * SH.back - d[0] * SH.side], look: [sx + d[0] * 1.6, sz + d[1] * 1.6] };
  });
  const standClear = (x, z, crown) =>
    stopViews.every(v => Math.min(Math.hypot(x - v.cam[0], z - v.cam[1]), segDist(x, z, v.cam[0], v.cam[1], v.look[0], v.look[1])) - crown >= LAYOUT.trees.avoidStand);
  const treeOk = (x, z, crown) =>
    DATA.buildings.every(b => Math.hypot(b.pos[0] - x, b.pos[2] - z) >= TREE.avoidBuilding) &&
    riverClear(x, z) >= TREE.band &&
    Math.hypot(x - LAYOUT.plaza.x, z - LAYOUT.plaza.z) >= TREE.avoidPlaza &&
    bridgeHeadClear.every(([hx, hz]) => Math.hypot(x - hx, z - hz) >= TREE.avoidBridgeHead) &&
    standClear(x, z, crown);
  for (const [index, clump] of TREE.clumps.entries()) {
    for (const [x, z, angle, i] of treeSpots(clump[0], clump[1], index, clump[2] || TREE.per)) {
      const height = .55 + ((i * 7 + index) % 13) * .058;
      if (!treeOk(x, z, height * 1.35 * .55)) continue;
      placeTree(i % 3 ? 'olive' : 'cypress', x, .07, z, height * 1.35, angle);
    }
  }
  for (const [index, spot] of [...TREE.belt, ...TREE.specimens].entries()) {
    const [x, z] = spot;
    const scale = .85 + (index % 3) * .12;
    if (!treeOk(x, z, scale * .55)) continue;
    placeTree(index % 2 ? 'cypress' : 'olive', x, .07, z, scale, index * 1.7);
  }
  // Smaller islands extend the shoreline beyond the main learning area.
  // 版图放大（LAYOUT.site）后小岛随岸线同一变换外移，保持「离岛」关系（基线锚点见 git 历史，不动河道）
  for (const [ix, iz, size, angle] of [[-12,-4,1.45,.4],[8,7.2,1.2,-.2],[12,1.4,1.05,.75]]) {
    const [x, z] = sc([ix, iz]);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), earth);
    rock.scale.set(1.3,.42,.78);
    rock.position.set(x,-.33,z);
    rock.rotation.y = angle;
    scene.add(rock);
    const meadow = new THREE.Mesh(new THREE.DodecahedronGeometry(size * .91, 0), grass);
    meadow.scale.set(1.3,.24,.78);
    meadow.position.set(x,-.12,z);
    meadow.rotation.y = angle;
    scene.add(meadow);
    for (let i = 0; i < 5; i++) {
      const offset = i * 2.4;
      const height = .3 + (i % 3) * .14;
      const treeX = x + Math.cos(offset) * size * .5;
      const treeZ = z + Math.sin(offset) * size * .35;
      placeTree(i % 2 ? 'cypress' : 'olive', treeX, .07, treeZ, height * 1.45, offset);
    }
  }
  // 桥：mode 'riverT' = 取河道弧长参数 t 处、姿态随切线（旧，§1.5 病根）；mode 'fixed' = LAYOUT.bridge.fixed 逐座给定 (x,z,yaw)，yaw 为桥轴（面板局部 z 向）的世界角，正交跨河并接路
  const masonry = new THREE.MeshStandardMaterial({color:0xd0ba96, roughness:.9});
  const kerb = new THREE.MeshStandardMaterial({color:0xe8d9bd, roughness:.85});
  const bridgeSpans = LAYOUT.bridge.mode === 'fixed'
    ? LAYOUT.bridge.fixed.map(b => ({ x: b[0], z: b[1], yaw: b[2] }))
    : LAYOUT.bridge.ts.map(t => {
        const center = river.getPointAt(t), tangent = river.getTangentAt(t);
        return { x: center.x, z: center.z, yaw: -Math.atan2(tangent.z, tangent.x) };
      });
  for (const span of bridgeSpans) {
    const bridge = new THREE.Group();
    for (let i = -8; i <= 8; i++) {
      const z = i * .125;
      const y = .13 + bridgeHeightAt((z + LAYOUT.bridge.half) / (2 * LAYOUT.bridge.half)); // T-2③ 桥拱真源（smoke A23·⑦ 同式断言：渲染与相机落位必须同调 bridgeHeightAt）
      const paving = new THREE.Mesh(new THREE.BoxGeometry(1.02,.085,.13), masonry);
      paving.position.set(0,y,z);
      paving.receiveShadow = true;
      bridge.add(paving);
      for (const side of [-1, 1]) {
        const parapet = new THREE.Mesh(new THREE.BoxGeometry(.12,.18,.132), kerb);
        parapet.position.set(side*.48,y+.09,z);
        parapet.castShadow = true;
        bridge.add(parapet);
      }
    }
    bridge.position.set(span.x,0,span.z);
    bridge.rotation.y = span.yaw;
    scene.add(bridge);
  }

  boat = new THREE.Mesh(new THREE.BoxGeometry(.6,.15,.29), new THREE.MeshStandardMaterial({
    color:0x476d62, emissive:0x477766, emissiveIntensity:.22, roughness:.55
  }));
  boat.userData.routeT = .12;
  boat.position.copy(river.getPointAt(.12)).setY(.18);
  scene.add(boat);
  const boatLight = new THREE.PointLight(0xffdb94,1.2,3,1.4);
  scene.add(boatLight);
  boat.userData.light = boatLight;

  // ── M-12 刘看山纸娃娃（billboard，不建模；图集由 tools/build_sprite.mjs 构建期拆 GIF 帧生成）──
  // 素材是知乎官方吉祥物，仅赛事 Demo 内部演示（来源登记 docs/ASSETS.md）。
  // 浏览器不能把 GIF 逐帧解码成纹理，所以运行时只吃同源 PNG 图集 + JSON 清单（与 GLB 同源的子资源，零第三方请求）。
  Promise.all([
    location.protocol === 'file:' ? Promise.reject(new Error('file: 协议不加载图集')) :
      fetch('./sprites/liukan.json', { mode: 'same-origin' }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
    new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = () => rej(new Error('图集加载失败')); img.src = './sprites/liukan.png'; }),
  ]).then(([mf, img]) => {
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    avatar = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    const h = LAYOUT.route.avatar.height;
    avatar.scale.set(h, h, 1);
    avatar.userData = { mf, tex, i: 0, t: 0 };
    avatar.position.set(avatarPos.x, h / 2 + .03, avatarPos.z);
    scene.add(avatar);
    setAvatarAction('idle');
  }).catch(e => console.warn('刘看山图集不可用，纸娃娃停用（不影响导览其余功能）', e && e.message));

  // ── M-14 模型按需加载 + 可见降级提示（11-30 试玩优先，smoke A20·④⑤ 判据对象）──
  // 病根：旧版 8 件 GLB（≈33MB）在 DATA.buildings.forEach 里页面加载即全量并发 fetch，慢网首屏久等/失败静默。
  // 现在：LAYOUT.assets.eager 白名单先拉（首屏 2 件）；其余进 modelQueue，由「开殿/到站/空闲」触发（ensureHallModel）。
  // 降级：任一 GLB 取不到 → 保留程序化形体（既有 fallback 路径不动）+ #assetStatus 可见播报「已回退」，不静默留白。
  // 零第三方请求纪律不变：全部同源相对路径（smoke A1/A2 照拦外链）。
  const modelQueue = [];
  let modelTotal = 0, modelDone = 0;
  const modelFailed = [];
  let assetEl = null;
  function updateAssetStatus() {
    if (!assetEl) {
      assetEl = document.createElement('div');
      assetEl.id = 'assetStatus';
      assetEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(assetEl);
    }
    let bottom = 10; // 让位算法：与在位的常驻底件（provenance 行 / 场景控制条 / 导览条）垂直堆叠，绝不遮挡它们的控件
    for (const sel of ['.provenance-hud', '.world-controls', '#tourBar.show']) {
      const el = document.querySelector(sel);
      if (!el || !el.getBoundingClientRect().height) continue;
      const r = el.getBoundingClientRect();
      if (r.width && Math.abs(r.left + r.width / 2 - innerWidth / 2) < (r.width + Math.min(520, innerWidth - 24)) / 2) {
        bottom = Math.max(bottom, innerHeight - r.top + 8);
      }
    }
    assetEl.style.bottom = bottom + 'px';
    const all = modelDone >= modelTotal && !modelFailed.length;
    if (all) { assetEl.classList.remove('show', 'warn'); assetEl.textContent = ''; return; }
    if (modelFailed.length) {
      assetEl.textContent = `建筑模型 ${modelDone - modelFailed.length}/${modelTotal} 就位 · 「${modelFailed.join('」「')}」未取到，已回退为程序化形体 —— 殿堂仍可进、内容与练习不受影响`;
      assetEl.classList.add('show', 'warn');
    } else {
      assetEl.textContent = `建筑模型加载中 ${modelDone}/${modelTotal} · 殿堂名单、今日路线、内容都可直接用`;
      assetEl.classList.add('show');
      assetEl.classList.remove('warn');
    }
  }
  function loadHallModel(q) {
    return fetch('./models/' + q.modelName + '.glb', { mode: 'same-origin' })
      .then(response => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.arrayBuffer();
      })
      .then(buffer => {
        const model = createBuildingModel(buffer, q.shape === 'dome' ? 2.6 : 2.55);
        q.g.remove(q.body, q.roof, q.facadeParts);
        q.g.add(model);
      })
      .catch(error => {
        modelFailed.push(q.label); // 失败分支绝不 remove(body…)：程序化形体保留 = 既有 fallback 路径
        console.warn('建筑模型暂不可用，保留程序化形体', q.modelName, error);
      })
      .finally(() => { modelDone++; updateAssetStatus(); });
  }
  ensureHallModel = bid => { // 开殿 / 线路到站 / 点名时补拉该殿模型；不在队列（已加载或首屏件）即空操作
    const i = modelQueue.findIndex(q => q.bid === bid);
    if (i < 0) return;
    const [q] = modelQueue.splice(i, 1);
    loadHallModel(q);          // 只改到达顺序：总件数不变，done/total 口径不受影响
  };
  DATA.buildings.forEach(raw => {
    const b = { ...raw, items: raw.items.filter(i => i.verification?.status !== 'unverified') };
    if (!b.items.length) return;
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, .16, 2.1), new THREE.MeshStandardMaterial({ color: 0xc8ba9c }));
    base.position.y = .13; base.castShadow = true; g.add(base);

    // 形体语言（11-25 收割自 feat/mia-world-demo 的 tower/dome 思路，按殿堂角色分派，不靠人工指定）：
    //   tower = 检索殿堂（观点层，6 座）——方尖体，一条观点一根柱子
    //   dome  = 知行斋（教材层，完整正文）——圆顶，一整篇内容罩在下面
    //   table = 众议堂（分歧层，同一问题多元回答）——圆桌，多条回答围着坐
    // 材质也分档：长文更哑光（内容厚），回答更金属（观点硬）。判据：缩略视角下能靠形状认出每座殿堂。
    const shape = b.id === 'longtext' ? 'dome' : b.id === 'question' ? 'table' : 'tower';
    const mat = new THREE.MeshStandardMaterial({
      color: b.color, emissive: b.color, emissiveIntensity: .06,
      roughness: shape === 'dome' ? .82 : shape === 'table' ? .5 : .62,
      metalness: shape === 'table' ? .34 : shape === 'dome' ? .08 : .18,
    });
    let body, roof;
    if (shape === 'dome') {
      body = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.2, 1.7, 20), mat);
      body.position.y = 1.0; body.castShadow = true; g.add(body);
      roof = new THREE.Mesh(new THREE.SphereGeometry(1.05, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x1a2431, roughness: .8, metalness: .12 }));
      roof.position.y = 1.85; g.add(roof);
    } else if (shape === 'table') {
      body = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.28, .34, 26), mat);
      body.position.y = .95; body.castShadow = true; g.add(body);
      roof = new THREE.Mesh(new THREE.TorusGeometry(1.28, .1, 10, 28),
        new THREE.MeshStandardMaterial({ color: 0x2a3546, roughness: .55, metalness: .4 }));
      roof.rotation.x = Math.PI / 2; roof.position.y = 1.15; g.add(roof);
    } else {
      body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.5, 1.5), mat);
      body.position.y = 1.4; body.castShadow = true; g.add(body);
      roof = new THREE.Mesh(new THREE.ConeGeometry(1.2, .85, 4), new THREE.MeshStandardMaterial({ color: 0x1a2431, roughness: .85 }));
      roof.position.y = 3.05; roof.rotation.y = Math.PI / 4; g.add(roof);
    }
    const facadeParts = new THREE.Group();
    g.add(facadeParts);
    if (shape === 'tower') {
      body.scale.set(.9,.72,.9); body.position.y=1.18;roof.position.y=2.51;
      roof.material.color.set(0x416d68);
      const facade = new THREE.MeshStandardMaterial({color:0xe3dbc3,roughness:.86});
      for(let side=0;side<4;side++) for(let col=-1;col<=1;col++) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(.065,.085,1.8,8),facade);
        const edge=.75, offset=col*.52;
        pillar.position.set(side===0?edge:side===1?-edge:offset,1.16,side===2?edge:side===3?-edge:offset);
        pillar.castShadow=true;facadeParts.add(pillar);
      }
      const cornice=new THREE.Mesh(new THREE.BoxGeometry(1.85,.14,1.85),facade);cornice.position.y=2.12;facadeParts.add(cornice);
      for(let step=0;step<3;step++) {const stair=new THREE.Mesh(new THREE.BoxGeometry(1.15,.09,.24),facade);stair.position.set(0,.16+step*.08,1.12-step*.15);facadeParts.add(stair);}
    }
    const modelName = b.id === 'longtext' ? 'knowledge-dome' : b.id;
    if (location.protocol !== 'file:' && /^[a-z]+(?:-[a-z]+)*$/.test(modelName)) {
      modelTotal++;   // 分母在殿循环里逐项累加（跳过无内容殿堂），状态条永不出现 x/8>实数
      if (LAYOUT.assets.eager.includes(modelName)) loadHallModel({ modelName, label: b.label, bid: b.id, g, body, roof, facadeParts, shape });
      else modelQueue.push({ modelName, label: b.label, bid: b.id, g, body, roof, facadeParts, shape });
    }
    body.userData.body = true;
    const labelY = shape === 'tower' ? 4.15 : 3.1;
    const lampY = shape === 'tower' ? 3.4 : 2.5;
    // 到期光环
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.35, 1.62, 28), new THREE.MeshBasicMaterial({ color: 0xf0b90b, transparent: true, opacity: 0, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .17; g.add(ring);
    // 名牌
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
    const cx = cv.getContext('2d');
    cx.font = 'bold 40px PingFang SC, sans-serif'; cx.fillStyle = '#ffffff'; cx.textAlign = 'center';
    cx.fillText(b.label, 256, 58);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, opacity: .9 }));
    sp.scale.set(2.6, .49, 1); sp.position.y = labelY; g.add(sp);

    // 掌握度灯：学得多→亮，生疏→暗（世界状态映射的主视觉）
    const lamp = new THREE.PointLight(b.color, 0, 6, 1.6);
    lamp.position.set(0, lampY, 0); g.add(lamp);
    const lampCore = new THREE.Mesh(new THREE.SphereGeometry(.13, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffe9a8 }));
    lampCore.position.set(0, lampY, 0); g.add(lampCore);

    g.position.set(...b.pos);
    // M-9 朝向：rot 由 build_data 从 faces 目标 atan2 推导写入数据（源头一份，渲染与 A16 判据读同一个数）
    if (Number.isFinite(b.rot)) g.rotation.y = b.rot;
    g.userData = { building: b, body, ring, lamp, lampCore, shape };
    scene.add(g); groups.push(g);
  });

  // ── 关系线：数据自带的边 + 学习时自己长出来的组块边 ──
  const linkPos = id => { const g = groups.find(x => x.userData.building.id === id); return g ? g.position.clone().setY(1.7) : null; };
  const staticLinks = new THREE.Group(); scene.add(staticLinks);
  DATA.links.forEach(l => {
    const a = linkPos(l.from.split(':')[1]), b = linkPos(l.to.split(':')[1]);
    if (!a || !b) return;
    const strong = l.kind === 'shared-content';
    const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
    const mat = strong
      ? new THREE.LineBasicMaterial({ color: 0x4fb8a0, transparent: true, opacity: .85 })
      : l.kind === 'term-overlap'
        ? new THREE.LineDashedMaterial({ color: 0x6f5aa8, transparent: true, opacity: .5, dashSize: .34, gapSize: .2 })
        : new THREE.LineDashedMaterial({ color: 0x2c4a6a, transparent: true, opacity: .45, dashSize: .3, gapSize: .22 });
    const line = new THREE.Line(geo, mat);
    if (!strong) line.computeLineDistances();
    line.userData.link = l; staticLinks.add(line);
  });
  refreshRoads = () => {
    const paths = window.InkkeepPath;
    if (!paths) return;
    const roads = paths.pathState().roads || [];
    staticLinks.children.forEach(line => {
      const road = roads.find(r => r.from === line.userData.link.from && r.to === line.userData.link.to);
      const status = road ? road.status : 'unwalked';
      line.userData.roadStatus = status;
      line.material.color.set(status === 'recommended' ? 0xf0b90b : status === 'walked' ? 0x68d9ba : 0x536071);
      line.material.opacity = status === 'recommended' ? 1 : status === 'walked' ? .85 : .32;
    });
  };
  const chunkLinks = new THREE.Group(); scene.add(chunkLinks);
  rebuildChunkLinks = () => {
    chunkLinks.clear();
    const tagMap = {};
    UNITS.forEach(u => (getUnit(u.id).tags || []).forEach(t => (tagMap[t] = tagMap[t] || new Set()).add(u.buildingId)));
    Object.values(tagMap).forEach(set => {
      const bs = [...set];
      for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
        const a = linkPos(bs[i]), b = linkPos(bs[j]);
        if (!a || !b) continue;
        chunkLinks.add(new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([a.clone().setY(2.6), b.clone().setY(2.6)]),
          new THREE.LineBasicMaterial({ color: 0xd8b24a, transparent: true, opacity: .8 })));
      }
    });
  };
  worldLinkCount = () => ({ dataEdges: staticLinks.children.length, chunkEdges: chunkLinks.children.length });
  // M-13 连线开关（清单 #2）：黄色关系边/组块边/推荐路径全部是两个 Line Group 的显隐，
  // 表现层纪律：只写 .visible —— 计数（worldLinkCount）、材质、任何判据与 selftest 数值都不受影响。
  setWorldLinks = on => { worldLinksOn = !!on; staticLinks.visible = worldLinksOn; chunkLinks.visible = worldLinksOn; };
  staticLinks.visible = worldLinksOn; chunkLinks.visible = worldLinksOn;
  // 队列渐进补拉：deferMs 后（或空闲时）一件接一件，绝不并发全拉；开殿/到站可插队优先（ensureHallModel）。
  // 11-30 真机慢网实测：idle 回调与定时器会双触发，drain 必须幂等（只起一条串行链）。
  // 首帧定位延到整段脚本求值后（ui.js 的 provenance 行彼时才有实体），并随 resize 重定位。
  setTimeout(updateAssetStatus, 0);
  addEventListener('resize', updateAssetStatus);
  let drainStarted = false;
  const startDrain = () => {
    if (drainStarted) return;
    drainStarted = true;
    (function drain() { const q = modelQueue.shift(); if (!q) return; loadHallModel(q).then(drain); })();
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(startDrain, { timeout: 4000 });
  setTimeout(startDrain, LAYOUT.assets.deferMs);
  window.InkkeepLayout = LAYOUT; // 布局真源对外出口（selftest / 调试用；smoke A16 走 data/world-data.json 的 layout 镜像，见 build_data.mjs）
} catch (e) { ok3d = false; document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;bottom:40px;left:16px;font-size:12px;color:#f0b90b">3D 不可用，已切列表模式（功能完整）</div>'); }

function refreshWorld() {
  if (!ok3d) return;
  groups.forEach(g => {
    const b = g.userData.building;
    const list = b.items.map(i => getUnit(i.id));
    const avg = list.reduce((s, u) => s + u.mastery, 0) / (list.length || 1);
    const dueN = list.filter(isDue).length;
    g.userData.body.material.emissiveIntensity = .18 + (avg / 100) * .78;   // 0 掌握=微光可见，100 掌握=满亮
    const practiced = list.some(unit => unit.history?.length > 0);
    g.userData.lamp.intensity = practiced ? 2.2 + (avg / 100) * 4.8 : 0;                            // 灯：练过才点亮（0 = 没点灯）
    g.userData.lampCore.material.color.setHSL(.12, practiced ? .82 : .25, practiced ? .68 + (avg / 100) * .22 : .29);
    g.userData.ring.material.opacity = dueN ? Math.min(.6, .14 + dueN * .18) : 0;
    g.userData.dueN = dueN; g.userData.avg = avg;
  });
  refreshRoads();
  if (typeof worldDay !== 'undefined') setWorldDay(worldDay);
  if (rebuildChunkLinks) rebuildChunkLinks();
}
function sailTo(unitId) {  if (!ok3d || !boat) return;
  const g = groups.find(x => x.userData.building.items.some(i => i.id === unitId));
  if (!g) return;
  let nearest = .12;
  let best = Infinity;
  for (let i = 1; i < 40; i++) {
    const routeT = i / 40;
    const distance = riverCourse.getPointAt(routeT).distanceToSquared(g.position);
    if (distance < best) { best = distance; nearest = routeT; }
  }
  boatT = { t: 0, start: boat.userData.routeT, end: nearest, target: g };
}

// ── M-12 纸娃娃与站点几何 API（顶层声明：camera.js 的 route 机与越肩 rig 直接消费，同一脚本作用域）──
function setAvatarAction(key) {
  if (!avatar || !avatar.userData.mf.actions[key]) return;
  avatarActionName = key; avatar.userData.i = 0; avatar.userData.t = 0;
  applyAvatarFrame();
}
function applyAvatarFrame() {
  const { mf, tex } = avatar.userData;
  const a = mf.actions[avatarActionName];
  const [x, y] = a.frames[avatar.userData.i % a.frames.length];
  tex.repeat.set(mf.atlas.cell / mf.atlas.w, mf.atlas.cell / mf.atlas.h);
  tex.offset.set(x / mf.atlas.w, 1 - (y + mf.atlas.cell) / mf.atlas.h);
}
function stepAvatar(dt) {
  if (!avatar) return;
  const a = avatar.userData.mf.actions[avatarActionName];
  avatar.userData.t += dt;
  const per = 1 / (a.fps || 3);
  while (avatar.userData.t >= per) { avatar.userData.t -= per; avatar.userData.i = (avatar.userData.i + 1) % a.frames.length; applyAvatarFrame(); }
}
function avatarVisible(v) { if (avatar) avatar.visible = !!v; }
function placeAvatar(x, z) {
  avatarPos.set(x, 0, z);
  if (avatar) avatar.position.set(x, LAYOUT.route.avatar.height / 2 + .03, z);
}
// 殿前站立点：建筑中心沿 faces 朝向（rot 即朝向角）前移 2.2（基底半宽 1.05 + 余量），角色不穿进殿体
function standPoint(bid) {
  const b = DATA.buildings.find(x => x.id === bid);
  if (!b) return [0, 0];
  const d = [Math.sin(b.rot || 0), Math.cos(b.rot || 0)];
  return [b.pos[0] + d[0] * 2.2, b.pos[2] + d[1] * 2.2];
}
// 桥两端（世界坐标）：由 LAYOUT.bridge.fixed 的 (x,z,yaw) 与 half 推导，与渲染/A16 同一真源
function bridgeEnds(idx) {
  const f = LAYOUT.bridge.fixed[idx];
  if (!f) return null;
  const ex = Math.sin(f[2]) * LAYOUT.bridge.half, ez = Math.cos(f[2]) * LAYOUT.bridge.half;
  return [[f[0] + ex, f[1] + ez], [f[0] - ex, f[1] - ez]];
}
// T-2③（11-30 施工单）桥拱唯一真源：u∈[0,1] 沿桥轴 → 拱高（两端 0、跨中 rise，半余弦）。
// 渲染侧桥面/护栏抬升（本文件桥循环）与相机侧 bridge 相位落位（camera.js routeTick→setAvatarDeckY→rigUpdate anchor.y）
// 必须同调本函数——smoke A23·⑦ 三处 grep 同式断言，防「场景拱了镜头没拱」。
function bridgeHeightAt(u) {
  const A = LAYOUT.bridge.arch;
  if (!A || !Number.isFinite(A.rise)) return 0;
  const t = Math.max(0, Math.min(1, u));
  return A.rise * Math.cos((t - .5) * Math.PI);
}
// bridge 相位角色与 rig anchor 随拱抬升（camera.js 行进 tick 调用；只写 avatarPos/纸娃娃，camera.position 仍由 rigUpdate 单点收口）
function setAvatarDeckY(y) {
  avatarPos.y = y;
  if (avatar) avatar.position.set(avatarPos.x, LAYOUT.route.avatar.height / 2 + .03 + y, avatarPos.z);
}
placeAvatar(...standPoint(LAYOUT.route.order[0])); // 出生点 = 首站长文殿殿前（(0,6.0)，从真源推导）

// World-side presentation controls: no learning-state writes or camera API changes.
let worldDay = true;
let worldCover = null;
function setWorldDay(day) {
  worldDay = !!day;
  document.body.classList.toggle('world-day', worldDay);
  if (!ok3d) return;
  scene.background.set(worldDay ? 0xabcde3 : 0x070b12);
  scene.fog.color.copy(scene.background);
  scene.fog.near = worldDay ? 46 : 33; // M-10：随雾锥/版图外推（旧 35/25）
  scene.fog.far = worldDay ? 130 : 104; // 旧 100/80
  groups.forEach(g => { const m = g.userData.body.material;
    m.color.set(g.userData.building.color);
    if (worldDay) m.color.multiplyScalar(.65 + Math.min(100, Math.max(0, g.userData.avg || 0)) / 285);
  });
}
function setWorldCover(on, transparent) {
  if (!ok3d) return;
  if (!worldCover) {
    worldCover = new THREE.Group();
    const geometry = new THREE.BoxGeometry(30, 6, 22); // M-10：罩住放大后的建筑区（旧 23×17）
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({color:0xc1a16b}));
    const glass = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({color:0xadc9df,transparent:true,opacity:.06,depthWrite:false,side:THREE.DoubleSide}));
    frame.position.y = glass.position.y = 2.8;
    worldCover.add(frame,glass); worldCover.userData.glass = glass; scene.add(worldCover);
  }
  worldCover.visible = !!on;
  worldCover.userData.glass.material.opacity = transparent ? .025 : .16;
}
setWorldDay(true);
