// scripts/smoke.mjs — 出件与契约冒烟（L1-JP-03 · A1–A10）
// 用法：node scripts/smoke.mjs      （先跑 node build_data.mjs && node build_web.mjs）
// 退出码非 0 = 有断言不过。红灯不是失败，是闸在起作用。
// A7 真扫 src 与 plugin，校验双端 SM-2 常量；K-1 方案 (a) 待终裁拍板。
// 历史：A5 曾红（C-04 methodId 未收口），已随 feat/cy-learning-path 合入转绿。
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { METHOD_IDS, validateWorldData, countVerification } from './release/data-schema.mjs';
import vm from 'node:vm';

let pass = 0, fail = 0;
const failed = [];
// 预期红灯的成因表。只用于「红了才解释」，不作为放行理由——
// 判据仍然是：这条为什么红、什么时候该绿，写在头注与任务板里。
const KNOWN_RED = {
  A5: 'C-04 未收口（methodId 仍是插件 lab 名），收口后自动转绿',
  A7: '双端 SM-2 常量或单入口不一致，检查 src/kernel.js 与 plugin/main.js 或 plugin/main.ts',
  A17: 'M-11 移动端触控未落地或不完整：相机仍是 mouse-only / CSS 缺 touch-action 与 overscroll / 导览接管或吸附阈值缺失',
  A18: 'M-12 示范旅游线路未落地：LAYOUT.route / 越肩机位 / 纸娃娃图集 / landmarks 分层数据缺其一即红',
  A19: 'M-13 UI 折叠改版未落地：LAYOUT.ui / 顶栏菜单锚点 / 连线开关 / 移动方式（E-4 后按 moves 现算） / 图集切头签名，缺其一即红',
  A20: 'M-14 可玩性优先未落地：引导卡 ✕/不回归/不裁断、模型按需加载+可见降级、到站先停稳再讲解，缺其一即红',
  A21: 'F-1 线路站点列表未落地：renderStopList 锚点/tour 点名接管（jumpTo teleport 通用化）/产物特征，缺其一即红',
  A22: 'F-8 浮层控件遮挡：selftest T19 真矩形判据 / ui.js syncOverlayExclusion 互斥同步 / ui.css 条带规则 / LAYOUT.ui.overlay 镜像，缺其一即红。注意本条只证明"检查与机制存在"，达成证据=浏览器内 T19 真矩形（修复前 400px 实测：✕×站6 相交 732px²、✕与主按钮 elementFromPoint 均不命中）+ 400/1440 真机截图',
  A23: '游览手感施工单 T-1…T-6 未落地（判据先行红灯）：travel 无 via（G1 野穿）、站序未重排/note 未重写（G3）、LAYOUT 缺 bridgeCam/bridge.arch/lookOffset/teleport.blend（G4/T-2③/T-4/T-6）、树无 avoidStand（T-3）、触屏仍无条件接管（T-4）、无 travelHint/泛舟命名（T-5/T-7）',
  A24: '施工单D 界面收口未落地：LAYOUT.ui 四块镜像（planCollapse/landscape/hudChromeless/reducedMotion）、ui.js [A24] 唯一入口锚点、N1 助手互斥双向钩子、camera 编号同源+tourPause+disposeBar、ui.css 六段（sheet visibility/coarse 44/弹层左锚/chromeless/landscape-tour/D04+D09）、模板次级选站入口、selftest T21/T22 与 verify 分母 26、产物镜像——缺其一即红',
  A25: '施工单E·C-5 合规收口未落地（WCAG 2.2 SC 2.2.2 A 级 + MDN prefers-reduced-motion）：暂停钮不在 body 级常驻导览条 / 非 1-tap 双态接线 / LAYOUT.ui.tourPause 与 reducedMotion 阈值未进镜像 / selftest 无位移实测与真实媒体行 / verify 无 setEmulatedMedia 自证闸 / 产物缺镜像——缺其一即红',
  A26: '施工单F 收口未落地：F-1 阅读层让位（注册表/camera 让位闸/T23/产物镜像）、F-4 弹层锚定触发钮（统一 anchorMenu 函数/T24 五档真矩形/产物镜像）、F-5 起线并入站点1（模板无裸 btnRoute/站点1自解释/列表全可达/T25/产物镜像）——缺其一即红',
  A27: '施工单F·F-3 视觉降噪与环绕主控未落地：LAYOUT.ui plate.gap/maxBottomRatio·tourBar.travelOpacity·snapshot.chromeless 三块数值真源缺位、ui.js 名牌仍按 innerHeight×anchor 悬浮（无顶栏底边锚定）、ui.css 无 snapshot-chromeless/travel-ghost 段、camera.js 无行进相位半透明接线、selftest T21/T22 无 F3a/F3b/F3c 真矩形行、环绕视角仍埋环境弹层（toggle(bar) 未接、D01 分母未同账）、产物缺镜像——缺其一即红',
  A28: '施工单H 未落地：H-2 面板仍含 #planBody 条目卡 / ui.js 无 [H2:feed] 唯一投喂 / 学习助手仍是对话壳（form/input 在场即红）或条目容器缺位 / selftest T26 与 verify 分母 26 未同账 / 产物缺镜像；H-1 子项并入同闸（LAYOUT.ui.onboarding 默认关 / [H1:dots] / 命中区双档）——缺其一即红',
};
const T = (id, name, cond, detail = '') => {
  console.log(`${cond ? '✅' : '❌'} ${id} ${name}${detail ? `  —— ${detail}` : ''}`);
  if (cond) pass++; else { fail++; failed.push(id); }
};

const read = p => fs.readFileSync(p, 'utf8');
const exists = p => fs.existsSync(p);

// ── A1 产物在位且体量合理 ──
T('A1', '产物 web/index.html 存在且 ≥ 500 KB', exists('web/index.html') && fs.statSync('web/index.html').size > 500_000,
  exists('web/index.html') ? `${(fs.statSync('web/index.html').size / 1024).toFixed(1)} KB` : '缺文件');

// ── A2 零外部依赖 / 零残留标记 ──
const html = exists('web/index.html') ? read('web/index.html') : '';
const ext = ['cdn.jsdelivr', 'type="importmap"', "from 'three'"].filter(p => html.includes(p));
const markers = ['/*__CSS__*/', '/*__LAYER2_CSS__*/', '/*__ASSISTANT_CSS__*/', '//__THREE__', '//__KERNEL__', '//__PATH__', '//__ASSISTANT__', '//__DATA_PORT__', '//__PATH_CONFIG__', '//__WORLD__', '//__CAMERA__', '//__UI__', '//__METHODS__', '//__LAYER2_UI__', '//__ASSISTANT_UI__', '//__MAIN__', '__DATA__'].filter(m => html.includes(m));
T('A2', '产物无外部引用、无残留拼装标记', ext.length === 0 && markers.length === 0,
  ext.length || markers.length ? `命中：${[...ext, ...markers].join(' , ')}` : 'clean');

// ── A3 数据 schema 校验 ──
const D = JSON.parse(read('data/world-data.json'));
const METHOD_SET = new Set(METHOD_IDS);
const problems = validateWorldData(D);
T('A3', 'world-data schema 合规（含 verification 四档与边 strength）', problems.length === 0,
  problems.length ? problems.slice(0, 4).map(error => error.message).join(' ; ') : `${D.stats.items} 条 / ${D.stats.buildings} 座 / ${D.stats.links} 边`);

// ── A4 fixture 全部过同一 schema ──
const FIXDIR = 'scripts/fixtures';
const fixFiles = exists(FIXDIR) ? fs.readdirSync(FIXDIR).filter(f => f.endsWith('.json')) : [];
const fixProblems = [];
for (const f of fixFiles) {
  const fx = JSON.parse(read(path.join(FIXDIR, f)));
  if (!fx.data || !fx.state || !Array.isArray(fx.signals) || !fx.expect) fixProblems.push(`${f} 缺 data/state/signals/expect`);
  if (fx.data) fixProblems.push(...validateWorldData(fx.data).map(error => `${f} ${error.message}`));
  const signalKeys = ['id', 'ts', 'date', 'methodId', 'action', 'questionId', 'conceptIds', 'result', 'metrics', 'source'];
  const metricKeys = ['masteryBefore', 'masteryAfter', 'memTime', 'nextReview', 'reps', 'easeFactor'];
  for (const [i, sig] of (fx.signals || []).entries()) {
    if (JSON.stringify(Object.keys(sig)) !== JSON.stringify(signalKeys)) fixProblems.push(`${f} signals[${i}] 顶层字段/顺序不符`);
    if (JSON.stringify(Object.keys(sig.metrics || {})) !== JSON.stringify(metricKeys)) fixProblems.push(`${f} signals[${i}] metrics 字段/顺序不符`);
  }
}
T('A4', `七份 fixture 与线上同 schema`, fixFiles.length >= 7 && fixProblems.length === 0,
  `${fixFiles.length} 份${fixProblems.length ? ' · ' + fixProblems.slice(0, 3).join(' ; ') : ''}`);

// ── A5 C-04 闸：五法 emit 的 methodId 必须命中 METHODS 注册表 ──
const src = ['src/methods.js', 'src/ui.js', 'src/kernel.js'].filter(exists).map(read).join('\n');
const used = [...src.matchAll(/emit\(\{[^}]*?methodId:\s*'([^']+)'/g)].map(m => m[1]);
const bad = [...new Set(used.filter(u => !METHOD_SET.has(u)))];
T('A5', '信号 methodId 全部命中 METHODS 注册表（C-04）', used.length > 0 && bad.length === 0,
  used.length === 0 ? '没扫到 emit 调用点，检查 src/methods.js' : bad.length ? `越界 id：${bad.join(', ')}` : `${used.length} 个调用点全部合规`);

// ── A6 信号恰好 10 字段 ──
const EXPECT_KEYS = ['id', 'ts', 'date', 'methodId', 'action', 'questionId', 'conceptIds', 'result', 'metrics', 'source'];
// 不用正则抠对象字面量（容易把反斜杠写坏），改为逐字符扫描：从 `const sig = {` 起按深度 0 的逗号切 token
function sigKeysOf(kernelSrc) {
  const start = kernelSrc.indexOf('const sig = {');
  if (start < 0) return [];
  let i = start + 'const sig = '.length, depth = 0, cur = '', tokens = [];
  for (; i < kernelSrc.length; i++) {
    const ch = kernelSrc[i];
    if (ch === '{') { depth++; if (depth === 1) { cur = ''; continue; } }
    if (ch === '}') { depth--; if (depth === 0) { if (cur.trim()) tokens.push(cur); break; } }
    if (ch === '[' || ch === '(') depth++;
    if (ch === ']' || ch === ')') depth--;
    if (ch === ',' && depth === 1) { tokens.push(cur); cur = ''; continue; }
    cur += ch;
  }
  return tokens.map(t => {
    const s = t.trim();
    const m = s.match(/^([A-Za-z_][\w$]*)\s*(:|$)/);   // key: value 或 简写 key,
    return m ? m[1] : null;
  }).filter(Boolean);
}
const sigKeys = sigKeysOf(read('src/kernel.js'));
T('A6', '信号字段恰为约定的 10 个', sigKeys.length === 10 && EXPECT_KEYS.every(k => sigKeys.includes(k)), sigKeys.length + ' 个：' + sigKeys.join(','));

// ── A7 双端 SM-2 公式与常量对齐（真扫 src 与 plugin，不再恒 false）──
const webFormula = read('src/kernel.js');
const pluginFormulaPath = exists('plugin/main.js') ? 'plugin/main.js' : exists('plugin/main.ts') ? 'plugin/main.ts' : null;
const pluginFormula = pluginFormulaPath ? read(pluginFormulaPath) : '';
const num = (src, re) => { const m = src.match(re); return m ? Number(m[1]) : NaN; };
const webConst = {
  minEase: num(webFormula, /minEase:\s*([\d.]+)/),
  easeUp: num(webFormula, /easeUp:\s*([\d.]+)/),
  easeDown: num(webFormula, /easeDown:\s*([\d.]+)/),
  firstInterval: num(webFormula, /firstInterval:\s*([\d.]+)/),
  secondInterval: num(webFormula, /secondInterval:\s*([\d.]+)/),
  defaultEase: num(webFormula, /defaultEase:\s*([\d.]+)/),
};
const pluginConst = {
  minEase: num(pluginFormula, /Math\.max\(\s*([\d.]+)\s*,\s*easeFactor/),
  easeUp: num(pluginFormula, /easeFactor\s*\+\s*([\d.]+)\s*-\s*\(5\s*-\s*quality\)/),
  easeDown: num(pluginFormula, /\(5\s*-\s*quality\)\s*\*\s*([\d.]+)/),
  firstInterval: num(pluginFormula, /interval\s*===\s*0\)\s*interval\s*=\s*([\d.]+)/),
  secondInterval: num(pluginFormula, /interval\s*===\s*1\)\s*interval\s*=\s*([\d.]+)/),
  defaultEase: num(pluginFormula, /easeFactor:\s*([\d.]+)/),
};
const constKeys = Object.keys(webConst);
const constAligned = constKeys.every(k => Number.isFinite(webConst[k]) && webConst[k] === pluginConst[k]);
const pluginEntryUnique = !(exists('plugin/main.js') && exists('plugin/main.ts'));
T('A7', '双端 SM-2 公式与常量对齐（src 与 plugin 都扫）',
  !!pluginFormulaPath && /function\s+nextSm2State\b/.test(webFormula) && /function\s+sm2\b/.test(pluginFormula)
    && !/function\s+computeNextReviewSec\b/.test(webFormula) && constAligned && pluginEntryUnique,
  !pluginFormulaPath ? '缺 plugin/main.js 或 plugin/main.ts'
    : !pluginEntryUnique ? 'plugin/main.js 与 plugin/main.ts 同时存在，违反单入口'
      : `web=${JSON.stringify(webConst)} · plugin=${JSON.stringify(pluginConst)}`);

// ── A8 出处可核查 ──
const noSrc = D.buildings.flatMap(b => b.items).filter(it => !it.url && !it.apiPath);
T('A8', '每条内容都有可点出处或接口路径', noSrc.length === 0, noSrc.length ? `${noSrc.length} 条缺` : `${D.stats.items} 条全覆盖`);

// ── A9 核对计数与实际一致 ──
const tally = countVerification(D);
const st = D.stats.verification || {};
T('A9', 'stats.verification 与逐条计数一致', EXPECT_KEYS.length === 10 && Object.entries(tally).every(([k, v]) => st[k] === v),
  `页面将显示：已核对 ${st.verified || 0} / 部分 ${st.partial || 0} / 待核 ${st.pending || 0} / 剔除 ${st.unverified || 0}`);

// ── A10 演示与自检出口在位 ──
const main = exists('src/main.js') ? read('src/main.js') : '';
T('A10', 'window.inkkeep 暴露 world / links / snap / selftest 与第二层出口',
  ['world:', 'links:', 'snap:', 'selftest,', 'dataPort:', 'pathConfig:', 'assistant:', 'assistantUI:'].every(k => main.includes(k)));

// ── A11 结构对称：防「闭合标签混在 JS 模块里」这类静默坏件 ──
// 真实教训：src/main.js 是从单体模板切出来的，那段末尾带着 </script>；重写时按纯 JS 写就把这行丢了，
// 产物没有闭合标签 → 浏览器把后续内容全吞进脚本 → window.inkkeep undefined，而页面 UI 看着完全正常。
const openN = (html.match(/<script/g) || []).length;
const closeN = (html.match(/<\/script>/g) || []).length;
T('A11', '产物 script 开闭标签对称且以 </html> 收尾',
  openN === closeN && openN >= 1 && /<\/script>\s*<\/body>\s*<\/html>\s*$/.test(html.slice(-200)),
  `开 ${openN} / 闭 ${closeN}`);
T('A12', '端到端自检函数在产物内且覆盖第二层与 SM-2（11-28 验收判据）',
  html.includes('function selftest') && html.includes('selftest,') && html.includes("add('T12'") && html.includes("add('T13'") && html.includes("add('T14'") && html.includes("add('T15'"),
  'inkkeep.selftest() 可调用 · T12/T13/T14/T15 已注入');

// ── A14 语法可解析：src 各模块与产物脚本体都要能被 JS 解析器读进去 ──
{
  const files = fs.readdirSync('src').filter(f => f.endsWith('.js') && f !== 'three.bundle.js');
  const bad = [];
  const firstErr = t => (t || '').split('\n').find(l => /Error/.test(l)) || '语法错误（未取到详情）';
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--check', 'src/' + f], { encoding: 'utf8' });
    if (r.status !== 0) bad.push(f + ': ' + firstErr(r.stderr));
  }
  // 产物里的模块脚本单独解析一次：那才是评委实际加载的东西
  const MODULE_TAG = '<' + 'script type="module"' + '>';
  const openTag = html.indexOf(MODULE_TAG);
  const closeTag = html.lastIndexOf('</' + 'script>');
  const body = openTag >= 0 && closeTag > openTag ? html.slice(openTag + MODULE_TAG.length, closeTag) : '';
  const tmp = path.join(os.tmpdir(), 'inkkeep_artifact_check.mjs');
  fs.writeFileSync(tmp, body);
  const r2 = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8' });
  if (r2.status !== 0) bad.push('产物脚本体: ' + firstErr(r2.stderr));
  else if (body.length < 100000) bad.push(`产物脚本体异常短（${body.length} 字符），疑似取错区间`);
  fs.unlinkSync(tmp);
  T('A14', '语法可解析（src 各模块 + 产物脚本体）', bad.length === 0,
    bad.length ? bad.join(' | ').slice(0, 220) : `${files.length} 个模块 + 产物脚本体全部可解析`);
}

// ── A13 校验必须真跑到记录（防「0 条也返回成功」的空跑）──
// 真实教训：把数据核对侧的 validate-data.mjs 直接跑在工程件数据上，它读 records[] 且要求 datasetKind，
// 对我们 buildings[].items[] 的形状一条都没命中，counts 全 0，却返回退出码 0。
// 所以任何校验器都要断言「校验到的条数 == 声明的条数」，否则全绿等于没跑。
const realItems = D.buildings.reduce((n, b) => n + b.items.length, 0);
const tallySum = Object.values(tally).reduce((a, b) => a + b, 0);
T('A13', '校验覆盖面：逐条读到的条数必须等于 stats.items 与四档之和',
  realItems === D.stats.items && tallySum === realItems && realItems > 0,
  `逐条 ${realItems} · 声明 ${D.stats.items} · 四档合计 ${tallySum}`);

// ── A15 同源子资源完整性（多文件形态新增，11-28）──
// 为什么必须有：PR #14 之后产物是 index.html + web/models/*.glb。A1/A2 只看入口件 ——
// 模型少一个、改名一个、上传漏一个，入口件全绿而线上集体 404。这是本仓反复抓的"假绿"形态。
// 判据取自数据集而不是产物字面串：src/world.js 是 fetch('./models/' + name + '.glb') 拼出来的，
// 产物里不存在完整字符串（第一版用正则抓字面串，结果自己红了 —— 那是判据错，不是产物错）。
// 名字映射沿用 world.js：longtext 用 knowledge-dome 这座穹顶，其余按建筑 id。
const needModels = (D.buildings || []).map(b => (b.id === 'longtext' ? 'knowledge-dome' : b.id) + '.glb');
const missModels = needModels.filter(n => !exists('web/models/' + n) || fs.statSync('web/models/' + n).size === 0);
const extraModels = exists('web/models')
  ? fs.readdirSync('web/models').filter(n => n.endsWith('.glb') && !needModels.includes(n))
  : [];
T('A15', '每座殿堂的同源模型都在 web/models/ 在位且非空',
  needModels.length > 0 && missModels.length === 0,
  needModels.length ? `需要 ${needModels.length} · 缺失 ${missModels.length}${missModels.length ? '：' + missModels.join(', ') : ''}${extraModels.length ? ' · 多余(' + extraModels.length + ')：' + extraModels.slice(0, 3).join(', ') : ''}` : '数据集里没有殿堂');

// ── A16 布局健康度五项自检（M-9 · 2026-11-28 布局改版）──
// 判据源 = data/world-data.json 的 layout 字段（build_data 从 src/world.js 顶部 LAYOUT 字面量镜像生成，
// 渲染与断言同一份常量，杜绝「场景改了表没改」的假绿）。规则真源：docs/布局诊断与改版方案_2026-11-28.md §五/§六。
// 纪律：每条红必须打印分母与实测数值（红了直接看到是哪几处、差多少）。
{
  const L = D.layout;
  const subs = []; // [编号, 名称, ok, detail]
  const bs = D.buildings || [];
  if (!L || !L.river || !L.plaza || !L.bridge || !L.trees || !Array.isArray(L.walks)) {
    T('A16', '布局健康度五项自检（M-9）', false,
      `data/world-data.json 缺 layout 镜像（键齐否：${L ? Object.keys(L).join(',') : '无 layout'}）——先跑 node build_data.mjs`);
  } else {
    // 与 src/world.js 同式的纯几何（改动必须两处一起改）
    const segDist = (px, pz, ax, az, bx, bz) => {
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      let t = L2 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
    };
    const RP = L.river.pts;
    const polyDist = (pts, x, z) => {
      let d = Infinity;
      for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segDist(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
      return pts.length === 1 ? Math.hypot(x - pts[0][0], z - pts[0][1]) : d;
    };
    // ① 广场外接圆 = 绝对禁建线：建筑中心距圆心 ≥ rBottom + 殿基半宽(1.05)
    {
      const need = L.plaza.rBottom + 1.05;
      const ds = bs.map(b => [b.id, Math.hypot(b.pos[0] - L.plaza.x, b.pos[2] - L.plaza.z)]);
      const bad = ds.filter(([, d]) => d < need);
      subs.push(['①', '无殿堂落入广场外接圆', bad.length === 0 && bs.length > 0,
        `阈值 ≥ ${need.toFixed(2)}（圆心(${L.plaza.x},${L.plaza.z}) r ${L.plaza.rBottom} + 基底半宽 1.05）· 分母 ${bs.length} 座 · 实测 ${ds.map(([id, d]) => `${id} ${d.toFixed(2)}`).join(' / ')}${bad.length ? ` · 越线 ${bad.length}：${bad.map(([id, d]) => `${id}(${d.toFixed(2)})`).join('，')}` : ''}`]);
    }
    // ② 滨水退距：建筑中心到河道中心线（控制点折线）≥ 3.4
    {
      const need = 3.4;
      const ds = bs.map(b => [b.id, polyDist(RP, b.pos[0], b.pos[2])]);
      const bad = ds.filter(([, d]) => d < need);
      subs.push(['②', '建筑到河道中心线 ≥ 3.4', bad.length === 0 && bs.length > 0,
        `阈值 ≥ ${need} · 分母 ${bs.length} 座 · 实测 ${ds.map(([id, d]) => `${id} ${d.toFixed(2)}`).join(' / ')}${bad.length ? ` · 违规 ${bad.length}：${bad.map(([id, d]) => `${id}(${d.toFixed(2)})`).join('，')}` : ''}`]);
    }
    // ③ 桥：每座桥两端各与至少一条路相接（端点→路折线 ≤ 0.8），且桥心到最近建筑 ≥ 3
    {
      let bridges;
      if (L.bridge.mode === 'fixed') {
        bridges = (L.bridge.fixed || []).map(b => ({ x: b[0], z: b[1], yaw: b[2] }));
      } else {
        // riverT 旧模式：getPointAt 是弧长参数化，与折线近似不同 —— 用仓内同款 three 精确复现
        const { pathToFileURL } = await import('node:url');
        const THREE = await import(pathToFileURL(path.resolve('src/vendor/three.module.min.js')).href);
        const curve = new THREE.CatmullRomCurve3(RP.map(([x, z]) => new THREE.Vector3(x, L.river.y, z)));
        bridges = (L.bridge.ts || []).map(t => {
          const c = curve.getPointAt(t), tg = curve.getTangentAt(t);
          return { x: c.x, z: c.z, yaw: -Math.atan2(tg.z, tg.x) };
        });
      }
      const half = L.bridge.half ?? 1.06;
      const rows = [];
      let ok = bridges.length > 0;
      for (const [i, br] of bridges.entries()) {
        const ex = Math.sin(br.yaw), ez = Math.cos(br.yaw); // 桥轴（面板局部 +z 旋转后）
        const ends = [[br.x + ex * half, br.z + ez * half], [br.x - ex * half, br.z - ez * half]];
        const conn = ends.map(([x, z]) => Math.min(...L.walks.map(w => polyDist(w.pts, x, z))));
        const near = Math.min(...bs.map(b => Math.hypot(b.pos[0] - br.x, b.pos[2] - br.z)));
        const good = conn.every(d => d <= 0.8) && near >= 3;
        if (!good) ok = false;
        rows.push(`桥${i}@(${br.x.toFixed(2)},${br.z.toFixed(2)}) 端头距路 ${conn.map(d => d.toFixed(2)).join('/')}（阈 ≤0.8）· 最近建筑 ${near.toFixed(2)}（阈 ≥3）`);
      }
      subs.push(['③', '桥两端接路且桥脸距建筑 ≥ 3', ok,
        `分母 ${bridges.length} 座（mode ${L.bridge.mode}）· ${rows.join(' ｜ ')}`]);
    }
    // ④ 朝向：rot（build_data 推导角）与 atan2(faces 目标 − 自身) 夹角 ≤ 15°
    {
      const targets = Object.assign({
        plaza: [L.plaza.x, L.plaza.z],
        bridge: L.bridge.mode === 'fixed' && L.bridge.fixed.length ? [L.bridge.fixed[0][0], L.bridge.fixed[0][1]] : null
      }, L.targets || {});
      const rows = [];
      let bad = 0;
      for (const b of bs) {
        const t = targets[b.faces];
        if (typeof b.rot !== 'number' || !t) { bad++; rows.push(`${b.id}(缺 faces/rot/目标)`); continue; }
        const want = Math.atan2(t[0] - b.pos[0], t[1] - b.pos[2]);
        let d = Math.abs(want - b.rot) % (Math.PI * 2);
        d = Math.min(d, Math.PI * 2 - d) * 180 / Math.PI;
        if (d > 15) bad++;
        rows.push(`${b.id}${d > 15 ? '*' : ''} ${d.toFixed(1)}°`);
      }
      subs.push(['④', '建筑朝向与 faces 目标夹角 ≤ 15°', bad === 0 && bs.length > 0,
        `容差 ±15° · 分母 ${bs.length} 座 · 偏差 ${rows.join(' / ')}`]);
    }
    // ⑤ 护岸林带：沿河道中心线两侧采样（偏移带=band 限幅 1.2–1.6），有树（实际树位 ≤1.8 内）覆盖的采样比例 ≥ 60%
    {
      const TR = L.trees;
      const treeSpots = (cx, cz, index, per) => {
        const out = [];
        for (let i = 0; i < per; i++) {
          const a = i * TR.golden + index, r = TR.spread * Math.sqrt(i);
          out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r * TR.squash]);
        }
        return out;
      };
      // 植树禁区与 src/world.js treeOk 同式：殿基 / 草坡带 / 广场禁植圈 / 桥头集散
      const heads = L.bridge.mode === 'fixed'
        ? L.bridge.fixed.flatMap(b => {
            const hx = Math.sin(b[2]) * L.bridge.half, hz = Math.cos(b[2]) * L.bridge.half;
            return [[b[0] + hx, b[1] + hz], [b[0] - hx, b[1] - hz]];
          })
        : [];
      const treeOk = (x, z) =>
        bs.every(b => Math.hypot(b.pos[0] - x, b.pos[2] - z) >= TR.avoidBuilding) &&
        polyDist(RP, x, z) >= TR.band &&
        Math.hypot(x - L.plaza.x, z - L.plaza.z) >= TR.avoidPlaza &&
        heads.every(([hx, hz]) => Math.hypot(x - hx, z - hz) >= TR.avoidBridgeHead);
      const trees = [];
      for (const [index, clump] of (TR.clumps || []).entries())
        for (const [x, z] of treeSpots(clump[0], clump[1], index, clump[2] || TR.per)) if (treeOk(x, z)) trees.push([x, z]);
      for (const [x, z] of [...(TR.belt || []), ...(TR.specimens || [])]) if (treeOk(x, z)) trees.push([x, z]);
      const off = Math.min(1.6, Math.max(1.2, TR.band || 0));
      const REACH = 1.8;
      let total = 0, covered = 0;
      for (let i = 0; i < RP.length - 1; i++) {
        const [ax, az] = RP[i], [bx, bz] = RP[i + 1];
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.round(len / 0.6));
        const nx = -(bz - az) / len, nz = (bx - ax) / len; // 岸线法向
        for (let s = 0; s <= n; s++) {
          const t = s / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
          for (const side of [-1, 1]) {
            const x = px + nx * off * side, z = pz + nz * off * side;
            total++;
            if (trees.some(([tx, tz]) => Math.hypot(tx - x, tz - z) <= REACH)) covered++;
          }
        }
      }
      const ratio = total ? covered / total : 0;
      subs.push(['⑤', '护岸林带岸线采样覆盖率 ≥ 60%', ratio >= 0.6,
        `分母 ${total} 采样（偏移 ${off.toFixed(2)}，树触达 ≤${REACH}）· 覆盖 ${covered} = ${(ratio * 100).toFixed(1)}% · 在册树 ${trees.length} 棵`]);
    }
    for (const [n, name, ok, detail] of subs) console.log(`${ok ? '  ✓' : '  ✗'} A16·${n} ${name} —— ${detail}`);
    T('A16', '布局健康度五项自检（M-9）', subs.length === 5 && subs.every(s => s[2]),
      `${subs.filter(s => s[2]).length}/5 项通过${subs.length !== 5 ? ` · 只跑出了 ${subs.length} 项` : ''}`);
  }
}

// ── A17 移动端触控适配（M-11 · 2026-11-29）──
// 判据源：src/camera.js（相机输入 / 导览接管 / tap 吸附）、src/ui.css（touch-action / overscroll / 触控热区），
// 并回扫产物 web/index.html——src 改了没出件是这仓反复抓的假绿形态（同 A15 的教训）。
// 先红后绿：本条为 11-29「判据先行」红灯（camera 至今只有 mousedown/mousemove，全仓 0 处 touch-action）。
// 纪律：每条打印分母与实际数值。
{
  const cam = exists('src/camera.js') ? read('src/camera.js') : '';
  const css = exists('src/ui.css') ? read('src/ui.css') : '';
  const count = (s, re) => (s.match(re) || []).length;
  const subs = []; // [编号, 名称, ok, detail]
  // ① Pointer Events 统一拖拽：down/move/up(或 cancel) 三类齐 + setPointerCapture，且不再 mouse-only
  const pd = count(cam, /addEventListener\(\s*['"]pointerdown['"]/g);
  const pm = count(cam, /addEventListener\(\s*['"]pointermove['"]/g);
  const pu = count(cam, /addEventListener\(\s*['"](pointerup|pointercancel)['"]/g);
  const cap = count(cam, /setPointerCapture/g);
  const mmouse = count(cam, /addEventListener\(\s*['"]mousemove['"]/g);
  subs.push(['①', 'camera.js 用 Pointer Events 统一拖拽（down/move/up + setPointerCapture），不再 mouse-only',
    pd > 0 && pm > 0 && pu > 0 && cap > 0 && mmouse === 0,
    `pointerdown=${pd} pointermove=${pm} pointerup/cancel=${pu} setPointerCapture=${cap}（分母：3 类事件 + capture 各 ≥1，且 mousemove 监听 =0；实测 mousemove=${mmouse}）`]);
  // ② 双指 pinch：两指距离比映射 rr（判据按语义不锁字面形态：clamp 允许收口成具名函数，但必须仍是 9–34）
  const pinchRatio = /rr\s*=\s*\w+\(pinchR0\s*\*\s*pinchD0\s*\/\s*d\)/.test(cam);
  const rrClamp = /Math\.max\(9\s*,\s*Math\.min\(34/.test(cam);
  const pinch = /Math\.hypot\([^)]*\)/.test(cam) && /pinch/i.test(cam) && pinchRatio && rrClamp;
  subs.push(['②', '双指 pinch 缩放（距离比 → rr，沿用 9–34 clamp）', pinch,
    `hypot 取距=${/Math\.hypot/.test(cam)} pinch 路径=${/pinch/i.test(cam)} 距离比写回 rr=${pinchRatio} clamp9-34=${rrClamp}`]);
  // ③ CSS：canvas 拦触摸 + body 防下拉刷新
  const taRule = (css.match(/#c\s*\{[^}]*\}/) || ['无 #c 规则'])[0];
  const ta = /touch-action\s*:\s*none/.test(taRule);
  const bodyRules = css.match(/(?:^|[\s,}])body\s*\{[^}]*\}/g) || [];
  const ob = /overscroll-behavior\s*:\s*contain/.test(bodyRules.join(''));
  subs.push(['③', 'CSS：#c 有 touch-action:none 且 body 有 overscroll-behavior:contain', ta && ob,
    `分母 2 · #c 规则「${taRule.slice(0, 72)}」touch-action=${ta} · body 规则 ${bodyRules.length} 条含 contain=${ob}`]);
  // ④ 导览接管与三键：touch 路径调 tour.pause()，且有 上一站/下一站/退出 三个离散按钮
  const handoff = /TOUR\.takeover/.test(cam) && /function\s+takeover[\s\S]{0,320}?tour\.pause\(\)/.test(cam);
  const keys = ['tourPrev', 'tourNext', 'tourExit'].filter(k => cam.includes(k));
  const autoTour = /pointer:\s*coarse/.test(cam) && /tour\.start\(/.test(cam);
  subs.push(['④', '触屏默认导览 + 触摸即接管（tour.pause）+ 上一站/下一站/退出三键', handoff && keys.length === 3 && autoTour,
    `接管路径=${handoff}（TOUR.takeover→tour.pause）· 三键 ${keys.length}/3（${keys.join(',') || '无'}）· coarse 自动起导览=${autoTour}`]);
  // ⑤ tap 吸附阈值常量 = 44（Apple HIG 最小触控目标；WCAG 2.5.8 AA 下限 24）
  const snapM = cam.match(/SNAP_PX\s*=\s*(\d+)/);
  subs.push(['⑤', 'tap 吸附阈值 SNAP_PX 存在且 = 44', !!snapM && Number(snapM[1]) === 44,
    snapM ? `实测 SNAP_PX=${snapM[1]}（期望 44）` : '未找到 SNAP_PX 常量（分母 1，命中 0）']);
  // ⑥ 产物镜像：src 特征必须出现在 web/index.html，防「改了源码没出件」的假绿
  const featDefs = [
    ['⑥a pointer 事件', /addEventListener\(\s*['"]pointerdown['"]/],
    ['⑥b touch-action', /#c\s*\{[^}]*touch-action\s*:\s*none/],
    ['⑥c overscroll', /overscroll-behavior\s*:\s*contain/],
    ['⑥d 导览接管', /tour\.pause\(\)/],
    ['⑥e 吸附阈值', /SNAP_PX\s*=\s*44/],
  ];
  const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
  subs.push(['⑥', '五项特征全部出现在产物 web/index.html', html.length > 0 && miss.length === 0,
    `分母 5 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  for (const [n, name, ok, detail] of subs) console.log(`${ok ? '  ✓' : '  ✗'} A17·${n} ${name} —— ${detail}`);
  T('A17', '移动端触控适配（M-11）', subs.length === 6 && subs.every(s => s[2]),
    `${subs.filter(s => s[2]).length}/6 项通过 · 分母 6`);
}

// ── A18 示范旅游线路（route 模式 · 越肩机位 · 纸娃娃 · 百科名牌）──
// 判据源：data/world-data.json 的 layout.route（build_data 从 src/world.js LAYOUT 镜像，同 A16 纪律）
//        + src/camera.js（route 只走连续行进状态机，禁写 camera.position）+ data/landmarks.json（与 52 条知乎内容物理分层）。
// 先红后绿：本条为 11-29「判据先行」红灯——route 模式与 landmarks 尚未落地。
// 纪律：每条打印分母与实测数值；过河次数按建筑↔河道中心线同侧性现算，不硬编码结论。
{
  const L = D.layout || {};
  const R = L.route;
  const bs = D.buildings || [];
  const ids = bs.map(b => b.id);
  const subs = []; // [编号, 名称, ok, detail]
  const posOf = id => (bs.find(b => b.id === id) || {}).pos;
  // 与 A16/src world.js 同式的折线最近点（返回 {d, side}：side = 叉积符号，判定建筑在河道中心线哪一侧）
  const segNear = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    let t = L2 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + dx * t, cz = az + dz * t;
    return { d: Math.hypot(px - cx, pz - cz), cross: dx * (pz - cz) - dz * (px - cx) };
  };
  const sideOf = (x, z) => {
    const P = (L.river || {}).pts || [];
    let best = null;
    for (let i = 0; i < P.length - 1; i++) {
      const n = segNear(x, z, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]);
      if (!best || n.d < best.d) best = n;
    }
    return best ? Math.sign(best.cross) : 0;
  };
  if (!R) {
    subs.push(['①', 'route 线路闭环（order/returnTo/stops/travel）', false, 'data/world-data.json 的 layout 缺 route 字段（分母 1，命中 0）——先加 LAYOUT.route 再跑 build_data']);
    for (let k = 2; k <= 7; k++) subs.push([['②', '③', '④', '⑤', '⑥', '⑦'][k - 2], '（依赖 route 字段，未跑）', false, '前置缺失']);
  } else {
    // G3 纪律（施工单 T-1·3，11-30 站序重排后收口）：A18 不再写死站名数组——判据改为「order 恰覆盖殿堂表全部 id、
    // 各一次、首尾闭合」，具体顺序由 LAYOUT.route 现算（同 A21 纪律）。顺序错乱由 A23·①②③ 沿路/穿殿/note 一致性抓。
    const EXPECT = bs.map(b => b.id);
    // ① order 恰为 8 站、各一次、首尾闭合；每站有 dwell>0 与讲解要点 point
    {
      const ord = R.order || [];
      const dup = ord.filter((v, i) => ord.indexOf(v) !== i);
      const missing = EXPECT.filter(id => !ord.includes(id));
      const extra = ord.filter(id => !EXPECT.includes(id));
      const closed = R.returnTo === ord[0] && ord.length > 0;
      const stops = R.stops || [];
      const badStop = stops.filter(s => !(s.id && Number(s.dwell) > 0 && s.point));
      const misAlign = stops.filter((s, i) => s.id !== ord[i]).length;
      const ok = dup.length === 0 && missing.length === 0 && extra.length === 0
        && closed && stops.length === EXPECT.length && badStop.length === 0 && misAlign === 0;
      subs.push(['①', 'route order 恰覆盖殿堂表 8 站（现算）、各一次、首尾闭合、stops 与 order 对齐、每站 dwell+point 齐', ok,
        `分母 ${EXPECT.length} 站（取 DATA.buildings，不写死站名数组）· 实测 [${ord.join(',')}] · returnTo=${R.returnTo || '缺'} · stops ${stops.length}（缺 dwell/point ${badStop.length} · 错位 ${misAlign}）`]);
    }
    // ② 过河次数==2 且两座桥各用一次（按同侧性现算，桥归属按过河段中点最近桥判定）
    {
      const sides = {};
      const ord = R.order || [];
      for (const id of ord) { const p = posOf(id); sides[id] = p ? sideOf(p[0], p[2]) : 0; }
      const chain = [...ord, R.returnTo];
      const crossings = [];
      for (let i = 0; i < chain.length - 1; i++) {
        const a = posOf(chain[i]), b = posOf(chain[i + 1]);
        if (a && b && sides[chain[i]] !== sides[chain[i + 1]] && sides[chain[i]] !== 0 && sides[chain[i + 1]] !== 0) {
          const mid = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2];
          const bridges = (L.bridge || {}).fixed || [];
          let bi = -1, bd = Infinity;
          bridges.forEach((br, j) => { const d = Math.hypot(mid[0] - br[0], mid[1] - br[1]); if (d < bd) { bd = d; bi = j; } });
          crossings.push({ key: `${chain[i]}→${chain[i + 1]}@桥${bi}`, detail: `${chain[i]}→${chain[i + 1]}@桥${bi}(中点距 ${bd.toFixed(2)})` });
        }
      }
      const usedBridges = crossings.map(c => c.key.match(/@桥(\d)/)[1]);
      const eachOnce = (L.bridge || {}).fixed && usedBridges.length === (L.bridge.fixed || []).length
        && new Set(usedBridges).size === (L.bridge.fixed || []).length;
      // 声明侧核对：travel 段里 type=bridge 的必须与实测过河段逐条一致（顺序与桥号都核对）
      const declared = (R.travel || []).filter(t => t.type === 'bridge').map(t => `${t.from}→${t.to}@桥${t.bridge}`);
      const measured = crossings.map(c => c.detail).join(' ｜ ');
      const same = crossings.map(c => c.key).join() === declared.join();
      // 里程核对（顺序即空间的证据）：总长按 order 现算，与 route.note 声明的「直线总长 X 单位」一致（±0.5）——
      // 11-30 站序重排后不再写死 66.75（G3 纪律：结论只留一处真源，note 谎报即红）。
      let len = 0;
      for (let i = 0; i < chain.length - 1; i++) { const a = posOf(chain[i]), b = posOf(chain[i + 1]); if (a && b) len += Math.hypot(a[0] - b[0], a[2] - b[2]); }
      const noteM = (R.note || '').match(/总长\s*([\d.]+)/);
      const noteLen = noteM ? Number(noteM[1]) : NaN;
      subs.push(['②', '过河恰好 2 次且两座桥各过一次、声明与实测一致、总长与 route.note 声明一致', crossings.length === 2 && eachOnce && same && Number.isFinite(noteLen) && Math.abs(len - noteLen) < 0.5,
        `分母 ${chain.length - 1} 段 · 实测过河 ${crossings.length}（${measured || '无'}）· 声明 bridge 段：${declared || '无'} · 总长现算 ${len.toFixed(2)} vs note ${Number.isFinite(noteLen) ? noteLen.toFixed(2) : '缺'}（阈 |Δ|<0.5）· 同侧性 ${ord.map(id => `${id}${sides[id] > 0 ? '北' : sides[id] < 0 ? '南' : '?'}`).join(' ')}`]);
    }
    // ③ 无瞬移：每段 travel 必须声明连续类型（walk/bridge/boat）+ 时长 ≥4s；链首尾相接；且 camera.js 的 tour 区不直接写 camera.position
    {
      const ALLOWED = ['walk', 'bridge', 'boat'];
      const trav = R.travel || [];
      const chainE = [...(R.order || []), R.returnTo];   // G3：链按 route.order 现算（11-30 重排后禁再用 DATA 殿表顺序）
      let chainOk = trav.length === chainE.length - 1;
      const bad = [];
      trav.forEach((t, i) => {
        if (t.from !== chainE[i] || t.to !== chainE[i + 1]) bad.push(`段${i}链断:${t.from}→${t.to}`);
        if (!ALLOWED.includes(t.type)) bad.push(`段${t.from}→${t.to} type=${t.type}（非连续行进）`);
        if (!(Number(t.secs) >= 4)) bad.push(`段${t.from}→${t.to} secs=${t.secs}（<4s 视为跳切）`);
      });
      const camSrc = exists('src/camera.js') ? read('src/camera.js') : '';
      const t0 = camSrc.indexOf('const tour = (() =>');
      const t1 = t0 >= 0 ? camSrc.indexOf('})();', t0) : -1;
      const tourRegion = t0 >= 0 && t1 > t0 ? camSrc.slice(t0, t1) : '';
      const noCamWrite = tourRegion.length > 0 && !/camera\.position/.test(tourRegion);
      // 坐船段唯一性按声明现算（G3：不再写死 spaced→pkm——站序重排后船段接的殿变了，判定读 LAYOUT）
      const boatOne = trav.filter(t => t.type === 'boat');
      const boatOk = boatOne.length === 1 && !!(R.boat && Number.isFinite(R.boat.tNear) && Number.isFinite(R.boat.tFar) && R.boat.tNear >= 0 && R.boat.tFar <= 1 && R.boat.tNear < R.boat.tFar);
      subs.push(['③', '无瞬移：段段声明 walk/bridge/boat+secs≥4、链按 order 闭合、boat 段唯一且 tNear<tFar、tour 区零 camera.position 写入',
        chainOk && bad.length === 0 && noCamWrite && boatOk,
        `分母 ${trav.length} 段（应 ${chainE.length - 1}）· 违规 ${bad.length}${bad.length ? '：' + bad.slice(0, 3).join('，') : ''} · tour 区 ${tourRegion.length} 字符内 camera.position 命中 ${tourRegion ? (tourRegion.match(/camera\.position/g) || []).length : -1} · boat 段 ${boatOne.length}（${boatOne.map(t => t.from + '→' + t.to).join(',') || '无'}）· boat 参数 ${JSON.stringify(R.boat || {})}`]);
    }
    // ④ 越肩机位参数存在且带阻尼（防晕三要素的数据源）；坐船机位更低；rig 只读 LAYOUT，不另写坐标
    {
      const sh = R.shoulder || {}, bc = R.boatCam || {};
      const num = v => typeof v === 'number' && Number.isFinite(v);
      const shOk = num(sh.back) && sh.back > 0 && num(sh.up) && num(sh.yawDamp) && sh.yawDamp > 0 && num(sh.posDamp) && sh.posDamp > 0 && num(sh.blend) && sh.blend > 0;
      const lowBoat = num(bc.up) && num(sh.up) && bc.up < sh.up;
      const camSrc = exists('src/camera.js') ? read('src/camera.js') : '';
      const usesLayout = /LAYOUT\.route/.test(camSrc);
      subs.push(['④', '越肩机位参数齐（back/up/yawDamp/posDamp/blend）且船机位更低、camera.js 读 LAYOUT.route',
        shOk && lowBoat && usesLayout,
        `shoulder=${JSON.stringify(sh)} · boatCam=${JSON.stringify(bc)} · LAYOUT.route 引用=${usesLayout}`]);
    }
    // ⑤ landmarks.json：物理分层（不进 world-data）+ 逐条按 kind 分流校验 + data/web 两份必须一致。
    //    2026-11-30 修「没牙的判据」：旧版只校验 data/landmarks.json，随件分发、线上实际加载的
    //    web/landmarks.json 可以随便坏掉而全闸仍绿（反向测试实证：只污染 web 份 → A18⑤ 绿、退出码 0；
    //    同条目写进 data 份 → 立即红、退出码 1）。新判据 = 同一套逐条校验对两份各跑一遍 +
    //    JSON.stringify 内容一致（不等即「随件未跟上源」，判红）。
    //    kind 分流：encyclopedia 必须有 source(http/s)/license(在允许清单)/retrievedAt/sourceTitle；
    //              internal 禁止出现 source 字段（队内自写不得冒充第三方出处），license 若存在必须能看出队内署名；
    //              两者 buildingId 都必须在 data/world-data.json 殿堂表里，title/blurb 非空。
    //    允许 entries 为空（宁缺毋假），但空必须带可读 reason（≥12 字），防「悄悄清空绕过判据」。
    {
      const hasInWorld = 'landmarks' in D || bs.some(b => 'landmarks' in b || b.items.some(it => 'landmarkNote' in it));
      const ENC_LICENSES = ['CC BY-SA 4.0', 'CC BY-SA 3.0'];
      const TEAM_LICENSE = /队内|本团队|撰写|笔墨流心/;
      // 同一套逐条校验，跑在任意一份 landmarks 文件上，返回 { count, bad[], emptyOk, kinds }
      const checkLandmarks = (LM) => {
        const ent = LM.entries || [];
        const bad = [];
        const kinds = {};
        ent.forEach((e, i) => {
          const tag = `${i}(${e.buildingId || '?'})`;
          kinds[e.kind || '缺kind'] = (kinds[e.kind || '缺kind'] || 0) + 1;
          if (!e.buildingId || !ids.includes(e.buildingId)) bad.push(`${tag} buildingId=${e.buildingId || '缺'} 不在殿堂清单`);
          if (!e.title || !e.blurb) bad.push(`${tag} 缺/非法 title/blurb`);
          if (e.kind === 'encyclopedia') {
            if (!e.source || !/^https?:\/\//.test(String(e.source))) bad.push(`${tag} encyclopedia 缺/非法 source（须 http(s) URL）`);
            if (!ENC_LICENSES.includes(e.license)) bad.push(`${tag} encyclopedia license=${e.license || '缺'} 不在允许清单 [${ENC_LICENSES.join(' / ')}]`);
            if (!e.retrievedAt) bad.push(`${tag} encyclopedia 缺 retrievedAt`);
            if (!e.sourceTitle) bad.push(`${tag} encyclopedia 缺 sourceTitle`);
          } else if (e.kind === 'internal') {
            if ('source' in e) bad.push(`${tag} internal 出现 source 字段（自写内容不得冒充第三方出处）`);
            if ('license' in e && !TEAM_LICENSE.test(String(e.license))) bad.push(`${tag} internal license=${e.license} 看不出队内署名`);
          } else {
            bad.push(`${tag} kind=${e.kind || '缺'} 非法（须 encyclopedia / internal）`);
          }
        });
        const emptyOk = ent.length === 0 && typeof LM.reason === 'string' && LM.reason.length >= 12;
        if (ent.length === 0 && !emptyOk) bad.push('entries 为空且无可读 reason（宁缺毋假可留空，但必须写明原因）');
        return { count: ent.length, bad, emptyOk, kinds };
      };
      if (!exists('data/landmarks.json')) {
        subs.push(['⑤', 'landmarks 分层 + data/web 两份逐条同判 + 两份一致', false, 'data/landmarks.json 不存在（分母 1，命中 0）——宁缺毋假：要么给出真来源/队内条目，要么空 entries+reason']);
      } else if (!exists('web/landmarks.json')) {
        subs.push(['⑤', 'landmarks 分层 + data/web 两份逐条同判 + 两份一致', false, 'web/landmarks.json（随件份）不在位（分母 1，命中 0）——随件未跟上源：跑 node build_web.mjs']);
      } else {
        const rData = checkLandmarks(JSON.parse(read('data/landmarks.json')));
        const rWeb = checkLandmarks(JSON.parse(read('web/landmarks.json')));
        const same = JSON.stringify(JSON.parse(read('data/landmarks.json'))) === JSON.stringify(JSON.parse(read('web/landmarks.json')));
        const bad = [
          ...rData.bad.map(x => `data:${x}`),
          ...rWeb.bad.map(x => `web:${x}`),
          ...(same ? [] : ['随件未跟上源：web/landmarks.json 与 data/landmarks.json 内容不一致（node build_web.mjs 重新出件）']),
        ];
        const kindStr = Object.entries(rData.kinds).map(([k, n]) => `${k} ${n}`).join(' / ') || '无';
        subs.push(['⑤', 'landmarks 分层 + data/web 两份逐条同判（kind 分流）+ 两份内容一致',
          !hasInWorld && bad.length === 0 && same,
          `分母 ${rData.count + rWeb.count} 条（data ${rData.count} + web ${rWeb.count}）· kind 分布 [${kindStr}] · 违规 ${bad.length}${bad.length ? '：' + bad.slice(0, 4).join('，') : ''} · 两份一致=${same} · 空且有reason=${rData.emptyOk} · 混入 world-data=${hasInWorld}`]);
      }
    }
    // ⑥ 纸娃娃素材：构建期拆帧产物在位、动作映射齐、船段角色不入画（素材无骑乘/坐船姿态，禁硬凑）
    {
      const pngOk = exists('web/sprites/liukan.png') && fs.statSync('web/sprites/liukan.png').size > 10_000;
      const mfOk = exists('web/sprites/liukan.json');
      let mf = null;
      try { mf = mfOk ? JSON.parse(read('web/sprites/liukan.json')) : null; } catch { /* 红灯由 mfOk 覆盖 */ }
      const acts = mf && mf.actions ? Object.keys(mf.actions) : [];
      const need = ['idle', 'greet', 'swing', 'dribble', 'computer', 'sleep'];
      const missAct = need.filter(a => !acts.includes(a));
      const fakePose = acts.filter(a => /boat|ride|pigeon|ship/i.test(a));
      const camSrc = exists('src/camera.js') ? read('src/camera.js') : '';
      const hideOnBoat = /avatarVisible\(false\)|setAvatarVisible\(false\)/.test(camSrc);
      const toolOk = exists('tools/build_sprite.mjs');
      subs.push(['⑥', '图集在位、6 动作齐、无硬凑骑乘姿态、船段不入画、拆帧工具在位',
        pngOk && mfOk && missAct.length === 0 && fakePose.length === 0 && hideOnBoat && toolOk,
        `png=${pngOk} manifest=${mfOk} · 动作 ${acts.length} 缺 [${missAct.join(',')}] · 骑乘类伪姿态 [${fakePose.join(',') || '无'}] · 船段隐藏=${hideOnBoat} · 拆帧工具=${toolOk}`]);
    }
    // ⑦ 产物镜像（同 A17⑥ 教训：src 改了没出件 = 假绿）
    {
      const featDefs = [
        ['⑦a route 模式入口', /start\(.route.\)|m === 'route'|mode === 'route'/],
        ['⑦b 越肩 rig', /LAYOUT\.route/],
        ['⑦c 百科名牌', /landmarkPlate/],
        ['⑦d 纸娃娃贴图', /sprites\/liukan/],
      ];
      const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
      subs.push(['⑦', '四项特征全部出现在产物 web/index.html', html.length > 0 && miss.length === 0,
        `分母 4 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
    }
  }
  for (const [n, name, ok, detail] of subs) console.log(`${ok ? '  ✓' : '  ✗'} A18·${n} ${name} —— ${detail}`);
  T('A18', '示范旅游线路（M-12：route 模式 + 越肩 + 纸娃娃 + 百科名牌）', subs.length === 7 && subs.every(s => s[2]),
    `${subs.filter(s => s[2]).length}/7 项通过 · 分母 7`);
}

// ── A19 UI 折叠与表现层开关（2026-11-29 改版清单 #2/#3/#4/#5 · 判据先行：本条先红后绿）──
// 判据源：LAYOUT.ui.topbar（src/world.js 布局真源，经 build_data 镜像进 data 的 layout.ui）
//        + web/template.html（顶栏结构锚点）+ src/ui.js（动态按钮/菜单/常驻一行）
//        + src/camera.js 与 src/world.js（移动方式同源、连线开关只写 .visible）
//        + web/sprites/liukan.png（图集切头缺陷的像素签名）。
// 红灯依据（main 基线实测）：layout 无 ui 字段、模板无 #dataMenu 锚点、连线开关 0 处、
//   移动方式无分支、idle 12 格顶行 126–130 个不透明像素（整行平切＝头被裁）→ ①–⑥ 全红。
// 纪律：一行判据按布局参数估算（字数×字号 + 内边距 + 间距 + 侧衬），不写死像素结果；每条打印分母与实测。
{
  const L = D.layout || {};
  const U = L.ui && L.ui.topbar ? L.ui.topbar : null;
  const R19 = L.route || {};
  const tmpl = exists('web/template.html') ? read('web/template.html') : '';
  const uiSrc = exists('src/ui.js') ? read('src/ui.js') : '';
  const worldSrc = exists('src/world.js') ? read('src/world.js') : '';
  const camA19 = exists('src/camera.js') ? read('src/camera.js') : '';
  const subs = []; // [编号, 名称, ok, detail]

  // ① 顶栏折叠钮「结构在位 + 宽度估算」——11-30 F-7 纠偏：旧版本条断言写的是「排成一行」，但它只按
  //    布局参数估算（字数×字号+内边距+间距），量不到真实渲染矩形。400px 真机实证（本轮截图 + playwright 量测）：
  //    估算 347 ≤420 绿，实际钮组渲染宽到 385.6（min-width 44、边框、CJK 字宽、gap 8≠参数 4 均未入算），
  //    出现纵向滚动条后内容宽 ≈383 → 「重看演示」实际掉到第二行而本条仍绿 —— 这是假绿灯。
  //    处置：本条降级为「结构性估算」，detail 明写它不能证明什么；「单行」的达成证据 = selftest T18·①
  //    （浏览器内 getBoundingClientRect 真矩形：top 聚类行数==1 + 矩形不相交）+ 400/1440 真机截图（发货门）。
  if (!U || !Array.isArray(U.foldButtons) || !U.foldButtons.length) {
    subs.push(['①', '顶栏折叠钮结构在位 + 宽度估算【结构性估算·非单行达成证据】', false,
      'data/world-data.json 的 layout 缺 ui.topbar（分母 1，命中 0）——先在 src/world.js 的 LAYOUT 加 ui 块并跑 build_data']);
  } else {
    const rows = U.foldButtons.map(b => {
      const inTmpl = tmpl.includes('id="' + b.id + '"') || tmpl.includes("id='" + b.id + "'");
      const inUi = uiSrc.includes("'" + b.id + "'") || uiSrc.includes('"' + b.id + '"');
      const labelOk = tmpl.includes('>' + b.label + '<') || uiSrc.includes("'" + b.label + "'") || uiSrc.includes('`' + b.label + '`');
      return { id: b.id, w: b.label.length * U.fontPx + 2 * U.padX, ok: (inTmpl || inUi) && labelOk };
    });
    const est = rows.reduce((s, r) => s + r.w, 0) + U.gap * (rows.length - 1) + 2 * U.sidePad;
    const misplaced = rows.filter(r => !r.ok).map(r => r.id);
    subs.push(['①', '顶栏折叠钮结构在位 + 宽度估算【结构性估算·非单行达成证据】', est <= U.viewportMin && misplaced.length === 0,
      `本条只证明：5 钮在位、文案与 LAYOUT 一致、按参数估算的宽度预算 ≤ 视口下限。不能证明真实渲染排成一行（字宽/边框/min-width/滚动条不入算）。分母 ${rows.length} 钮（${rows.map(r => `${r.id}=${Math.round(r.w)}`).join(' ')}）· 估算总宽 ${Math.round(est)}（=字数×${U.fontPx} + 2×${U.padX} + 间距${U.gap}×${rows.length - 1} + 侧衬2×${U.sidePad}）· 视口下限 ${U.viewportMin} · 单行达成证据=主.js selftest T18·① 真矩形 + 真机截图${misplaced.length ? ` · 未在位/文案不符：${misplaced.join(',')}` : ''}`]);
  }

  // ② 顶栏结构：srcBadge / statBadge / KPI 列（#hud）全部收进 #dataMenu 折叠菜单，顶栏不再有常驻 badge/hud
  {
    const ms = tmpl.indexOf('<!--A19:menu:start-->'), me = tmpl.indexOf('<!--A19:menu:end-->');
    const inside = ms >= 0 && me > ms ? tmpl.slice(ms, me) : '';
    const need = ['srcBadge', 'statBadge', 'id="hud"', 'btnData'];
    const missIn = need.filter(k => !inside.includes(k));
    const ts = tmpl.indexOf('<!--A19:top:start-->'), te = tmpl.indexOf('<!--A19:top:end-->');
    const topBlock = ts >= 0 && te > ts ? tmpl.slice(ts, te) : '';
    const outsideMenu = ts >= 0 && te > ts ? topBlock.slice(0, Math.max(0, ms - ts)) + (me > ms ? topBlock.slice(me - ts) : '') : '';
    const stray = ['srcBadge', 'statBadge', 'class="hud"'].filter(k => outsideMenu.includes(k));
    subs.push(['②', '数据徽章与 KPI 列收进 #dataMenu，顶栏不再有常驻 badge/hud（锚点结构）',
      ms >= 0 && me > ms && missIn.length === 0 && ts >= 0 && te > ts && stray.length === 0,
      `锚点 menu=${ms >= 0 && me > ms} top=${ts >= 0 && te > ts} · 分母 4 项 · 菜单内缺 ${missIn.length}${missIn.length ? '：' + missIn.join(',') : ''} · 菜单外顶栏残留 ${stray.length}${stray.length ? '：' + stray.join(',') : ''}`]);
  }

  // ③ 移动方式（施工单E·E-4 12-01 起按 LAYOUT.ui.moves 现算，「泛舟第一视角」退役后名单不写死）：
  //   route 机同一 _step/tick 驱动、传送有 ≤1.2s 到位预算、UI 有选择器、camera.js 不残留 glide 死分支
  {
    const MOVE_KEYS19 = Object.keys((L.ui || {}).moves || {});
    const hasMoves = MOVE_KEYS19.filter(m => new RegExp("'" + m + "'").test(camA19));
    const glideDead = !/['"]glide['"]/.test(camA19);   // E-4：glide 相位与 rigEnter('glide') 已删，源码再出现=死代码复活
    const optsSig = /start\s*\(m,\s*opts\)|function\s+start\s*\(m[^)]*opts/.test(camA19) && /opts\s*&&\s*opts\.move|opts\?\.move/.test(camA19);
    const jump = /function\s+jumpTo\b/.test(camA19) && /jumpTo[^\n]*tour|jumpTo/.test(camA19);
    const tp = R19.teleport;
    const tpOk = !!tp && Number.isFinite(tp.secs) && tp.secs > 0 && tp.secs <= 1.2;
    const uiPick = /data-move/.test(uiSrc) && /start\('route',\s*\{/.test(uiSrc);
    const noSecondPath = !/setInterval\([^,]*,\s*[\d.]+\)\s*;?\s*\/\/.*teleport/i.test(camA19);
    subs.push(['③', '移动方式分支（moves 真源现算）走同一 tour 状态机、teleport 到位预算 ≤1.2s、路线面板有选择器、glide 死代码绝迹',
      MOVE_KEYS19.length >= 2 && hasMoves.length === MOVE_KEYS19.length && !MOVE_KEYS19.includes('boat') && glideDead && optsSig && jump && tpOk && uiPick && noSecondPath,
      `moves 键 ${MOVE_KEYS19.length}（${MOVE_KEYS19.join('/') || '缺'}）· camera 命中 ${hasMoves.length}/${MOVE_KEYS19.length} · glide残留=${!glideDead} · start(m,opts)=${optsSig} · jumpTo=${jump} · route.teleport=${tp ? JSON.stringify(tp) : '缺'}（阈 secs≤1.2）· UI data-move+start('route',{=${uiPick}`]);
  }

  // ④ 连线开关（表现层纪律：只切 Group.visible，不碰材质/计数/计算）
  {
    const fnM = worldSrc.match(/setWorldLinks\s*=\s*(?:on\s*=>|\(\s*on\s*\)\s*=>|\bfunction[\s\S]{0,200}?\{)([\s\S]{0,240}?)(?:;\s*\n|\n\s*worldLinkCount)/);
    const body = fnM ? fnM[1] : '';
    const onlyVisible = !!fnM && /\.visible\s*=/.test(body) && !/material|color|opacity|count|length\s*=/i.test(body);
    const wired = /toggle\(\s*settingsBody\s*,\s*'连线'\s*,\s*false/.test(uiSrc) && /setWorldLinks/.test(uiSrc);   // 环绕视角迁主控后 toggle 收 container 参数（同账同步判据形态，接线语义不变）
    const defaultOff = /let\s+worldLinksOn\s*=\s*false/.test(worldSrc) && !/let\s+worldLinksOn\s*=\s*true/.test(worldSrc);
    subs.push(['④', '连线开关：默认关（12-05 队长真机令）、ui.js 接线 world-controls、world.js 实现只写 .visible（不影响任何判据）',
      onlyVisible && wired && defaultOff,
      `setWorldLinks 函数体在位=${!!fnM} 只写 visible=${onlyVisible} · ui.js toggle(settingsBody,'连线',false)=${wired} · 默认关=${defaultOff}`]);
  }

  // ⑤ 可核查性一行（11-29 折中裁定）：折叠后仍有一处极简文字，由单一常量控制全隐
  {
    const constOk = /const\s+PROVENANCE_LINE\s*=\s*true/.test(uiSrc);
    const gated = /if\s*\(\s*!?\s*PROVENANCE_LINE\s*\)|&&\s*PROVENANCE_LINE|PROVENANCE_LINE\s*\)&&/.test(uiSrc);
    const lineText = /已核对/.test(uiSrc) && /(provenance-hud|foldBrief)/.test(uiSrc);
    const noHardTally = !/已核对\s*\d+\s*\//.test(uiSrc); // 数字必须来自 DATA，不得写死
    subs.push(['⑤', '折叠后可核查性仍留一行极简文字（常量 PROVENANCE_LINE 控制，数字取 DATA 不写死）',
      constOk && gated && lineText && noHardTally,
      `常量=${constOk} · 受常量控制=${gated} · 一行文字在位=${lineText} · 无写死计数=${noHardTally}`]);
  }

  // ⑥ 图集切头签名：每个 cell 顶行不透明像素 < cell 宽 1/3（idle 基线实测 126–130/160＝整行平切＝头被裁）
  {
    let sig = null;
    try {
      const mfJ = JSON.parse(read('web/sprites/liukan.json'));
      const { w: AW, h: AH, cell } = mfJ.atlas;
      const png = fs.readFileSync('web/sprites/liukan.png');
      // 手工解 PNG（构建器逐行 filter 编码，可能带滤波：实现 0–4 全型 unfilter）
      let o = 8, W = 0, H = 0, dict = [];
      while (o < png.length) {
        const len = png.readUInt32BE(o), type = png.toString('ascii', o + 4, o + 8);
        if (type === 'IHDR') { W = png.readUInt32BE(o + 8); H = png.readUInt32BE(o + 12); }
        if (type === 'IDAT') dict.push(png.subarray(o + 8, o + 8 + len));
        if (type === 'IEND') break;
        o += 12 + len;
      }
      const raw = zlib.inflateSync(Buffer.concat(dict));
      const px = Buffer.alloc(W * H * 4);
      const stride = W * 4;
      const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
      for (let y = 0; y < H; y++) {
        const ft = raw[y * (stride + 1)];
        const row = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
        const cur = px.subarray(y * stride, (y + 1) * stride);
        const prev = y ? px.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
        for (let i = 0; i < stride; i++) {
          const a = i >= 4 ? cur[i - 4] : 0, b = prev[i], c = i >= 4 ? prev[i - 4] : 0;
          cur[i] = (row[i] + (ft === 1 ? a : ft === 2 ? b : ft === 3 ? (a + b) >> 1 : ft === 4 ? paeth(a, b, c) : 0)) & 255;
        }
      }
      let worst = 0, worstCell = '', cells = 0, bad = 0;
      for (const [k, act] of Object.entries(mfJ.actions || {})) {
        for (const [x, y] of act.frames) {
          cells++;
          let top = 0;
          for (let cx = 0; cx < cell; cx++) if (px[((y) * W + x + cx) * 4 + 3] > 8) top++;
          if (top > worst) { worst = top; worstCell = `${k}@(${x},${y})`; }
          if (top > cell / 3) bad++;
        }
      }
      sig = { cells, bad, worst, worstCell };
    } catch (e) { sig = { err: e.message }; }
    const ok = sig && !sig.err && sig.cells > 0 && sig.bad === 0;
    subs.push(['⑥', '纸娃娃图集无「整行平切」签名（每格顶行不透明像素 < cell/3，根治头被裁）', ok,
      sig && !sig.err
        ? `分母 ${sig.cells} 格 · 越线 ${sig.bad} · 最坏顶行不透明 ${sig.worst}（阈 <${Math.round((JSON.parse(read('web/sprites/liukan.json')).atlas.cell) / 3)}）@ ${sig.worstCell}`
        : `图集不可读（分母 0，命中 0）：${sig ? sig.err : '无文件'}`]);
  }

  // ⑦ 产物镜像（同 A17⑥/A18⑦ 纪律：src 改了没出件 = 假绿）
  {
    const featDefs = [
      ['⑦a 数据与出处菜单', /id="btnDataMenu"/],
      ['⑦b 菜单容器', /id="dataMenu"/],
      ['⑦c 连线开关', /toggle\(\s*settingsBody\s*,\s*'连线',\s*false/],
      ['⑦d 传送分支', /'teleport'/],
      ['⑦e 移动方式选择器', /data-move/],
      ['⑦f 可核查性常量', /PROVENANCE_LINE/],
    ];
    const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs.push(['⑦', '六项特征全部出现在产物 web/index.html', html.length > 0 && miss.length === 0,
      `分母 6 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  for (const [n, name, ok, detail] of subs) console.log(`${ok ? '  ✓' : '  ✗'} A19·${n} ${name} —— ${detail}`);
  T('A19', 'UI 折叠与表现层开关（M-13：折叠单行 + 数据菜单 + 连线开关 + 移动方式（E-4 现算） + 图集切头）',
    subs.length === 7 && subs.every(s => s[2]),
    `${subs.filter(s => s[2]).length}/7 项通过 · 分母 7`);
}

// ── A20 可玩性优先（M-14 · 2026-11-30「陌生人第一次打开能试玩到底」四条）──
// 判据源：web/template.html（引导卡结构）+ src/ui.js（✕ 关闭·持久化·重看演示再开）
//        + src/ui.css（自适应高度/避让控件）+ data layout.assets·route.settle（LAYOUT 真源，同 A16 纪律）
//        + src/world.js（按需加载 + 可见降级提示）+ src/camera.js（到站先停稳再讲解）。
// 先红后绿：本条为「判据先行」红灯（main 基线实测：卡片无 ✕、≤520px 固定 max-height:132px 截断、
//   8 件 GLB 页面加载即全量并发 fetch、失败只有 console.warn、dwell 进站即讲解）。
// 纪律：每条打印分母与实测；行为级验证（连开关 5 次不卡死、关后不回归、404 出提示、讲解时相机角速度）在真机脚本做。
{
  const tmplA20 = exists('web/template.html') ? read('web/template.html') : '';
  const uiA20 = exists('src/ui.js') ? read('src/ui.js') : '';
  const cssA20 = exists('src/ui.css') ? read('src/ui.css') : '';
  const worldA20 = exists('src/world.js') ? read('src/world.js') : '';
  const camA20 = exists('src/camera.js') ? read('src/camera.js') : '';
  const mainA20 = exists('src/main.js') ? read('src/main.js') : '';
  const L20 = D.layout || {};
  const subs = []; // [编号, 名称, ok, detail]

  // ① 引导卡有可见且可达的 ✕（模板真源 + 产物镜像双查，防「改了源码没出件」）
  {
    const card = (tmplA20.match(/<div class="darkhint"[\s\S]*?<\/div>/) || [''])[0];
    const hasX = /id="hintClose"/.test(card) && /aria-label="[^"]*关闭/.test(card) && /✕/.test(card);
    const inArt = /id="hintClose"/.test(html);
    subs.push(['①', '引导卡含可见可达的 ✕ 关闭控件（aria-label + 模板与产物同时在位）', hasX && inArt,
      `分母 2 · 模板卡片区 ${card.length} 字符：hintClose=${/id="hintClose"/.test(card)} aria-label=${/aria-label="[^"]*关闭/.test(card)} ✕=${/✕/.test(card)} · 产物镜像=${inArt}`]);
  }
  // ② 关闭后不自动回归（持久化标记 + refreshUI 受标记控制），且「重看演示」可再打开
  {
    const persist = /inkkeep\.darkhint\.v1/.test(uiA20) && /setItem\(\s*HINT_KEY/.test(uiA20);
    const gated = /\$\('#darkHint'\)\.classList\.toggle\(\s*'show'\s*,[^)]*hintDismissed/.test(uiA20);
    const replayOpens = /hintDismissed\s*\(\s*(false|0)|setHintDismissed\(\s*false|dismissed\s*:\s*false/.test(uiA20);
    subs.push(['②', '✕ 关闭持久化：refreshUI 受 hintDismissed 控制不自动回归；「重看演示」可再打开', persist && gated && replayOpens,
      `分母 3 · 持久化键=${persist} · toggle 受控=${gated} · 重看演示复位=${replayOpens}`]);
  }
  // ③ 卡片不被裁切：show 态为纵向 flex、正文区可滚动、限高用 vh 自适应用；旧 ≤520px 固定 132px 截断规则必须移除
  {
    const flex = /\.darkhint\.show\{[^}]*display\s*:\s*flex/.test(cssA20);
    const scroll = /\.dh-body\s*\{[^}]*overflow(-y)?\s*:\s*auto/.test(cssA20);
    const capped = /\.darkhint\s*\{[^}]*max-height/.test(cssA20) || /\.dh-body\s*\{[^}]*flex\s*:\s*1/.test(cssA20);
    const oldClip = /\.darkhint\s*\{[^}]*max-height\s*:\s*132px/.test(cssA20);
    const clearsBar = (cssA20.match(/\.darkhint\s*\{[^}]*bottom\s*:\s*(\d+)px/g) || []).map(s => Number(s.match(/bottom\s*:\s*(\d+)/)[1]));
    // 底边必须让开 .world-controls（基准 bottom 77px + 钮行 ≈ 44px）：主卡片基准位 ≥130
    const avoid = clearsBar.length > 0 && Math.max(...clearsBar) >= 130 ? true : clearsBar.some(b => b >= 130);
    subs.push(['③', '引导卡自适应不裁切：show=flex 纵排 · 正文区 overflow:auto · 有 max-height · 旧 132px 硬截断已移除 · 底边让开场景控制条', flex && scroll && capped && !oldClip && avoid,
      `分母 5 · flex=${flex} scroll=${scroll} capped=${capped} 旧截断残留=${oldClip} 让位(bottom 实测 [${clearsBar.join(',')}]，需有 ≥130)`]);
  }
  // ④ 模型按需加载：LAYOUT.assets.eager 是首屏白名单（1 ≤ 件数 < 殿堂数），world.js 按名单分流，未入名单进队列
  {
    const A = L20.assets;
    const eagerOk = !!A && Array.isArray(A.eager) && A.eager.length >= 1 && A.eager.length < (D.buildings || []).length;
    const gated = /LAYOUT\.assets\.eager\.includes\(\s*modelName\s*\)/.test(worldA20);
    const queued = /modelQueue\.push/.test(worldA20) && /ensureHallModel\s*=\s*bid\s*=>/.test(worldA20);
    const hooked = /ensureHallModel\(\s*(bid|bid\s*\)|b\.id)/.test(uiA20) && /ensureHallModel\(/.test(camA20);
    subs.push(['④', `按需加载：eager 白名单 ${A && A.eager ? A.eager.length : 0}/${(D.buildings || []).length} 件（必须 <总数）、world 按名单 fetch、其余进队列、开殿/到站触发`,
      eagerOk && gated && queued && hooked,
      `分母 4 · eager=${A ? JSON.stringify(A.eager) : '缺'}（需 1≤n<${(D.buildings || []).length}）· 名单分流=${gated} · 队列+ensureHallModel=${queued} · ui/camera 接线=${hooked}`]);
  }
  // ⑤ 降级提示：GLB 取不到时界面必须「说话」（可见节点 + 回退文案），不许静默留白；程序化形体保留
  {
    const notice = /assetEl\.id\s*=\s*['"]assetStatus['"]|#assetStatus/.test(worldA20) || /['"]assetStatus['"]/.test(worldA20);;
    const says = /已回退/.test(worldA20) && /aria-live/.test(worldA20);
    const keepsFallback = /\.catch\([\s\S]{0,400}?g\.remove\(\s*body/.test(worldA20) === false; // 失败分支不得移除程序化形体
    const inArt = /assetStatus/.test(html) && /已回退/.test(html);
    subs.push(['⑤', '降级提示路径：失败可见（assetStatus + aria-live + 「已回退」文案）· 失败分支不移除程序化形体 · 产物镜像',
      notice && says && keepsFallback && inArt,
      `分母 4 · 提示节点=${notice} · 可读文案=${says} · 保留回退形体=${keepsFallback} · 产物镜像=${inArt}`]);
  }
  // ⑥ 到站先停稳再开口：dwell 进站不再直接讲解；讲解由 routeTick 的 settle 闸放行（读 LAYOUT.route.settle），
  //    闸条件 = 站内驻留 ≥ secs 且 rig 连续 frames 帧相机角速度 ≤ eps（角速度由 rigUpdate 实测写入 rig.camAngVel，
  //    经 inkkeep.rigInfo 可观测）；讲解与名牌都由同一个放行点触发，_step 与 rAF 同源。
  {
    const S = (L20.route || {}).settle;
    const secsOk = !!S && Number(S.secs) > 0 && Number(S.eps) > 0 && Number(S.frames) >= 1;
    const enterNoNarrate = (() => {
      const m = camA20.match(/function\s+enterPhase[\s\S]*?\n  \}/);
      return !!m && !/narrateRoute\(/.test(m[0]) && !/showLandmarkPlate\(/.test(m[0]);
    })();
    const gated = /RT\.settle\.secs/.test(camA20) && /rig\.camAngVel/.test(camA20) && /rt\.narrated\s*=\s*true/.test(camA20) && /narrateRoute\(/.test(camA20);
    const observed = /camAngVel/.test(mainA20);
    subs.push(['⑥', '到站先停稳：enterPhase 不再直接讲解/出名牌 · routeTick 内 settle 闸（secs+eps+frames 读 LAYOUT）· rigInfo 暴露 camAngVel',
      secsOk && enterNoNarrate && gated && observed,
      `分母 4 · settle=${S ? JSON.stringify(S) : '缺'}（需 secs>0 eps>0 frames≥1）· 进站不直讲=${enterNoNarrate} · 闸在 routeTick=${gated} · 可观测出口=${observed}`]);
  }
  for (const [n, name, ok, detail] of subs) console.log(`${ok ? '  ✓' : '  ✗'} A20·${n} ${name} —— ${detail}`);
  T('A20', '可玩性优先（M-14：引导卡可关不回归 + 模型按需加载带降级提示 + 到站先停稳再讲解）',
    subs.length === 6 && subs.every(s => s[2]),
    `${subs.filter(s => s[2]).length}/6 项通过 · 分母 6`);
}

// ── A21 F-1 线路站点顺序列表（11-30 负责人实测：面板此前无站点列表，用户不知线路经过哪几站、无法点站直达）──
// 判据源：src/ui.js 的 renderStopList 函数体（[A21:stops] 锚点提取后在 vm 里真跑，条目数由 layout.route.order
//        现算，不许写死 8）+ src/camera.js 的 tour IIFE（与 A18③ 同一区间提取纪律——jumpTo/_step 驱动的是
//        线上同一台状态机，不为测试另写路径）+ 产物镜像。
// 先红后绿：本条为「判据先行」红灯（main 基线无站点列表：锚点缺失 ①②⑤⑥ 红；boat 线路下点名跳转被
//   jumpTo 的 teleport 专属闸拒回 false → ③④ 红）。
// 纪律：每条打印分母与实测；到位预算用 _step 的固定 dt=0.25 数步数断言（读 LAYOUT.route.teleport），不用墙钟计时。
{
  const uiA21 = exists('src/ui.js') ? read('src/ui.js') : '';
  const camA21 = exists('src/camera.js') ? read('src/camera.js') : '';
  const R21 = (D.layout || {}).route;
  const bs21 = D.buildings || [];
  const subs = []; // [编号, 名称, ok, detail]
  const s0 = uiA21.indexOf('/*A21:stops:start*/'), s1 = uiA21.indexOf('/*A21:stops:end*/');
  const fnSrc = s0 >= 0 && s1 > s0 ? uiA21.slice(s0, s1) : '';

  // ①/② renderStopList 在 vm 里真跑：条目数 == route.order 长度（现算）；每个 data-stop 映射真实 buildingId 且用殿堂中文名
  let stopHtml = '', stopProg = '';
  if (!R21 || !Array.isArray(R21.order)) {
    subs.push(['①', '面板站点条目数 == LAYOUT.route.order 长度（现算）', false, 'layout 缺 route.order（分母 0，命中 0）——先跑 node build_data.mjs']);
    subs.push(['②', '每个站点条目映射真实 buildingId 且标签取 DATA.buildings.label', false, '前置缺失']);
  } else if (!fnSrc) {
    subs.push(['①', '面板站点条目数 == LAYOUT.route.order 长度（现算）', false,
      `src/ui.js 缺 [A21:stops] 锚点渲染函数（分母 ${R21.order.length} 站，命中 0）`]);
    subs.push(['②', '每个站点条目映射真实 buildingId 且标签取 DATA.buildings.label', false, '前置缺失（分母 0，命中 0）']);
  } else {
    try {
      const probe = fnSrc + `
        ;const host = { _h: '', set innerHTML(v) { this._h = v }, get innerHTML() { return this._h } };
         const prog = { _t: '', set textContent(v) { this._t = String(v) }, get textContent() { return this._t } };
         renderStopList(host, prog, 2);
         JSON.stringify({ html: host._h, prog: prog._t });`;
      const out = vm.runInContext(probe, vm.createContext({ LAYOUT: { route: R21 }, DATA: D }), { timeout: 5000 });
      const res = JSON.parse(out);
      stopHtml = res.html; stopProg = res.prog;
      const n = (String(stopHtml).match(/data-stop="/g) || []).length;
      subs.push(['①', '面板站点条目数 == LAYOUT.route.order 长度（现算）', n === R21.order.length && n > 0,
        `分母 ${R21.order.length} 站（layout.route.order 现算，未写死）· 渲染条目 ${n} · 进度行示例「${stopProg}」`]);
      const stopIds = [...String(stopHtml).matchAll(/data-stop="([^"]+)"/g)].map(m => m[1]);
      const unknown = stopIds.filter(id => !bs21.some(b => b.id === id));
      const labelMiss = stopIds.filter(id => { const b = bs21.find(x => x.id === id); return !b || !String(stopHtml).includes(b.label); });
      subs.push(['②', '每个站点条目映射真实 buildingId 且标签取 DATA.buildings.label',
        stopIds.length === R21.order.length && unknown.length === 0 && labelMiss.length === 0,
        `分母 ${stopIds.length} 条目 · 不在殿堂表 ${unknown.length}${unknown.length ? '：' + unknown.join(',') : ''} · 缺中文名 ${labelMiss.length}${labelMiss.length ? '：' + labelMiss.join(',') : ''} · 顺序=[${stopIds.join(',')}]`]);
    } catch (e) {
      subs.push(['①', '面板站点条目数 == LAYOUT.route.order 长度（现算）', false, `renderStopList 运行抛错（分母 ${R21.order.length}，命中 0）：${e.message}`]);
      subs.push(['②', '每个站点条目映射真实 buildingId 且标签取 DATA.buildings.label', false, '前置缺失（render 不可跑）']);
    }
  }

  // ③/④ tour 真状态机：非传送线路（boat）中点第 k 站 = 传送相位接管不结束导览；到位步数×dt ≤ teleport 预算
  const t0 = camA21.indexOf('const tour = (() => {');
  const t1 = t0 >= 0 ? camA21.indexOf('})();', t0) : -1;
  const tourSrc = t0 >= 0 && t1 > t0 ? camA21.slice(t0, t1 + 5) + '\n;tour' : '';
  if (!R21 || !tourSrc) {
    subs.push(['③', '导览中点第 k 站 = 传送接管（mode 仍 route、station==k、线路继续）', false, 'tour IIFE 或 layout.route 不可提取（分母 1，命中 0）']);
    subs.push(['④', '到位预算：teleport.secs ≤ 1.2 且 _step 数步 ×0.25s ≤ 预算（非墙钟）', false, '前置缺失']);
  } else {
    const units21 = bs21.flatMap(b => (b.items || []).map(it => ({ id: it.id, buildingId: b.id, kind: it.kind, method: it.method })));
    const byId21 = Object.fromEntries(units21.map(u => [u.id, u]));
    const rigBox = { camAngVel: 0, mode: 'orbit' };
    const ctxT = {
      LAYOUT: { route: R21, bridge: D.layout.bridge }, DATA: D, UNITS: units21, byId: byId21,
      getUnit: () => ({ mastery: 0 }), isDue: () => false, METHODS: {}, state: {}, signals: [],
      ok3d: false, groups: [], toasts: [],
      toast: tmsg => { ctxT.toasts.push(tmsg); },
      standPoint: bid => { const b = bs21.find(x => x.id === bid); return b ? [b.pos[0], b.pos[2] + 2.2] : [0, 0]; },
      bridgeEnds: i => { const f = (D.layout.bridge || {}).fixed?.[i] || [0, 0, 0]; return [[f[0], f[1]], [f[0], f[1]]]; },
      placeAvatar: (x, z) => { ctxT.lastAvatar = [x, z]; }, lastAvatar: null,
      avatarVisible: () => {}, setAvatarAction: () => {}, rigEnter: m => { rigBox.mode = m; }, rig: rigBox,
      boat: { userData: {}, position: { x: 0, z: 0 } }, boatT: null,
      riverCourse: { getPointAt: t => ({ x: 0, z: t * 10 }) },
      THREE: { MathUtils: { lerp: (a, b, t) => a + (b - a) * t } },
      setInterval: () => 0, clearInterval: () => {}, sailTo: () => {},
      ensureHallModel: () => {}, hideLandmarkPlate: () => {}, showLandmarkPlate: () => {},
    };
    let tour21 = null, runErr = '';
    try { tour21 = vm.runInContext(tourSrc, vm.createContext(ctxT), { timeout: 5000 }); } catch (e) { runErr = e.message; }
    if (!tour21) {
      subs.push(['③', '导览中点第 k 站 = 传送接管（mode 仍 route、station==k、线路继续）', false, `tour 提取件不可运行（分母 1，命中 0）：${runErr}`]);
      subs.push(['④', '到位预算：teleport.secs ≤ 1.2 且 _step 数步 ×0.25s ≤ 预算（非墙钟）', false, '前置缺失']);
    } else {
      const k21 = Math.min(4, R21.order.length - 1);
      const bid21 = R21.order[k21];
      let jumped = false, sawJump = false, arrived = false, ticks = 0, stEnd = null, moveEnd = null;
      try {
        tour21.start('route', { move: 'shoulder' });        // E-4：boat 移动方式已退役——越肩（非传送）线路中点名 = 接管，必须走传送路径而不是把导览打断成空白
        jumped = tour21.jumpTo(bid21, { teleport: true });
        while (tour21.state.mode === 'route' && ticks++ < 24) {
          const st = tour21.state;
          if (st.phase === 'jump') sawJump = true;
          else if (sawJump && st.phase === 'dwell') { arrived = true; break; }
          tour21._step();
        }
        stEnd = tour21.state;
        moveEnd = tour21.move;                              // 必须在 stop() 前取：move 只在 route 模式可见
        tour21.stop();
      } catch (e) { runErr = e.message; }
      const ok3 = jumped === true && sawJump && arrived && stEnd && stEnd.mode === 'route' && stEnd.station === k21 && moveEnd === 'shoulder';
      subs.push(['③', '导览中点第 k 站 = 传送接管（出现 jump 相位、mode 仍 route、station==k、线路按原移动方式继续）', ok3,
        `分母 ${R21.order.length} 站 · 点越肩线路第 ${k21 + 1} 站（${bid21}，线路含 boat 过河段）· jumpTo=${jumped} · 见到 jump 相位=${sawJump} · 到达 dwell=${arrived} · 到位后 station=${stEnd ? stEnd.station : '—'} mode=${stEnd ? stEnd.mode : '—'} move=${moveEnd || '—'}（接管后线路未结束、移动方式保持）${runErr ? ' · 抛错：' + runErr : ''}`]);
      const tpB = R21.teleport;
      const steps = Math.max(0, ticks - 1);               // 观察到达那轮不计步（_step 已在其前推进）
      const ok4 = !!tpB && Number.isFinite(tpB.secs) && tpB.secs > 0 && tpB.secs <= 1.2 && arrived && steps * 0.25 <= tpB.secs + 0.25 + 1e-6;
      subs.push(['④', '到位预算：route.teleport.secs ≤ 1.2 且 _step 固定 dt 数步 ≤ 预算+1 步（同源 settle/budget 机制，不用墙钟）', ok4,
        `teleport.secs=${tpB ? tpB.secs : '缺'}（阈 ≤1.2）· 第 ${k21 + 1} 站到位用了 ${steps} 步 × 0.25s = ${(steps * 0.25).toFixed(2)}s（阈 ≤${tpB ? (tpB.secs + 0.25).toFixed(2) : '—'}）`]);
    }
  }

  // ⑤ 产物镜像（同 A17⑥/A18⑦/A19⑦ 纪律：src 改了没出件 = 假绿）
  {
    const featDefs = [
      ['⑤a 站点容器 #stopList', /id="stopList"/],
      ['⑤b 渲染函数 renderStopList', /function\s+renderStopList/],
      ['⑤c 小标题「线路站点」', /线路站点/],
      ['⑤d 进度出口 #stopProgress', /id="stopProgress"/],
      ['⑤e 点名接管调用', /jumpTo\(\s*bid\s*,\s*\{\s*teleport:\s*true\s*\}\s*\)/],
    ];
    const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs.push(['⑤', '五项特征全部出现在产物 web/index.html', html.length > 0 && miss.length === 0,
      `分母 5 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  // ⑥ 未起线可点（评委动作「从这里开始看」）：点击处理器必须先起线再点名，且进度随 tour.onState 同步
  {
    const region = fnSrc || uiA21;
    const clickSrc = (() => {
      const i = uiA21.indexOf('#stopList');
      return i >= 0 ? uiA21.slice(i, i + 1400) : '';
    })();
    const startsIfIdle = /tour\.state\.mode\s*!==\s*'route'/.test(clickSrc) && /tour\.start\(\s*'route'/.test(clickSrc);
    const stateSync = /tour\.onState\(/.test(clickSrc);
    const noHardOrder = !/['"]longtext['"]\s*,\s*['"]question['"]/.test(uiA21.slice(Math.max(0, s0 - 200), s1 >= 0 ? s1 : Math.min(uiA21.length, s0 + 2000)) || '');
    subs.push(['⑥', '未起线可点=先起线再点名（从这里开始看）· 进度经 tour.onState 同步 · 站序不硬编码',
      startsIfIdle && stateSync && noHardOrder,
      `分母 3 · 未起线起线再跳=${startsIfIdle} · onState 同步=${stateSync} · 无硬编码站名数组=${noHardOrder}`]);
  }
  for (const [n, name, ok, detail] of subs) console.log(`${ok ? '  ✓' : '  ✗'} A21·${n} ${name} —— ${detail}`);
  T('A21', '线路站点顺序列表（F-1：条目现算 + 真 id 映射 + 点名接管不结束导览 + ≤1.2s 到位预算 + 产物镜像）',
    subs.length === 6 && subs.every(s => s[2]),
    `${subs.filter(s => s[2]).length}/6 项通过 · 分母 6`);
}

// ── A22 F-8 控件级遮挡判据与互斥机制（11-30 负责人线上截图实证：400px 下引导卡 ✕ 与「去练第一条」
//   被「今日路线」面板压住 = 看得见点不到；F-3 的"无控件被遮"结论被事实推翻）。
// 达成证据不在本条：= selftest T19 在浏览器里量 getBoundingClientRect 真矩形 + elementFromPoint 可点命中
//   （先红后绿已跑：修复前 400px 红——✕×站6:pkm 相交 732px²、✕×站7 55px²、✕与主按钮均不可点；1440px 绿）。
// 本条只断言「检查存在 + 互斥机制在位 + 入口未删」（存在性，不是达成性——A19① 假绿灯教训：估算不得冒充证据）。
{
  const mainA22 = exists('src/main.js') ? read('src/main.js') : '';
  const uiA22 = exists('src/ui.js') ? read('src/ui.js') : '';
  const cssA22 = exists('src/ui.css') ? read('src/ui.css') : '';
  const O22 = (D.layout || {}).ui ? (D.layout.ui || {}).overlay : null;
  const subs = []; // [编号, 名称, ok, detail]
  // ① selftest 里有 T19，且它量真矩形（getBoundingClientRect）、判可点（elementFromPoint）、断言视口内（innerWidth/innerHeight）
  {
    const i19 = mainA22.indexOf("add('T19'");
    const region = i19 >= 0 ? mainA22.slice(Math.max(0, i19 - 3800), i19 + 1600) : '';
    const feats = [['getBoundingClientRect', /getBoundingClientRect/], ['elementFromPoint', /elementFromPoint/], ['视口界 innerWidth/innerHeight', /innerWidth[\s\S]{0,80}innerHeight|innerHeight[\s\S]{0,80}innerWidth/], ['相交面积现算', /Math\.max\(0,\s*Math\.min/]];
    const miss = i19 < 0 ? ['T19 本体'] : feats.filter(([, re]) => !re.test(region)).map(f => f[0]);
    subs.push(['①', 'selftest T19 存在且为真矩形判据（非布局估算）', miss.length === 0,
      `分母 ${1 + feats.length} 特征 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}（T19 起点 ${i19}）`]);
  }
  // ② ui.js 互斥同步函数在位（[A22:overlay] 锚点区间）：读 LAYOUT.ui.overlay、按两浮层共存判定条带、量真实矩形定位、resize 触发
  {
    const o0 = uiA22.indexOf('/*A22:overlay:start*/'), o1 = uiA22.indexOf('/*A22:overlay:end*/');
    const region = o0 >= 0 && o1 > o0 ? uiA22.slice(o0, o1) : '';
    const feats = [['syncOverlayExclusion 函数', /function\s+syncOverlayExclusion/], ['读 LAYOUT.ui.overlay', /LAYOUT\.ui\.overlay/], ['窄屏判定 narrowPx', /narrowPx/], ['引导卡在位判定', /classList\.contains\(\s*'show'\s*\)/], ['面板在场判定', /display\s*!==\s*'none'/], ['真实矩形定位', /getBoundingClientRect/], ['条带类 dh-strip', /dh-strip/], ['resize 接线', /addEventListener\(\s*'resize'\s*,\s*syncOverlayExclusion/]];
    const miss = feats.filter(([, re]) => !re.test(region)).map(f => f[0]);
    subs.push(['②', 'ui.js 窄屏浮层互斥同步在位（共存→引导卡收条带、面板顶到条带下方；不藏任一入口）', o0 >= 0 && miss.length === 0,
      `锚点=${o0 >= 0 && o1 > o0} · 分母 ${feats.length} 特征 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  // ③ 触发点接线：面板开合、✕ 关闭、refreshUI 三处都调用同步（漏一处=状态漂移后遮挡复发）
  {
    const calls = (uiA22.match(/syncOverlayExclusion\(\)/g) || []).length;
    const wired = /btnPlan[\s\S]{0,400}syncOverlayExclusion\(\)/.test(uiA22) && /hintClose[\s\S]{0,300}syncOverlayExclusion\(\)/.test(uiA22) && /darkHint'\)\.classList\.toggle[\s\S]{0,200}syncOverlayExclusion\(\)/.test(uiA22);
    subs.push(['③', '同步挂到 面板开合 / ✕ 关闭 / refreshUI 三个触发点', wired && calls >= 3,
      `分母 3 触发点 · 实测调用 ${calls} 处 · 三点接线=${wired}`]);
  }
  // ④ ui.css 条带外观规则 + LAYOUT.ui.overlay 镜像（判据源经 build_data 进数据集，同 A16 纪律）
  {
    const cssOk = /\.darkhint\.dh-strip\s*\{[^}]*flex-direction\s*:\s*row/.test(cssA22) && /\.darkhint\.dh-strip\s+\.dh-body\s*\{[^}]*display\s*:\s*none/.test(cssA22);
    const mirOk = !!O22 && Number(O22.narrowPx) > 0 && Number(O22.narrowPx) <= 760 && Number(O22.stripGap) >= 0 && Number(O22.planGap) >= 0 && Number(O22.bottomReserve) >= 0;
    subs.push(['④', 'ui.css 条带规则在位 + LAYOUT.ui.overlay 经 build_data 镜像进数据集', cssOk && mirOk,
      `css flex-row=${/flex-direction\s*:\s*row/.test(cssA22)} 正文收起=${/dh-strip\s+\.dh-body/.test(cssA22)} · overlay 镜像=${mirOk ? JSON.stringify(O22) : '缺（先跑 node build_data.mjs）'}`]);
  }
  // ⑤ 入口不减少（负责人红线）：今日路线/数据出处/起线/站点列表/引导卡 ✕ 与主按钮全部仍在模板里
  {
    const tmplA22 = exists('web/template.html') ? read('web/template.html') : '';
    const need = [['今日路线按钮', 'id="btnPlan"'], ['数据出处按钮', 'id="btnDataMenu"'], ['完整出处面板', 'id="btnData"'], ['站点1起线入口', 'data-start-entry'], ['站点列表容器', 'id="stopList"'], ['引导卡 ✕', 'id="hintClose"'], ['引导卡主按钮', 'id="hintGo"']];   // 施工单F·F-5：「起线按钮」项改挂站点 1 台账标记——入口没减少，只是起线动作并入首站（A26·⑧⑩/T25 对账）
    const miss = need.filter(([, sel]) => !tmplA22.includes(sel)).map(f => f[0]);
    subs.push(['⑤', '解决遮挡不以藏入口为代价：七个既有入口全部在位', need.length === 7 && miss.length === 0,
      `分母 ${need.length} 入口 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  // ⑥ 产物镜像（同 A17⑥/A18⑦/A19⑦/A21⑤ 纪律：src 改了没出件 = 假绿）
  {
    const featDefs = [
      ['⑥a T19 判据', /add\('T19'/],
      ['⑥b 互斥同步函数', /function\s+syncOverlayExclusion/],
      ['⑥c 条带样式', /\.darkhint\.dh-strip/],
      ['⑥d overlay 常量镜像', /"overlay":\s*\{/],
    ];
    const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs.push(['⑥', '四项特征全部出现在产物 web/index.html', html.length > 0 && miss.length === 0,
      `分母 4 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  for (const [n, name, ok, detail] of subs) console.log(`${ok ? '  ✓' : '  ✗'} A22·${n} ${name} —— ${detail}`);
  T('A22', '浮层控件遮挡判据与互斥机制（F-8：T19 真矩形检查存在 + 窄屏条带互斥 + 入口不减少；达成与否以浏览器 T19 为准）',
    subs.length === 6 && subs.every(s => s[2]),
    `${subs.filter(s => s[2]).length}/6 项通过 · 分母 6`);
}

// ── A23 游览手感新闸（施工单 T-1…T-6 · 2026-11-30 · 判据先行：先红后绿）──
// G1 沿路 / G2 不穿旁殿 / G3 站序现算 / G4 相机在桥上 / G5 Y 连续 / T-3 树净距 / T-2③ 桥拱同式 /
// T-4·T-5 输入与提示条静态 / T-7 泛舟命名 / T-6 传送到位预算。
// 纪律：全部读 LAYOUT 现算（build_data 镜像），不硬编码站名数组；每条打印分母与实测（含最差坐标）。
// rig 回放从 src/camera.js 提取真实 rigEnter/rigUpdate 文本在 vm 里跑（同 A21 提取纪律），不为测试另写相机。
{
  const L = D.layout || {};
  const R = L.route || {};
  const bs23 = D.buildings || [];
  const camSrc23 = exists('src/camera.js') ? read('src/camera.js') : '';
  const worldSrc23 = exists('src/world.js') ? read('src/world.js') : '';
  const uiSrc23 = exists('src/ui.js') ? read('src/ui.js') : '';
  const tmpl23 = exists('web/template.html') ? read('web/template.html') : '';
  const css23 = exists('src/ui.css') ? read('src/ui.css') : '';
  const smokeSelf = exists('scripts/smoke.mjs') ? read('scripts/smoke.mjs') : '';
  const mainSrc23 = exists('src/main.js') ? read('src/main.js') : '';
  const subs = []; // [编号, 名称, ok, detail]

  const SEG = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    let t = L2 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
  };
  const LINE = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, n = Math.hypot(dx, dz); return n ? Math.abs((px - ax) * dz - (pz - az) * dx) / n : Math.hypot(px - ax, pz - az); };
  const standOf = id => { const bb = bs23.find(x => x.id === id); if (!bb) return null; const d = [Math.sin(bb.rot || 0), Math.cos(bb.rot || 0)]; return [bb.pos[0] + d[0] * 2.2, bb.pos[2] + d[1] * 2.2]; };
  const endsOf = i => { const f = ((L.bridge || {}).fixed || [])[i]; if (!f) return null; const ex = Math.sin(f[2]) * L.bridge.half, ez = Math.cos(f[2]) * L.bridge.half; return [[f[0] + ex, f[1] + ez], [f[0] - ex, f[1] - ez]]; };
  const RP23 = ((L.river || {}).pts) || [];
  const polyDist23 = (pts, x, z) => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, SEG(x, z, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])); return pts.length === 1 ? Math.hypot(x - pts[0][0], z - pts[0][1]) : d; };
  // 折线等距采样（与 camera.js polyAt 行进同一几何，步长 0.25）
  const sampleLeg = (pts, step = 0.25) => {
    const out = [];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], ln = Math.hypot(dx, dz);
      const n = Math.max(1, Math.ceil(ln / step));
      for (let s = 0; s < n; s++) out.push([pts[i - 1][0] + dx * s / n, pts[i - 1][1] + dz * s / n, i - 1, s / n]);
      if (i === pts.length - 1) out.push([pts[i][0], pts[i][1], i - 1, 1]);
    }
    return out;
  };
  // 河道曲线（与 world.js 同一 three 实例，同 A16③ 复用仓内 vendor）
  let river23 = null;
  if (RP23.length > 1) {
    const { pathToFileURL } = await import('node:url');
    const THREE23 = await import(pathToFileURL(path.resolve('src/vendor/three.module.min.js')).href);
    river23 = new THREE23.CatmullRomCurve3(RP23.map(([x, z]) => new THREE23.Vector3(x, (L.river || {}).y || 0, z)));
  }
  // 与 camera.js buildPhases 同式（改动必须两处一起看）：travel → 折线段集合
  function legsOf() {
    const out = [];
    for (const tr of (R.travel || [])) {
      const A = standOf(tr.from), Bp = standOf(tr.to);
      if (!A || !Bp) { out.push({ tr, bad: '站点落位不可推导' }); continue; }
      if (tr.type === 'bridge') {
        const e = endsOf(tr.bridge);
        if (!e) { out.push({ tr, bad: 'bridge 索引越界' }); continue; }
        const via = tr.via || [], viaBack = tr.viaBack || [];
        const ref = via.length ? via[via.length - 1] : A;
        const near = Math.hypot(e[0][0] - ref[0], e[0][1] - ref[1]) <= Math.hypot(e[1][0] - ref[0], e[1][1] - ref[1]) ? 0 : 1;
        out.push({ tr, pts: [A, ...via, e[near], e[1 - near], ...viaBack, Bp], deck: [e[near], e[1 - near]] });
      } else if (tr.type === 'boat') {
        if (!river23 || !R.boat) { out.push({ tr, bad: '河道/boat 参数缺失' }); continue; }
        const d0 = river23.getPointAt(R.boat.tNear), d1 = river23.getPointAt(R.boat.tFar);
        out.push({ tr, pts: [A, ...(tr.via || []), [d0.x, d0.z]] });
        out.push({ tr, ride: true });
        out.push({ tr, pts: [[d1.x, d1.z], ...(tr.viaBack || []), Bp] });
      } else out.push({ tr, pts: [A, ...(tr.via || []), Bp] });
    }
    return out;
  }
  const legs = legsOf();
  const G1T = 1.2, G2R = 3.0;

  // ① G1 沿路：每条 travel 折线（boat ride 腿＝水路本身，豁免单列）采样点到 步道∪桥面 网距离 ≤1.2
  {
    const walkSegs = [];
    for (const w of ((L.walks || []))) for (let i = 1; i < w.pts.length; i++) walkSegs.push([w.pts[i - 1], w.pts[i]]);
    for (const bi of [0, 1]) { const e = endsOf(bi); if (e) walkSegs.push(e); } // 桥面是合法通道（A16③ 已锁两端接路）
    let worst = 0, at = null, seg = '', nLegs = 0, nSamp = 0, rideLegs = 0, bad = [];
    for (const lg of legs) {
      if (lg.bad) { bad.push(`${lg.tr.from}→${lg.tr.to}:${lg.bad}`); continue; }
      if (lg.ride) { rideLegs++; continue; }
      nLegs++;
      for (const [x, z] of sampleLeg(lg.pts)) {
        nSamp++;
        let d = Infinity;
        for (const [a, c] of walkSegs) d = Math.min(d, SEG(x, z, a[0], a[1], c[0], c[1]));
        if (d > worst) { worst = d; at = [+x.toFixed(2), +z.toFixed(2)]; seg = `${lg.tr.from}→${lg.tr.to}`; }
      }
    }
    const ok = legs.length > 0 && bad.length === 0 && nSamp > 0 && worst <= G1T;
    subs.push(['①', `G1 沿路：travel 折线采样点到 步道∪桥面 网距离 ≤${G1T}（boat ride 腿沿河豁免，单独计数）`, ok,
      `分母 ${legs.filter(l => !l.ride).length} 步行/桥腿 + ${rideLegs} 船腿（豁免）· 采样 ${nSamp} 点 · 最坏 ${worst.toFixed(2)} @${seg} ${JSON.stringify(at)}${bad.length ? ' · 构造失败：' + bad.join('，') : ''}（阈值来源：无路野穿判定 ≤1.2，施工单 T-1）`]);
  }

  // ② G2 不穿旁殿：折线（含 ride 腿沿河采样）不得进入非起讫殿 3.0 半径
  {
    let bad = [], nLegs = 0, nHall = 0, worstDeep = Infinity, worstAt = '';
    for (const lg of legs) {
      if (lg.bad) continue;
      nLegs++;
      for (const bd of bs23) {
        if (bd.id === lg.tr.from || bd.id === lg.tr.to) continue;
        nHall++;
        let d = Infinity;
        if (lg.ride) {
          const tN = R.boat.tNear, tF = R.boat.tFar;
          for (let i = 0; i <= 60; i++) { const p = river23.getPointAt(tN + (tF - tN) * i / 60); d = Math.min(d, Math.hypot(p.x - bd.pos[0], p.z - bd.pos[2])); }
        } else for (const [x, z] of sampleLeg(lg.pts)) d = Math.min(d, Math.hypot(x - bd.pos[0], z - bd.pos[2]));
        if (d < G2R) { bad.push(`${lg.tr.from}→${lg.tr.to} 距 ${bd.id} ${d.toFixed(2)}`); if (d < worstDeep) { worstDeep = d; worstAt = `${lg.tr.from}→${lg.tr.to}×${bd.id}`; } }
      }
    }
    subs.push(['②', `G2 不穿旁殿：折线不入非起讫殿 ${G2R} 半径内`, nLegs > 0 && bad.length === 0,
      `分母 ${nLegs} 腿 × 殿对 ${nHall} · 违例 ${bad.length}${bad.length ? '：' + bad.slice(0, 5).join('，') + `（最深 ${worstDeep.toFixed(2)} @${worstAt}）` : ''}（现行第 3 段 feynman→chunking 踏 spaced 殿基即被抓）`]);
  }

  // ③ G3 站序现算：src 无硬编码站名数组；stops↔order 对齐；travel 链==order 链；note 声明数==现算
  {
    const ids = bs23.map(b => b.id);
    const idArrRe = new RegExp('\\[\\s*["\'](?:' + ids.join('|') + ')["\'][^\\]]*["\'](?:' + ids.join('|') + ')["\']\\s*[,(]', 'g');
    const srcs = { 'src/ui.js': uiSrc23, 'src/camera.js': camSrc23, 'src/main.js': mainSrc23 };
    const hard = [];
    for (const [f, s] of Object.entries(srcs)) if (idArrRe.test(s)) hard.push(f);
    idArrRe.lastIndex = 0;
    if (/const EXPECT = \[/.test(smokeSelf)) hard.push('scripts/smoke.mjs(A18 EXPECT 站名数组)');
    const ord = R.order || [], stops = R.stops || [];
    const misAlign = stops.filter((s, i) => s.id !== ord[i]).length;
    const chainBad = (R.travel || []).filter((t, i) => t.from !== ord[i] || t.to !== ord[(i + 1) % ord.length] && !(i === ord.length - 1 && t.to === R.returnTo)).length;
    const dup = ord.filter((v, i) => ord.indexOf(v) !== i);
    const missing = ids.filter(id => !ord.includes(id));
    let liveLen = 0;
    for (let i = 1; i <= ord.length; i++) { const a = bs23.find(x => x.id === ord[i - 1])?.pos, c = bs23.find(x => x.id === ord[i % ord.length])?.pos; if (a && c) liveLen += Math.hypot(a[0] - c[0], a[2] - c[2]); }
    const noteM = (R.note || '').match(/总长\s*([\d.]+)/);
    const noteLen = noteM ? Number(noteM[1]) : NaN;
    const noteOk = Number.isFinite(noteLen) && Math.abs(noteLen - liveLen) < 0.5;
    const ok = ord.length > 0 && dup.length === 0 && missing.length === 0 && misAlign === 0 && chainBad === 0 && noteOk && hard.length === 0;
    subs.push(['③', 'G3 站序现算：order/stops/travel/note 互相对齐，src 与冒烟均无硬编码站名数组', ok,
      `分母 order ${ord.length} 站 · stops ${stops.length}（错位 ${misAlign}）· travel 断链 ${chainBad} · 缺站 ${missing.length}${missing.length ? ':' + missing.join(',') : ''} · 重复 ${dup.length} · note=${R.note || '缺'} 现算总长 ${liveLen.toFixed(2)}（Δ ${Number.isFinite(noteLen) ? Math.abs(noteLen - liveLen).toFixed(2) : '—'}，阈 <0.5）· 硬编码命中 ${hard.length}${hard.length ? '：' + hard.join('，') : ''}`]);
  }

  // ④ G4 相机在桥上 + ⑤ G5 Y 连续：用 src/camera.js 真实 rigEnter/rigUpdate 文本 vm 回放全线路
  const rigReplay = (() => {
    if (!R.shoulder || !Array.isArray(R.travel) || !river23) return { err: 'LAYOUT.route 或河道不可用' };
    const i0 = camSrc23.indexOf('function rigEnter');
    const i1 = camSrc23.indexOf('// 无操作超时', i0);
    if (i0 < 0 || i1 <= i0) return { err: 'camera.js rigEnter/rigUpdate 区段提取失败' };
    return { rigSrc: camSrc23.slice(i0, i1) };
  })();
  let replayOut = null;
  {
    let err = rigReplay.err || '';
    try {
      const THREE23 = await import((await import('node:url')).pathToFileURL(path.resolve('src/vendor/three.module.min.js')).href);
      const ctxR = {
        THREE: THREE23,
        LAYOUT: { route: R, bridge: L.bridge },
        camera: { position: new THREE23.Vector3(0, 14, 20), lookAt() {} },
        boat: { position: river23.getPointAt(R.boat ? R.boat.tNear : .12).clone() },
        avatarPos: new THREE23.Vector3(),
        lookHold: false, drag: false,
      };
      const boot = `const rig = { mode: 'orbit', blend: 0, yaw: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), lastAnchor: new THREE.Vector3(999,0,999), inited: false };\n` +
        (rigReplay.rigSrc || '') + '\n;({ rig, rigEnter, rigUpdate, THREE })';
      const mod = vm.runInContext(boot, vm.createContext(ctxR), { timeout: 8000 });
      const { rig, rigEnter, rigUpdate, THREE } = mod;
      const RIG = R;
      const paramsMode = (lg) => lg.kind === 'dwell' ? 'shoulder' : lg.ride ? 'boat' : lg.tr.type === 'bridge' ? 'bridge' : 'shoulder';
      const rise = ((L.bridge || {}).arch || {}).rise ?? 0;
      const deckAt = lg => { if (!lg.pts || !lg.deck) return -1; const m = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
        for (let k = 1; k < lg.pts.length; k++) if ((m(lg.pts[k - 1], lg.deck[0]) && m(lg.pts[k], lg.deck[1])) || (m(lg.pts[k - 1], lg.deck[1]) && m(lg.pts[k], lg.deck[0]))) return k - 1; return -1; };
      const polyAtG = (pts, cum, d) => { for (let k = 1; k < pts.length; k++) if (d <= cum[k] || k === pts.length - 1) { const segLen = cum[k] - cum[k - 1], t = segLen ? Math.max(0, Math.min(1, (d - cum[k - 1]) / segLen)) : 1; return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t, k - 1, t]; } return [pts[0][0], pts[0][1], 0, 0]; };
      const orbitPos = new THREE.Vector3(0, 14, 20), orbitLook = new THREE.Vector3(0, 1.2, -0.4);
      const dt = 1 / 60;
      // 相位序列：dwell(站) → 其 travel 腿（含 boat 三腿），与 buildPhases 同序
      const timeline = [];
      (R.stops || []).forEach((stop, k) => {
        timeline.push({ kind: 'dwell', stop, secs: stop.dwell });
        const tr = (R.travel || [])[k]; if (!tr) return;
        const lgs = legs.filter(l => l.tr === tr);
        for (const lg of lgs) timeline.push({ ...lg, kind: lg.ride ? 'ride' : (tr.type === 'bridge' ? 'bridgeWalk' : 'walk'), secs: lg.ride ? tr.secs * .5 : (tr.type === 'boat' ? tr.secs * (lg.pts[0] && lg === lgs[0] ? .3 : .2) : tr.secs) });
      });
      let g4 = 0, g4at = null, g4samples = 0, g5 = 0, g5at = null, ticks = 0, prevCam = null, bridges = 0;
      let prevY = null;
      for (const ph of timeline) {
        if (!Number.isFinite(ph.secs) || ph.secs <= 0) continue;
        rigEnter(paramsMode(ph));
        const mode = rig.mode;
        if (ph.kind === 'bridgeWalk') bridges++;
        const N = Math.max(1, Math.round(ph.secs / dt));
        let pts = null, cum = null, total = 0, deckK = -1;
        if (ph.pts) {
          pts = ph.pts; cum = [0];
          for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
          total = cum[cum.length - 1]; deckK = deckAt(ph);
        }
        for (let i = 0; i <= N; i++) {
          const f = i / N;
          let ax, ay = 0, az;
          if (ph.kind === 'dwell') { const s = standOf(ph.stop.id); ax = s[0]; az = s[1]; }
          else if (ph.ride) { const p = river23.getPointAt(R.boat.tNear + (R.boat.tFar - R.boat.tNear) * f); ctxR.boat.position.set(p.x, .18, p.z); ax = p.x; ay = .18; az = p.z; ctxR.avatarPos.set(p.x, .18, p.z); }
          else { const [x, z, seg, lt] = polyAtG(pts, cum, total * f); ax = x; az = z; ay = seg === deckK ? rise * Math.cos((lt - .5) * Math.PI) : 0; ctxR.avatarPos.set(x, ay, z); }
          rigUpdate(dt, orbitPos, orbitLook);
          ticks++;
          const cp = ctxR.camera.position;
          if (prevCam && (ph.kind !== 'dwell' || i > 0)) {
            const dy = Math.abs(cp.y - prevY);
            if (dy > g5) { g5 = dy; g5at = ph.stop ? `dwell:${ph.stop.id}` : `${ph.tr.from}→${ph.tr.to}`; }
          }
          prevY = cp.y; prevCam = cp.clone();
          if (deckK >= 0 && !ph.ride && ph.kind === 'bridgeWalk') {
            const [, , seg, lt] = polyAtG(pts, cum, total * f);
            if (seg === deckK && lt >= 0.15 && lt <= 0.85) {
              g4samples++;
              const o = LINE(cp.x, cp.z, ph.deck[0][0], ph.deck[0][1], ph.deck[1][0], ph.deck[1][1]);
              if (o > g4) { g4 = o; g4at = { leg: `${ph.tr.from}→${ph.tr.to}`, u: +lt.toFixed(2), cam: [+cp.x.toFixed(2), +cp.z.toFixed(2)] }; }
            }
          }
        }
      }
      replayOut = { g4, g4at, g4samples, g5, g5at, ticks, bridges, err: '' };
    } catch (e) { err = (err ? err + ' · ' : '') + e.message; }
    if (err) replayOut = { err };
  }
  // ④ G4
  {
    const BC = R.bridgeCam;
    const cfgOk = !!BC && Number.isFinite(BC.back) && BC.side === 0 && Number.isFinite(BC.yawDamp) && BC.yawDamp > 0 && Number.isFinite(BC.back) && BC.back > 0;
    const rp = replayOut || {};
    const ok = cfgOk && !rp.err && rp.g4samples >= 2 && rp.g4 <= 1.3;
    subs.push(['④', 'G4 相机在桥上：bridgeCam(side=0 等) 在 LAYOUT 且桥相位 u∈[0.15,0.85] 相机 XZ 离桥轴 ≤1.3', ok,
      `bridgeCam=${BC ? JSON.stringify(BC) : '缺（须进 LAYOUT，camera.js 不写死）'} · 回放 ${rp.err ? '失败：' + rp.err : `桥腿 ${rp.bridges} · 桥面采样 ${rp.g4samples} · 离轴 max ${rp.g4.toFixed(2)} @${JSON.stringify(rp.g4at)}（阈 ≤1.3 = 桥半宽 ${L.bridge.half} + 容差）· ticks ${rp.ticks}`}`]);
  }
  // ⑤ G5
  {
    const rp = replayOut || {};
    const ok = !rp.err && rp.ticks > 100 && rp.g5 <= 0.25;
    subs.push(['⑤', 'G5 Y 连续：全线路回放相邻 tick |Δcamera.y| ≤0.25', ok,
      rp.err ? `回放失败：${rp.err}` : `分母 ${rp.ticks} tick（dwell+walk+桥+boat 全程）· |Δy| max ${(rp.g5 ?? NaN).toFixed(3)} @${rp.g5at || '—'}（阈 ≤0.25；A18 只测 XZ，本条补 Y 轴无跳切）`]);
  }

  // ⑥ T-3 树让位：treeOk+avoidStand 同式过滤后，八站落位机位与 cam→look 线段净距 ≥0.5
  {
    const TR = ((L.trees) || {});
    const bsAll = bs23;
    const heads = (L.bridge && L.bridge.fixed || []).flatMap(f => { const hx = Math.sin(f[2]) * L.bridge.half, hz = Math.cos(f[2]) * L.bridge.half; return [[f[0] + hx, f[1] + hz], [f[0] - hx, f[1] - hz]]; });
    const riverClear23 = (x, z) => { let d = Infinity; for (let i = 0; i < RP23.length - 1; i++) d = Math.min(d, SEG(x, z, RP23[i][0], RP23[i][1], RP23[i + 1][0], RP23[i + 1][1])); return d; };
    // 与 src/world.js treeOk 同式（新增冠径 + avoidStand 站景净距判据）
    const AS = TR.avoidStand != null ? Number(TR.avoidStand) : null;
    const SH23 = R.shoulder || {};
    const stopCam = {};
    for (const bb of bsAll) {
      const s = standOf(bb.id); if (!s) continue;
      const d = [Math.sin(bb.rot || 0), Math.cos(bb.rot || 0)];
      stopCam[bb.id] = { cam: [s[0] - d[0] * (SH23.back || 3.6) + d[1] * (SH23.side || 1), s[1] - d[1] * (SH23.back || 3.6) - d[0] * (SH23.side || 1)], look: [s[0] + d[0] * 1.6, s[1] + d[1] * 1.6] };
    }
    const treeOk23 = (x, z, crown) =>
      bsAll.every(bd => Math.hypot(bd.pos[0] - x, bd.pos[2] - z) >= TR.avoidBuilding) &&
      riverClear23(x, z) >= TR.band &&
      Math.hypot(x - L.plaza.x, z - L.plaza.z) >= TR.avoidPlaza &&
      heads.every(([hx, hz]) => Math.hypot(x - hx, z - hz) >= TR.avoidBridgeHead) &&
      (AS === null || Object.values(stopCam).every(sc => Math.min(Math.hypot(x - sc.cam[0], z - sc.cam[1]), SEG(x, z, sc.cam[0], sc.cam[1], sc.look[0], sc.look[1])) - crown >= AS));
    const trees = [];
    const spots = (cx, cz, index, per) => { const out = []; for (let i = 0; i < per; i++) { const a = i * TR.golden + index, r = TR.spread * Math.sqrt(i); out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r * TR.squash, i]); } return out; };
    for (const [index, c] of (TR.clumps || []).entries())
      for (const [x, z, i] of spots(c[0], c[1], index, c[2] || TR.per)) { const sc = (.55 + ((i * 7 + index) % 13) * .058) * 1.35; if (treeOk23(x, z, sc * .55)) trees.push([x, z, sc * .55]); }
    for (const [index, s] of [...(TR.belt || []), ...(TR.specimens || [])].entries()) { const sc = .85 + (index % 3) * .12; if (treeOk23(s[0], s[1], sc * .55)) trees.push([s[0], s[1], sc * .55]); }
    const per = Object.entries(stopCam).map(([id, sc]) => {
      let w = Infinity, wt = null;
      for (const [x, z, cr] of trees) { const m = Math.min(SEG(x, z, sc.cam[0], sc.cam[1], sc.look[0], sc.look[1]), Math.hypot(x - sc.cam[0], z - sc.cam[1])) - cr; if (m < w) { w = m; wt = [+x.toFixed(1), +z.toFixed(1), +cr.toFixed(2)]; } }
      return { id, w, wt };
    });
    const worst = per.reduce((a, x) => x.w < a.w ? x : a, { w: Infinity });
    const cfgOk = AS >= 0.9;
    subs.push(['⑥', `T-3 树让位：treeOk 含 avoidStand(≥0.9) 站景净距判据，过滤后八站净距全 ≥0.5`, cfgOk && worst.w >= 0.5 && per.length === 8,
      `avoidStand=${TR.avoidStand ?? '缺（须进 LAYOUT.trees）'} · 在册树 ${trees.length} 棵（分母=散布过滤后）· 逐站最坏净距 ${per.map(p => `${p.id} ${p.w.toFixed(2)}`).join(' / ')} · 全站最坏 ${worst.w.toFixed(2)} @${worst.id}${worst.wt ? ` ←树(${worst.wt[0]},${worst.wt[1]}) 冠${worst.wt[2]}` : ''}（阈 ≥0.5，施工单 T-3·3）`]);
  }

  // ⑦ T-2③ 桥拱同式：LAYOUT.bridge.arch 真源 + world.js 渲染与 camera.js 落位都经 bridgeHeightAt
  {
    const archOk = !!((L.bridge || {}).arch) && Number.isFinite(L.bridge.arch.rise) && L.bridge.arch.rise > 0;
    const fnDef = /function\s+bridgeHeightAt\s*\(/.test(worldSrc23);
    const renderUse = /bridgeHeightAt\(/.test((worldSrc23.match(/for\s*\(let i = -8; i <= 8[\s\S]*?bridge\.add\(parapet\);/) || [''])[0]);
    const camUse = /bridgeHeightAt\(/.test(camSrc23);
    const noHardArch = !/\.\s*32\s*\*\s*Math\.cos\(z\s*\*\s*Math\.PI\s*\/\s*2\.2\)/.test(worldSrc23);
    const ok = archOk && fnDef && renderUse && camUse && noHardArch;
    subs.push(['⑦', 'T-2③ 桥拱同式：bridge.arch 进 LAYOUT，渲染桥面与相机落位同调 bridgeHeightAt（防「场景拱了镜头没拱」）', ok,
      `arch=${(L.bridge || {}).arch ? JSON.stringify(L.bridge.arch) : '缺'} · world.js 函数定义=${fnDef} · 桥面循环引用=${renderUse} · camera.js 引用=${camUse} · 旧写死拱残留=${!noHardArch}`]);
  }

  // ⑧ T-4/T-5 静态：拖拽=视线偏移参数进 LAYOUT、触屏不再无条件接管、提示条进既有条带机制
  {
    const LO = R.lookOffset;
    const loOk = !!LO && Number.isFinite(LO.yawMax) && Number.isFinite(LO.returnSecs) && Number.isFinite(LO.zoomMin) && Number.isFinite(LO.zoomMax) && LO.zoomMin < LO.zoomMax;
    const readsLO = /RT\.lookOffset|LAYOUT\.route\.lookOffset/.test(camSrc23);
    const condTake = /lastPT !== 'mouse' && !tourRunning/.test(camSrc23.replace(/\s+/g, ' '));
    const noWrite = (rigReplay.rigSrc || '').includes('camera.position') ; // rigUpdate 写相机＝唯一合法写点（A18③ 管 tour 区）
    const hint = /travelHint/.test(camSrc23) && /前往 · /.test(camSrc23) && /Math\.round\(/.test(camSrc23) && /DATA\.buildings/.test(camSrc23);
    const cssHint = /#travelHint/.test(css23);
    const rigTick = /function\s+rigTick\s*\(/.test(camSrc23);
    const t20 = /add\('T20'/.test(mainSrc23);
    const badLabel = /前往 · (知行斋|长文|众议堂|费曼|记忆曲线塔|组块|双链|人机|提取)/.test(camSrc23 + uiSrc23);
    const ok = loOk && readsLO && condTake && hint && cssHint && rigTick && t20 && !badLabel;
    subs.push(['⑧', 'T-4/T-5：lookOffset 进 LAYOUT 且 rigUpdate 读取 · 触屏按「非行进」条件接管 · 行进提示条走 tourBar/travelHint（复用既有层，标签取 DATA） · rigTick 同步钩子 · selftest T20 在位', ok,
      `lookOffset=${LO ? JSON.stringify(LO) : '缺'} · rigUpdate 读=${readsLO} · 条件接管=${condTake} · 提示条=${hint} · css=${cssHint} · rigTick=${rigTick} · T20=${t20} · 硬编码殿名=${badLabel}`]);
  }

  // ⑨ 施工单E·E-4（12-01）移动方式同源：模板 [data-move] 钮集合 == LAYOUT.ui.moves 键集合（双向、现算、不写死名字），
  //    标签取 LAYOUT；「泛舟第一视角」须从真源/模板/产物三处同时绝迹；坐船措辞禁令保留（ride 腿讲解仍适用）。
  {
    const MOVES = ((L.ui || {}).moves) || null;
    const KEYS = MOVES ? Object.keys(MOVES) : [];
    const tmplIds = [...tmpl23.matchAll(/data-move="([^"]+)"[^>]*>([^<]*)</g)].map(m => [m[1], m[2]]);
    const setOk = KEYS.length >= 2 && tmplIds.length === KEYS.length && KEYS.every(k => tmplIds.some(([id, label]) => id === k && label === MOVES[k].label));
    const boatGone = !KEYS.includes('boat') && !tmplIds.some(([id]) => id === 'boat');
    const noFake = !/坐在船|坐在船上/.test(tmpl23 + uiSrc23 + camSrc23 + JSON.stringify(MOVES || {}));
    const toastMap = uiSrc23.includes('MOVES') || /LAYOUT\.ui\.moves/.test(uiSrc23);
    const artOk = html.length > 0 && ['travelHint', 'bridgeHeightAt'].every(f => html.includes(f)) &&
      KEYS.every(k => html.includes(MOVES[k].label)) && !/data-move="boat"/.test(html);
    subs.push(['⑨', 'E-4 移动方式同源：模板钮集合==moves 键集合（现算双向）、标签取 LAYOUT、boat 三处绝迹、产物镜像在位', !!MOVES && setOk && boatGone && noFake && toastMap && artOk,
      `moves=${JSON.stringify(KEYS)} · 模板钮=${tmplIds.map(([id, l]) => id + ':' + l).join('/') || '无'} · boat绝迹=${boatGone} · 坐船措辞残留=${!noFake} · ui 读 LAYOUT=${toastMap} · 产物镜像=${artOk}`]);
  }

  // ⑩ T-6 传送到位：teleport 预算参数进 LAYOUT，blend 重混时长现算 ≤0.9s 完成 ≥97% 位移
  {
    const TP = R.teleport || {};
    const blendSeeded = Number.isFinite(TP.blend) && TP.blend > 0;
    const tau = Math.max(.4, blendSeeded ? TP.blend : (R.shoulder || {}).blend ?? .4);
    const t97 = tau * Math.log(8);   // 指数混入 + smoothstep：位移 97% ⇔ blend=0.887 ⇔ t=τ·ln(8)
    const capOk = !('maxStep' in TP) || (Number.isFinite(TP.maxStep) && TP.maxStep > 0 && TP.maxStep <= 0.6);
    const ok = blendSeeded && t97 <= 0.9 && capOk && TP.secs <= 1.2;
    subs.push(['⑩', 'T-6 传送到位：route.teleport 自带 blend 预算（τ·ln8 ≤0.9s ⇒ ≥97% 位移）+ maxStep ≤0.6 不跳切', ok,
      `teleport=${JSON.stringify(TP)} · 有效 τ=${tau.toFixed(2)}s → 97% 位移用时 ≈${t97.toFixed(2)}s（阈 ≤0.9）· maxStep=${TP.maxStep ?? '—'}（阈 ≤0.6）· secs=${TP.secs}（阈 ≤1.2）· 根因=相位切换后 blend 从 0 重混（诊断见 docs 施工单 §实施偏差）`]);
  }

  // ⑪ G6 正面进殿（施工单D3-2 · 12-01 队长真机实证：`ai→recall` 在 recall 殿心 **0.05** 处穿过，
  //   而 G2「不穿旁殿」只禁非起讫殿——终点殿是自家门，闸一声不响。这是判据盲区，不是漏调参。）
  {
    const APPROACH = R.hallApproachMin;
    const sdG6 = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; let t = L2 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (ax + dx * t), pz - (az + dz * t)); };
    // 与 src/world.js 的 standPoint 同式（pos + [sin rot, cos rot] × 2.2）；A21 那个桩忽略 rot，本条不许照抄
    const standG6 = id => { const b = bs23.find(x => x.id === id); if (!b) return [0, 0]; const r = b.rot || 0; return [b.pos[0] + Math.sin(r) * 2.2, b.pos[2] + Math.cos(r) * 2.2]; };
    const endsG6 = i => { const f = ((L.bridge || {}).fixed || [])[i]; if (!f) return null; const half = (L.bridge || {}).half || 0; const ex = Math.sin(f[2]) * half, ez = Math.cos(f[2]) * half; return [[f[0] + ex, f[1] + ez], [f[0] - ex, f[1] - ez]]; };
    let worst = { d: Infinity }, samples = 0, legs = 0, badLegs = [], rises = [];
    for (const tr of (R.travel || [])) {
      // 起讫两殿都管：实测发现「出发腿」同样会走回自家殿心（recall→longtext 从门前 2.2 又折回 1.05）
      const halls = [bs23.find(x => x.id === tr.from), bs23.find(x => x.id === tr.to)].filter(Boolean);
      const A = standG6(tr.from), B = standG6(tr.to);
      const pts = [A, ...(tr.via || []).map(v => [v[0], v[1]])];
      if (tr.type === 'bridge') { const e = endsG6(tr.bridge); if (e) { const near = Math.hypot(e[0][0] - A[0], e[0][1] - A[1]) <= Math.hypot(e[1][0] - A[0], e[1][1] - A[1]) ? 0 : 1; pts.push(e[near], e[1 - near]); } }
      pts.push(B);
      legs++;
      const seq = [];
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1];
        const N = Math.max(4, Math.round(Math.hypot(dx, dz) / 0.25));
        const lim = i === pts.length - 1 ? N : N;   // 末段末点即殿前 standPoint（天然 2.2），参与采样但不计入最差
        for (let s = 0; s < lim; s++) {
          const x = pts[i - 1][0] + dx * s / N, z = pts[i - 1][1] + dz * s / N;
          const isTerminal = (i === 1 && s === 0) || (i === pts.length - 1 && s === lim);
          for (const b of halls) {
            const d = Math.hypot(x - b.pos[0], z - b.pos[2]);
            if (!isTerminal) seq.push(d);
            samples++;
            if (d < worst.d && !isTerminal) worst = { d, leg: tr.from + '→' + tr.to, hall: b.id, at: [+x.toFixed(2), +z.toFixed(2)] };
            if (APPROACH !== undefined && d < APPROACH && !isTerminal) badLegs.push(`${tr.from}→${tr.to} 经 ${b.id}@(${x.toFixed(1)},${z.toFixed(1)})=${d.toFixed(2)}`);
          }
        }
        let rise = 0; for (let k = 1; k < seq.length; k++) if (seq[k] - seq[k - 1] > rise) rise = seq[k] - seq[k - 1];
        if (rise > 0.5 && !rises.some(r => r.leg === tr.from + '→' + tr.to)) rises.push({ leg: tr.from + '→' + tr.to, rise });
      }
    }
    const has = Number.isFinite(APPROACH) && APPROACH > 0;
    const ok = has && worst.d >= APPROACH;
    subs.push(['⑪', 'G6 正面进殿（起讫两殿）：折线中途不得进入任一起讫殿 hallApproachMin 半径（G2 的终点盲区补位）', ok,
      `hallApproachMin=${has ? APPROACH : '缺（须进 LAYOUT.route）'} · 分母 腿 ${legs} · 采样 ${samples} · **中途离殿心最近 ${worst.d.toFixed(2)} @${worst.leg || '—'} 经 ${worst.hall || '—'} ${JSON.stringify(worst.at || [])}** · 违例采样 ${badLegs.length}${badLegs.length ? '：' + badLegs.slice(0, 3).join(' / ') : ''} · 诊断·距离回升>0.5 的腿 ${rises.map(r => r.leg + '(+' + r.rise.toFixed(2) + ')').join(' / ') || '无'}`]);
  }

  for (const [n, name, ok, detail] of subs) console.log(`${ok ? '  ✓' : '  ✗'} A23·${n} ${name} —— ${detail}`);
  T('A23', '游览手感（施工单 T-1…T-6：沿路 + 不穿殿 + 站序现算 + 桥面相机 + Y 连续 + 树让位 + 拱同式 + 输入/提示/命名/传送预算 + G6 正面进殿）',
    subs.length === 11 && subs.every(s => s[2]),
    `${subs.filter(s => s[2]).length}/11 项通过 · 分母 11`);
}

// ── A24 施工单D 界面收口（2026-12-01：N1–N3 + D01/02/04/05/06/07/08/09 + C-7/C-8/C-9/C-5）──
// 本条同 A22 纪律：只断言「机制在位 + 判据存在 + 入口不减少 + 产物镜像」（存在性，不是达成性）。
// 达成证据 = 浏览器 selftest T21（N1 互斥真路径/隐藏层不偷命中/D01 不出屏/D02 避让/D06 编号同源/N2 名牌/
//   D07+D08 命中区，全 getBoundingClientRect + elementFromPoint）与 T22（C-7 点站即收起/C-8 去边框前提/
//   C-9 横屏一键/C-5 常驻暂停 + reduce 零位移），逐档跑在 verify_browser（1440）+ 触摸画像探针（375/360/900×420/2048×942）。
// 阈值出处（不得改动为拍脑袋数）：WCAG 2.2 SC 2.5.8 = 24 CSS px、SC 2.5.5 与 Apple HIG = 44、
//   HIG「无边框元素周围约 24pt」+ Buttons 中心距口径、Material menu 贴锚不溢出视口、NN/g 渐进披露——
//   docs/方法论_镜头调度与界面排布_2026-11-30.md §D（本仓方法论真源）。
{
  const mainA24 = exists('src/main.js') ? read('src/main.js') : '';
  const uiA24 = exists('src/ui.js') ? read('src/ui.js') : '';
  const camA24 = exists('src/camera.js') ? read('src/camera.js') : '';
  const cssA24 = exists('src/ui.css') ? read('src/ui.css') : '';
  const asstA24 = exists('src/assistant-ui.js') ? read('src/assistant-ui.js') : '';
  const tmplA24 = exists('web/template.html') ? read('web/template.html') : '';
  const U24 = ((D.layout || {}).ui) || {};
  const subs = []; // [编号, 名称, ok, detail]
  // ① LAYOUT.ui 四块数值真源在位（写死进 css/js 即未完成纪律的同源前提）
  {
    const need = [['planCollapse', ['narrowPx', 'keepLastStop']], ['landscape', ['maxHeightPx', 'maxLayers']], ['hudChromeless', ['enabled', 'minCenterGapPx', 'primaryCenterGapPx']], ['reducedMotion', ['travelScale']]];
    const miss = need.filter(([k, fields]) => !U24[k] || fields.some(f => !(f in U24[k]))).map(([k]) => k);
    const sane = !!U24.planCollapse && U24.planCollapse.narrowPx <= 760 && !!U24.landscape && U24.landscape.maxLayers >= 3 && !!U24.hudChromeless && U24.hudChromeless.minCenterGapPx >= 24 && !!U24.reducedMotion && U24.reducedMotion.travelScale === 0;
    subs.push(['①', 'LAYOUT.ui.planCollapse / landscape / hudChromeless / reducedMotion 镜像经 build_data 进数据集', miss.length === 0 && sane,
      `分母 ${need.length} 块 · 缺 ${miss.length}${miss.length ? '：' + miss.join(',') : ''} · 数值合理=${sane} · ${JSON.stringify({ pc: U24.planCollapse, ls: U24.landscape, hc: U24.hudChromeless && { enabled: U24.hudChromeless.enabled, gap: U24.hudChromeless.minCenterGapPx }, rm: U24.reducedMotion })}`]);
  }
  // ② ui.js [A24] 锚点：面板开合唯一入口（aria-expanded 不漂移）+ 横屏判定读 LAYOUT + 一键起线带防重置闸
  {
    const r0 = uiA24.indexOf('/*A24:planregime:start*/'), r1 = uiA24.indexOf('/*A24:planregime:end*/');
    const region = r0 >= 0 && r1 > r0 ? uiA24.slice(r0, r1) : '';
    const feats = [['expandPlan 函数', /function\s+expandPlan/], ['collapsePlan 函数', /function\s+collapsePlan/], ['isLandscapeTour 读 LAYOUT.ui.landscape', /LAYOUT\.ui\.landscape/], ['aria-expanded=true', /setAttribute\(\s*'aria-expanded',\s*'true'/], ['aria-expanded=false', /setAttribute\(\s*'aria-expanded',\s*'false'/], ['助手互斥钩子', /__inkkeepAssistantClose/], ['横屏二次点击不重跑线路', /tour\.state\.mode[\s\S]{0,120}选站/]];
    const miss = r0 < 0 ? ['A24 锚点整体'] : feats.filter(([, re]) => !re.test(region)).map(f => f[0]);
    const btnPlanWired = /\$\('#btnPlan'\)\.onclick[\s\S]{0,900}(expandPlan|collapsePlan)/.test(uiA24) && /isLandscapeTour\(\)[\s\S]{0,300}btnPlanStops|btnPlanStops[\s\S]{0,300}expandPlan/.test(uiA24);
    subs.push(['②', 'ui.js 面板开合唯一入口 + 横屏档判定 + 选站次级入口接线（[A24] 锚点）', r0 >= 0 && miss.length === 0 && btnPlanWired,
      `锚点=${r0 >= 0 && r1 > r0} · 分母 ${feats.length + 1} 特征 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''} · btnPlan→唯一入口/次级钮接线=${btnPlanWired}`]);
  }
  // ③ N1 双向互斥：assistant open() 收面板 + close 钩子导出
  {
    const ok3 = /function\s+open\(\)[\s\S]{0,400}collapsePlan/.test(asstA24) && /__inkkeepAssistantClose\s*=\s*close/.test(asstA24);
    subs.push(['③', '学习助手 × 今日路线 互斥（开助手收面板；开面板收助手）——N1@375 T20 红的机制修复', ok3,
      `open()→collapsePlan=${/function\s+open\(\)[\s\S]{0,400}collapsePlan/.test(asstA24)} · close 钩子导出=${/__inkkeepAssistantClose\s*=\s*close/.test(asstA24)}`]);
  }
  // ④ D06 编号同源 + C-5 暂停钮 + T20 清理修复（disposeBar）在 camera.js
  {
    const num = /st\.mode === 'route' \? st\.station \+ 1/.test(camA24) && /第 \$\{stNo\}\/\$\{stTot\} 站/.test(camA24);
    const pause = /id="tourPause"/.test(camA24) && /tourPause[\s\S]{0,200}tour\.(pause|resume)/.test(camA24);
    const disp = /function\s+disposeBar/.test(camA24) && /TOUR\.disposeBar/.test(mainA24);
    const reduce = /motionReduce\(\)/.test(camA24) && /LAYOUT\.ui\.reducedMotion/.test(camA24);
    subs.push(['④', 'camera.js：站号 1 基同源（D06/N3）+ 常驻暂停钮（C-5 WCAG 2.2.2）+ disposeBar（T20 清理残引用）+ reduce 零位移闸', num && pause && disp && reduce,
      `编号同源=${num} · 暂停钮+接线=${pause} · disposeBar=${disp} · reduce 相位改写=${reduce}`]);
  }
  // ⑤ ui.css 六段收口：sheet visibility 根因 / coarse 44 热区补两处 / D01 左锚 / chromeless / landscape-tour / D04+D09
  {
    const feats = [
      ['⑤a 隐藏层不偷命中（visibility 收口）', /\.sheet\{[^}]*visibility:hidden[\s\S]{0,200}\.sheet\.show\{[^}]*visibility:visible/],
      ['⑤b 站点/引导钮 44 热区', /#stopList \.stopbtn\{min-height:44px\}/.test(cssA24) && /\.darkhint \.btn\{min-height:44px\}/.test(cssA24)],
      ['⑤c 环境弹层左锚不出屏（D01）', /\.scene-settings-body\{[^}]*left:0/.test(cssA24) && !/\.scene-settings-body\{[^}]*right:0/.test(cssA24)],
      ['⑤d chromeless 钮级去描边 + 选中态字重下划线', /body\.chromeless \.top \.btn[\s\S]{0,160}border-color:transparent/.test(cssA24) && /body\.chromeless \.top \.btn\.on[\s\S]{0,220}text-decoration:underline/.test(cssA24)],
      ['⑤e landscape-tour 档（面板默认收起+次级选站钮可见）', /body\.landscape-tour \.plan\{display:none\}/.test(cssA24) && /body\.landscape-tour #btnPlanStops\{display:inline-flex/.test(cssA24)],
      ['⑤f D04 引导期隐藏常驻条 + D09 meta ≥11px', /body\.mia-intro-on \.provenance-hud,body\.mia-intro-on \.world-controls\{display:none\}/.test(cssA24) && /\.task \.m\{[^}]*font-size:11px/.test(cssA24)],
    ];
    const miss = feats.filter(([, re]) => (typeof re === 'function' ? !re() : (re instanceof RegExp ? !re.test(cssA24) : !re))).map(f => f[0]);
    subs.push(['⑤', 'ui.css 六段（N1 根因 visibility / D07+D08 热区 / D01 左锚 / C-8 chromeless / C-9 档 / D04+D09）', miss.length === 0,
      `分母 ${feats.length} · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  // ⑥ 入口不减少（负责人红线，A22⑤ 同式复核）+ 新入口只增：七旧入口 + btnPlanStops 全在模板
  {
    const need = [['今日路线按钮', 'id="btnPlan"'], ['数据出处按钮', 'id="btnDataMenu"'], ['完整出处面板', 'id="btnData"'], ['站点1起线入口', 'data-start-entry'], ['站点列表容器', 'id="stopList"'], ['引导卡 ✕', 'id="hintClose"'], ['引导卡主按钮', 'id="hintGo"'], ['横屏选站次级入口', 'id="btnPlanStops"'], ['btnPlan aria-expanded', 'aria-expanded']];   // 施工单F·F-5 同账：起线入口=站点 1（A22⑤ 同款替换）
    const miss = need.filter(([, sel]) => !tmplA24.includes(sel)).map(f => f[0]);
    subs.push(['⑥', `模板入口 ${need.length} 项全在位（收口不靠藏入口；新增次级入口只增不减）`, miss.length === 0,
      `分母 ${need.length} · 缺 ${miss.length}${miss.length ? '：' + miss.join(',') : ''}`]);
  }
  // ⑦ selftest T21/T22 判据存在 + verify_browser 分母同步（施工单D 20→22；施工单F·F-1 并入 T23：22→23，后续每加一行同改两处）
  {
    const vb = exists('tools/verify_browser.mjs') ? read('tools/verify_browser.mjs') : '';
    const t21 = /elementFromPoint/.test(mainA24) && /getBoundingClientRect/.test(mainA24);
    const exp = /total:\s*28,\s*pass:\s*28/.test(vb);
    subs.push(['⑦', 'selftest T21/T22/T23 判据在位且 verify_browser 分母同步为 28（含施工单F T23/T24/T25 + 施工单H T26）', /add\('T21'/.test(mainA24) && /add\('T22'/.test(mainA24) && /add\('T23'/.test(mainA24) && exp,
      `T21=${/add\('T21'/.test(mainA24)} T22=${/add\('T22'/.test(mainA24)} T23=${/add\('T23'/.test(mainA24)} · verify EXPECTED 28=${exp}（${t21 ? '真矩形判据在位' : '判据缺真矩形'}）`]);
  }
  // ⑧ 产物镜像（同 A17⑥/A22⑥ 纪律：src 改了没出件 = 假绿）
  {
    const featDefs = [
      ['⑧a planCollapse 镜像', /"planCollapse"/],
      ['⑧b landscape 镜像', /"landscape":\s*\{/],
      ['⑧c hudChromeless 镜像', /"hudChromeless"/],
      ['⑧d 面板唯一入口', /function\s+expandPlan/],
      ['⑧e 暂停钮', /id="tourPause"/],
      ['⑧f disposeBar', /disposeBar/],
      ['⑧g 选站次级入口', /id="btnPlanStops"/],
      ['⑧h sheet visibility 收口', /visibility:hidden/],
    ];
    const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs.push(['⑧', '八项特征全部出现在产物 web/index.html', html.length > 0 && miss.length === 0,
      `分母 ${featDefs.length} · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  for (const [n, name, ok, detail] of subs) console.log(`${ok ? '  ✓' : '  ✗'} A24·${n} ${name} —— ${detail}`);
  T('A24', '界面收口（施工单D：N1–N3 + D01–D09 机制 + C-7/C-8/C-9/C-5 + 入口不减少 + 产物镜像；达成以浏览器 T21/T22 真矩形为准）',
    subs.length === 8 && subs.every(s => s[2]),
    `${subs.filter(s => s[2]).length}/8 项通过 · 分母 8`);
}

// ── A25 施工单E·C-5 合规收口（方法论 E2/E3 · WCAG 2.2 SC 2.2.2 A 级 + MDN prefers-reduced-motion）──
// 为什么单独立闸不并进 A24：A24 是施工单D 的大杂烩（8 项打包），本条只管一件事——
// 「自动运镜有 1-tap 暂停 + reduce 下零位移」这条 A 级合规线有没有从数值真源一路通到产物和浏览器证据。
// 判据全部静态（结构 + 同源 + 镜像），达成证据在浏览器：selftest T22 C5常驻暂停 / reduce零位移 / reduce真实媒体。
// 先红证据（模拟 C-5 缺失态，非 current main——main 已含施工单D 初版）：把 camera.js 的 body.appendChild 改挂
// 进 .menuwrap 且删 tourPause id → ①②⑤红、T22 C5 行红；把 LAYOUT.ui.reducedMotion.travelScale 改 1 → ③红、
// reduce 行红（相位集出现 walk，continuous>0）。两次输出见交付报告。
{
  const cam25 = exists('src/camera.js') ? read('src/camera.js') : '';
  const main25 = exists('src/main.js') ? read('src/main.js') : '';
  const vb25 = exists('tools/verify_browser.mjs') ? read('tools/verify_browser.mjs') : '';
  const tmpl25 = exists('web/template.html') ? read('web/template.html') : '';
  const U25 = ((D.layout || {}).ui) || {};
  const subs25 = [];
  // ① 暂停钮挂在 body 级常驻导览条，不在任何折叠层：tourBar 由运行时创建并 appendChild 到 document.body；
  //    tourPause 只出现在 tourBar 的 innerHTML 块内；模板（折叠层所在地）不得内嵌 tourPause。
  {
    const barNav = /bar\.id = 'tourBar'/.test(cam25) && /document\.body\.appendChild\(bar\)/.test(cam25);
    const barBlock = (() => { const s = cam25.indexOf("bar.id = 'tourBar'"); const e = cam25.indexOf('appendChild(bar)'); return s >= 0 && e > s ? cam25.slice(s, e) : ''; })();
    const pauseInBar = /id="tourPause"/.test(barBlock);
    const tmplClean = !tmpl25.includes('tourPause');
    const notInMenu = !/<div class="menu"[\s\S]{0,600}tourPause|menuwrap[\s\S]{0,400}tourPause/.test(cam25 + tmpl25);
    // 首访合规洞（真实 reduce 档截图取证抓出）：全屏引导层在场时不得自动起导览——「运行中的自动播放」必须配可触达暂停。
    const introYield = /mia-intro-on/.test(cam25) && /MutationObserver/.test(cam25);
    subs25.push(['①', '暂停钮在 body 直属 #tourBar 内（常驻层），不在折叠菜单/面板里；引导层在场时自动导览让位（不起无人可停的播放）', barNav && pauseInBar && tmplClean && notInMenu && introYield,
      `tourBar→body=${barNav} · tourPause∈bar块=${pauseInBar} · 模板无内嵌=${tmplClean} · 无菜单内实例=${notInMenu} · 引导层让位=${introYield}`]);
  }
  // ② 1-tap 双态接线 + 文案不写死：同一 click 处理器里 tourPause 既触 tour.pause() 又触 tour.resume()，
  //    文案读 LAYOUT.ui.tourPause（tpLabel），innerHTML 里无裸字面量「>暂停<」第二真源。
  {
    const wire = /tourPause[\s\S]{0,400}tour\.pause\(\)[\s\S]{0,400}tour\.resume\(\)|tourPause[\s\S]{0,400}tour\.resume\(\)[\s\S]{0,400}tour\.pause\(\)/.test(cam25);
    const labelSrc = /LAYOUT\.ui\.tourPause/.test(cam25) && /tpLabel\('labelPause'/.test(cam25) && /tpLabel\('labelResume'/.test(cam25);
    const noHard = !/id="tourPause"[^>]*>\s*暂停\s*</.test(cam25);
    const pressed = /aria-pressed[\s\S]{0,120}String\(!st\.running\)/.test(cam25);
    subs25.push(['②', '1-tap 暂停/继续双态接线 + 文案走 LAYOUT.ui.tourPause（禁裸字面量第二真源）+ aria-pressed 非色觉态', wire && labelSrc && noHard && pressed,
      `双态接线=${wire} · LAYOUT文案=${labelSrc} · 无写死钮文=${noHard} · aria-pressed=${pressed}`]);
  }
  // ③ LAYOUT 数值真源 + 数据集镜像：tourPause（labelPause/labelResume/minHitPx/minHitPxFine）与
  //    reducedMotion（travelScale/maxContinuousUnits/maxContinuousTicks）两块必须同时在 world.js 与 data/world-data.json；
  //    camera.js 行进改写读 LAYOUT.ui.reducedMotion（travelScale 参与运算），不是硬编码 0。
  {
    const need = [['tourPause', ['labelPause', 'labelResume', 'minHitPx', 'minHitPxFine']], ['reducedMotion', ['travelScale', 'maxContinuousUnits', 'maxContinuousTicks']]];
    const missData = need.filter(([k, fs]) => !U25[k] || fs.some(f => !(f in U25[k]))).map(([k]) => k);
    const scaleDriven = /LAYOUT\.ui\.reducedMotion/.test(cam25) && /travelScale/.test(cam25) && /\*\s*\(Number\.isFinite\(scale\)\s*\?\s*scale\s*:\s*0\)/.test(cam25);
    subs25.push(['③', 'LAYOUT.ui.tourPause / reducedMotion 阈值经 build_data 进数据集镜像；行进时长按 travelScale 运算（非硬编码分支）', missData.length === 0 && scaleDriven && U25.reducedMotion.travelScale === 0,
      `分母 ${need.reduce((s, [, f]) => s + f.length, 0)} 字段 · 数据缺 ${missData.length}${missData.length ? '：' + missData.join(',') : ''} · travelScale 参与运算=${scaleDriven} · travelScale=${U25.reducedMotion && U25.reducedMotion.travelScale}`]);
  }
  // ④ 浏览器侧判据在位：selftest T22 有位移实测行 + 真实媒体行 + 折叠层审计；verify_browser 有 setEmulatedMedia
  //    与「请求≠观测即红」的自证闸——且指针档位自证未被顺手删掉（本工具 12-01 刚因说谎被修过）。
  {
    const rows = /reduce零位移/.test(main25) && /reduce真实媒体/.test(main25) && /C5常驻暂停/.test(main25)
      && /continuous/.test(main25) && /contTicks/.test(main25) && /maxStation/.test(main25) && /closest\('#plan/.test(main25);
    const vbEmu = /Emulation\.setEmulatedMedia/.test(vb25) && /INKKEEP_REDUCED_MOTION/.test(vb25) && /prefers-reduced-motion/.test(vb25);
    const vbGate = /reduceRequested[\s\S]{0,200}observed !== true[\s\S]{0,400}不得判绿|observed !== true[\s\S]{0,400}不得判绿/.test(vb25);
    const vbPointer = /matchMedia\("\(\s*pointer: coarse\s*\)"\)/.test(vb25) && /pointer !== 'coarse'/.test(vb25);
    subs25.push(['④', 'selftest T22 位移实测/真实媒体/折叠层审计三行在位 + verify reduce 自证闸（pointer 自证原样保留）', rows && vbEmu && vbGate && vbPointer,
      `selftest三行=${rows} · setEmulatedMedia=${vbEmu} · reduce硬闸=${vbGate} · pointer自证未动=${vbPointer}`]);
  }
  // ⑤ 产物镜像（src 改了没出件 = 假绿，同 A17⑥/A22⑥/A24⑧ 纪律）
  {
    const featDefs = [
      ['⑤a tourPause 钮', /id="tourPause"/],
      ['⑤b tourPause LAYOUT 镜像', /"tourPause":\s*\{/],
      ['⑤c reducedMotion 阈值镜像', /"maxContinuousUnits"/],
      ['⑤d tpLabel 文案源', /tpLabel\('labelPause'/],
      ['⑤e reduce 真实媒体行', /reduce真实媒体/],
    ];
    const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs25.push(['⑤', '五项特征全部出现在产物 web/index.html', html.length > 0 && miss.length === 0,
      `分母 ${featDefs.length} · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  for (const [n, name, ok, detail] of subs25) console.log(`${ok ? '  ✓' : '  ✗'} A25·${n} ${name} —— ${detail}`);
  T('A25', 'C-5 合规收口（施工单E：常驻暂停 1-tap + reduce 零位移 LAYOUT 驱动 + verify 真实媒体自证闸 + 产物镜像；达成以浏览器 T22 为准）',
    subs25.length === 5 && subs25.every(s => s[2]),
    `${subs25.filter(s => s[2]).length}/5 项通过 · 分母 5`);
}

// ── A26 施工单F 收口（12-01 队长真机截图批：F-1 导览让位 / F-4 面板锚定 / F-5 起线并入站点1）──
// 同 A22/A24 纪律：本条断言「机制在位 + 判据存在 + 单一 pause 路径 + 产物镜像」（存在性）；
// 达成证据在浏览器：selftest T23（逐层开合真矩形 + 停稳闸恢复）/ T24（五档面板左对齐真值）/ T25（起线入口可达 + 8 站全可达）。
// 先红后绿：F-1 落地前 ①–④⑧ 红（camera 无 yield 链、无 T23、产物无镜像）；F-4 落地前 ⑤–⑧ 红（假绿补牙：修前没有任何判据比较过 left）；F-5 落地前新增子项红。
{
  const camF26 = exists('src/camera.js') ? read('src/camera.js') : '';
  const uiF26 = exists('src/ui.js') ? read('src/ui.js') : '';
  const mainF26 = exists('src/main.js') ? read('src/main.js') : '';
  const U26 = ((D.layout || {}).ui) || {};
  const subs26 = [];
  // ① F-1 阅读层注册表：ui.js [F1:yield] 锚点 + 四类清单与 LAYOUT.ui.tourYield.layers 对账 + 拍照预览层真实存在
  {
    const y0 = uiF26.indexOf('/*F1:yield:start*/'), y1 = uiF26.indexOf('/*F1:yield:end*/');
    const region = y0 >= 0 && y1 > y0 ? uiF26.slice(y0, y1) : '';
    const mirror = Array.isArray(U26.tourYield && U26.tourYield.layers) ? U26.tourYield.layers : [];
    const registry = /globalThis\.__inkkeepReadingLayers\s*=/.test(region)
      && mirror.every(n => region.includes("'" + n + "'") || region.includes('"' + n + '"'));
    const photoLayer = /id = 'photoPreview'/.test(uiF26) && /preview\.classList\.add\('show'\)/.test(uiF26);
    const noDeadlock = !/present:\s*shown\(\s*'landmarkPlate'\s*\)\s*\}/.test(region);   // 名牌本体不得单独计层（到站即暂停=死锁，见 ui.js 注释）
    subs26.push(['①', 'F-1 阅读层注册表在位（[F1:yield] 锚点）且与 LAYOUT.ui.tourYield.layers 对账；拍照预览层真实装配；名牌本体不单独计层',
      y0 >= 0 && registry && photoLayer && noDeadlock && mirror.length === 4 && U26.tourYield && U26.tourYield.enabled === true,
      `锚点=${y0 >= 0 && y1 > y0} · 镜像 enabled=${U26.tourYield && U26.tourYield.enabled} · 分母 ${mirror.length} 类（${mirror.join('/')}）· 注册表覆盖=${registry} · 拍照预览装配=${photoLayer} · 名牌死锁=${!noDeadlock}`]);
  }
  // ② camera.js 让位链复用同一 pause/resume（禁第二条暂停路径：yieldPause 体内不得裸写 rt.hold，只许调 pause()）
  {
    const yfn = (() => { const s = camF26.indexOf('function yieldPause'); return s >= 0 ? camF26.slice(s, s + 700) : ''; })();
    const rfn = (() => { const s = camF26.indexOf('function yieldRelease'); return s >= 0 ? camF26.slice(s, s + 700) : ''; })();
    const wfn = (() => { const s = camF26.indexOf('function yieldWatch'); return s >= 0 ? camF26.slice(s, s + 900) : ''; })();
    const reuse = /pause\(\)/.test(yfn) && !/rt\.hold\s*=/.test(yfn) && /resume\(\)/.test(camF26.indexOf('if (rt.resumePending)') >= 0 ? camF26.slice(camF26.indexOf('if (rt.resumePending)'), camF26.indexOf('if (rt.resumePending)') + 700) : '');
    const settleGate = /rt\.resumePending/.test(camF26) && /RT\.settle\.secs/.test(camF26) && /RT\.settle\.frames/.test(camF26);
    const manual = /manualDuringYield/.test(camF26) && /yieldCancelManual|markYieldManual/.test(camF26);
    const watched = /TOUR\.yieldWatch\(\)/.test(camF26);
    subs26.push(['②', 'F-1 让位复用 #tourPause 同一 pause/resume 状态机（yieldPause 无裸 rt.hold 写点）+ 恢复闸读 route.settle + 手动优先标记 + 渲染循环每帧监视',
      reuse && settleGate && manual && watched,
      `复用 pause()=${/pause\(\)/.test(yfn)} 无裸hold写=${!!yfn && !/rt\.hold\s*=/.test(yfn)} · settle 闸=${settleGate} · 手动优先=${manual} · 循环挂 watch=${watched}`]);
  }
  // ③ LAYOUT.ui.tourYield 数值真源经 build_data 进数据集镜像
  {
    const ok = !!U26.tourYield && U26.tourYield.enabled === true && Array.isArray(U26.tourYield.layers) && U26.tourYield.layers.length === 4;
    subs26.push(['③', 'LAYOUT.ui.tourYield（enabled/layers）经 build_data 镜像进 data/world-data.json', ok,
      ok ? JSON.stringify(U26.tourYield) : '数据集缺 ui.tourYield（先改 src/world.js 再跑 node build_data.mjs）']);
  }
  // ④ selftest T23 判据在位且打印分母（类型×开合）、断言 running/mode/停稳恢复/手动优先
  {
    const i23 = mainF26.indexOf("add('T23'");
    const region = i23 >= 0 ? mainF26.slice(Math.max(0, i23 - 9000), i23 + 1200) : '';
    const feats = [['running===false 断言', /running === false/], ['mode 保住', /mode === 'route'/], ['状态条 已暂停', /已暂停 · 第/], ['停稳恢复', /resumePending/], ['分母打印', /分母 \$\{|\$\{(Y\.layers[^}]*|[^}]*length)[^}]*\} 类/], ['站号不回退', /station >= station0|station=\$\{s3\.station\}≥/]];
    const miss = i23 < 0 ? ['T23 本体'] : feats.filter(([, re]) => !re.test(region)).map(f => f[0]);
    subs26.push(['④', 'selftest T23 逐层开合断言在位（真 DOM 路径 + 分母打印 + 站号单调）', miss.length === 0,
      `分母 ${feats.length} 特征 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}（T23 起点 ${i23}）`]);
  }
  // ⑤ F-4 唯一锚定函数：ui.js [F4:anchor] 锚点区间内 anchorMenu 定义恰 1 处、调用 ≥3（面板/数据出处/环境），
  //    且 scene-settings 旧自算 left 夹取块已收编（不得残留第二份 overR 手算）
  {
    const a0 = uiF26.indexOf('/*F4:anchor:start*/'), a1 = uiF26.indexOf('/*F4:anchor:end*/');
    const region = a0 >= 0 && a1 > a0 ? uiF26.slice(a0, a1) : '';
    const defs = (uiF26.match(/function\s+anchorMenu\s*\(/g) || []).length;
    const calls = (uiF26.match(/anchorMenu\(/g) || []).length - defs;
    const layerCalls = /anchorPlanLayer\(/.test(uiF26) && /anchorMenu\(menu,\s*btn/.test(uiF26) && /anchorMenu\(settingsBody,\s*summary/.test(uiF26);
    const noSecondClamp = !/const overR =/.test(uiF26);
    subs26.push(['⑤', 'F-4 锚定唯一函数在位（[F4:anchor] 定义 1 处）且 面板/数据出处/环境三处消费；环境弹层旧自算夹取已收编',
      a0 >= 0 && defs === 1 && calls >= 3 && layerCalls && noSecondClamp,
      `锚点=${a0 >= 0 && a1 > a0} · 定义 ${defs} · 调用 ${calls}（阈 ≥3）· 三层接线=${layerCalls} · 残留手算=${/const overR =/.test(uiF26)}`]);
  }
  // ⑥ LAYOUT.ui.panelAnchor 数值真源镜像（enabled/maxLeftPx/maxTopPx/viewportPadPx 经 build_data 进数据集）
  {
    const PA = U26.panelAnchor;
    const ok = !!PA && PA.enabled === true && Number(PA.maxLeftPx) >= 8 && Number(PA.maxLeftPx) <= 24
      && Number(PA.maxTopPx) >= 4 && Number(PA.maxTopPx) <= 16 && Number(PA.viewportPadPx) >= 4;
    subs26.push(['⑥', 'F-4 panelAnchor 阈值（16/8/8，Material/HIG + C-1 口径）经 build_data 镜像进数据集', ok,
      ok ? JSON.stringify(PA) : 'data 缺 ui.panelAnchor 或数值越界（先改 src/world.js 再跑 node build_data.mjs）']);
  }
  // ⑦ selftest T24 判据在位：三弹层 × 真矩形 × 逐档打印 Δleft（假绿补牙——修前该判据不存在，探针见交付报告）
  {
    const i24 = mainF26.indexOf("add('T24'");
    const region = i24 >= 0 ? mainF26.slice(Math.max(0, i24 - 6500), i24 + 800) : '';
    const feats = [['Δleft/Δright 现算', /Math\.abs\(dL\)[\s\S]{0,400}Math\.abs\(dR\)/], ['rect 打印', /rectTxt24/], ['maxLeftPx 读 LAYOUT', /A\.maxLeftPx/], ['分母打印', /分母 3 层/]];
    const miss = i24 < 0 ? ['T24 本体'] : feats.filter(([, re]) => !re.test(region)).map(f => f[0]);
    subs26.push(['⑦', 'selftest T24 弹层锚定真矩形断言在位（面板/数据出处/环境 三层 + 视口分档 + 分母打印）', miss.length === 0,
      `分母 ${feats.length} 特征 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}（T24 起点 ${i24}）`]);
  }
  // ⑧ F-5 起线并入站点 1：模板不再含独立 #btnRoute（退役要退干净）；#stopList 带静态起线入口标记；
  //    ui.js 站点处理器仍走既有 tour.start('route')+jumpTo 唯一路径（不新增第二条起线代码）
  {
    const tmplF26 = exists('web/template.html') ? read('web/template.html') : '';
    const gone = !/id="btnRoute"/.test(tmplF26) && !/querySelector\('#btnRoute'\)/.test(uiF26);
    const entry = /id="stopList"[^>]*data-start-entry=/.test(tmplF26);
    const onePath = /tour\.state\.mode\s*!==\s*'route'[\s\S]{0,80}tour\.start\(\s*'route'/.test(uiF26) && /jumpTo\(\s*bid,\s*\{\s*teleport:\s*true\s*\}/.test(uiF26);
    const selfLabel = /LAYOUT\.ui\.startLine/.test(uiF26) && /idleSuffix/.test(uiF26);
    subs26.push(['⑧', 'F-5 独立起线钮退役（模板+ui.js 双无残留）、站点 1 带 data-start-entry 标记、起线复用既有唯一路径、未起线自解释标签读 LAYOUT',
      gone && entry && onePath && selfLabel,
      `btnRoute 残留=${!gone} · data-start-entry=${entry} · 既有起线路径=${onePath} · 自解释标签真源=${selfLabel}`]);
  }
  // ⑨ selftest T25 判据在位：入口真空断言（elementFromPoint）+ 可达 n/8 打印 + E-4 同源复核
  {
    const i25 = mainF26.indexOf("add('T25'");
    const region = i25 >= 0 ? mainF26.slice(Math.max(0, i25 - 8000), i25 + 500) : '';
    const feats = [['入口命中', /elementFromPoint/], ['可达打印', /可达 \$\{reach\}\/\$\{order25\.length\}/], ['btnRoute 负断言', /getElementById\('btnRoute'\) === null/], ['E4同源', /mv25\.length === mk25\.length/]];
    const miss = i25 < 0 ? ['T25 本体'] : feats.filter(([, re]) => !re.test(region)).map(f => f[0]);
    subs26.push(['⑨', 'selftest T25 起线入口/可达/E-4 断言在位（真矩形命中，非结构存在性）', miss.length === 0,
      `分母 ${feats.length} 特征 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}（T25 起点 ${i25}）`]);
  }
  // ⑩ A22⑤/A24⑥ 入口清单同步：起线一项已换成「站点 1 起线入口」，其余七+二入口原样（入口不减少红线不因 F-5 破口）
  {
    const smokeSelf26 = read('scripts/smoke.mjs');
    const entryCount = (smokeSelf26.match(/\['站点1起线入口', 'data-start-entry'\]/g) || []).length;
    const needOld = (smokeSelf26.match(/\['起线按钮', 'id="btnRoute"'\]/g) || []).length;   // 旧「起线按钮」项只许从两处 need 清单消失（本闸自身的负断言正则不计形态）
    const sync22 = entryCount >= 2 && needOld === 0;
    subs26.push(['⑩', '入口红线台账同步（A22⑤/A24⑥ 的「起线」项改挂站点 1 标记，不以删入口过闸）', sync22,
      `台账替换=${sync22}（分母 2 处 need 清单，A22⑤/A24⑥）`]);
  }
  // ⑪ 产物镜像（src 改了没出件 = 假绿，同 A17⑥/A22⑥/A24⑧/A25⑤ 纪律；F-1/F-4/F-5 特征并账）
  {
    const featDefs = [
      ['⑪a tourYield 镜像', /"tourYield"/],
      ['⑪b 阅读层注册表', /__inkkeepReadingLayers/],
      ['⑪c 让位闸', /resumePending/],
      ['⑪d 拍照预览层', /photoPreview/],
      ['⑪e T23 行', /add\('T23'/],
      ['⑪f panelAnchor 镜像', /"panelAnchor"/],
      ['⑪g 锚定唯一函数', /function anchorMenu/],
      ['⑪h T24 行', /add\('T24'/],
      ['⑪i startLine 镜像', /"startLine"/],
      ['⑪j 产物无独立起线钮', /id="stopList" data-start-entry/],
      ['⑪k T25 行', /add\('T25'/],
    ];
    const prodNoBtn = !/id="btnRoute"/.test(html);
    const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs26.push(['⑪', '十一项特征全部出现在产物 web/index.html 且独立起线钮已退役（F-1 五项 + F-4 三项 + F-5 三项）', html.length > 0 && miss.length === 0 && prodNoBtn,
      `分母 ${featDefs.length + 1} · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}${prodNoBtn ? '' : ' · 产物仍含 id="btnRoute"'}`]);
  }
  for (const [n, name, ok, detail] of subs26) console.log(`${ok ? '  ✓' : '  ✗'} A26·${n} ${name} —— ${detail}`);
  T('A26', '施工单F 收口（F-1 阅读层让位 + F-4 弹层锚定 + F-5 起线并入站点1；达成分别以浏览器 T23/T24/T25 为准）',
    subs26.length === 11 && subs26.every(s => s[2]),
    `${subs26.filter(s => s[2]).length}/${subs26.length} 项通过 · 分母 ${subs26.length}`);
}

// ── A27 施工单F·F-3 视觉降噪三处（12-01 队长 10:45 再令：F-3 从未落地，本闸判据先行）──
// 同 A22/A24/A26 纪律：本条断言「数值真源进 LAYOUT + 机制在位 + 判据存在 + 产物镜像」（存在性）；
// 达成证据在浏览器：selftest T21 F3a（名牌上三分之一真矩形）/ F3c（行进半透明四钮 elementFromPoint 命中）
//   与 T22 F3b（快照条去底无边框 + 信任文本四要素零删除 + 相邻中心距 ≥24）。
// 阈值出处（不得拍脑袋）：F-3a 上三分之一 = 队长原话；F-3b 中心距 ≥24px = Apple HIG「spacing as important
//   as size」+ WCAG 2.2 SC 2.5.8 的 24px 不交叠圆例外（docs/方法论 §D1/D2，仓内真源见 A24 头注）；
//   F-3c 行进 opacity ~0.5 = 施工单F 原文，真源 LAYOUT.ui.tourBar.travelOpacity。
{
  const uiA27 = exists('src/ui.js') ? read('src/ui.js') : '';
  const camA27 = exists('src/camera.js') ? read('src/camera.js') : '';
  const cssA27 = exists('src/ui.css') ? read('src/ui.css') : '';
  const mainA27 = exists('src/main.js') ? read('src/main.js') : '';
  const U27 = ((D.layout || {}).ui) || {};
  const subs27 = [];
  // ① F-3 三块数值真源进 LAYOUT.ui 并经 build_data 镜像进数据集
  {
    const need = [['plate', ['gap', 'centerTol', 'maxBottomRatio']], ['tourBar', ['travelOpacity']], ['snapshot', ['chromeless']]];
    const miss = need.filter(([k, fs]) => !U27[k] || fs.some(f => !(f in U27[k]))).map(([k]) => k);
    const sane = !!U27.plate && Number(U27.plate.gap) >= 0 && Number(U27.plate.gap) <= 40
      && Number(U27.plate.maxBottomRatio) >= 0.2 && Number(U27.plate.maxBottomRatio) <= 0.4
      && !!U27.tourBar && Number(U27.tourBar.travelOpacity) > 0 && Number(U27.tourBar.travelOpacity) < 1
      && !!U27.snapshot && U27.snapshot.chromeless === true;
    subs27.push(['①', 'F-3 数值真源（plate.gap/maxBottomRatio · tourBar.travelOpacity · snapshot.chromeless）经 build_data 镜像进数据集', miss.length === 0 && sane,
      `分母 ${need.length} 块 · 缺 ${miss.length}${miss.length ? '：' + miss.join(',') : ''} · 数值合理=${sane} · ${JSON.stringify({ plate: U27.plate, tourBar: U27.tourBar, snapshot: U27.snapshot })}`]);
  }
  // ② ui.js 名牌垂直锚点：读 .top 真矩形底边 + LAYOUT gap，不再按 innerHeight×anchor 悬浮中部；D2-1 水平居中保留
  {
    const i0 = uiA27.indexOf('function updateLandmarkPlate');
    const region = i0 >= 0 ? uiA27.slice(i0, i0 + 2000) : '';
    const usesTopBar = i0 >= 0 && /querySelector\(\s*'\.top'\s*\)/.test(region) && /getBoundingClientRect/.test(region) && /\.gap\b/.test(region);
    const keepsCenter = /style\.left\s*=\s*'50%'/.test(region);
    const noOldAnchor = !/0\.62/.test(region) && !/PL\.anchor/.test(region);
    subs27.push(['②', 'F-3a 名牌锚点 = 顶栏底边 + LAYOUT.ui.plate.gap（updateLandmarkPlate 现读 .top 矩形；旧 innerHeight×anchor 已退役；D2-1 水平居中保留）', usesTopBar && keepsCenter && noOldAnchor,
      `顶栏底边锚定=${usesTopBar} · 居中保留=${keepsCenter} · 旧 0.62 锚残留=${!noOldAnchor}（函数起点 ${i0}）`]);
  }
  // ③ ui.css 两段：snapshot-chromeless 只去底边框不删文本不改可见性；travel-ghost 隐边框
  {
    const sc = (cssA27.match(/body\.snapshot-chromeless \.provenance-hud\s*\{[^}]*\}/g) || []).join('');
    const noChromeCss = !!sc && /background\s*:\s*transparent/.test(sc) && /border-color\s*:\s*transparent/.test(sc) && /text-shadow/.test(sc)
      && !/display\s*:\s*none/.test(sc) && !/visibility\s*:\s*hidden/.test(sc) && !/font-size\s*:\s*0/.test(sc);
    const ghostCss = /#tourBar\.travel-ghost\s*\{[^}]*border-color\s*:\s*transparent/.test(cssA27);
    subs27.push(['③', 'F-3b ui.css body.snapshot-chromeless .provenance-hud 去底去框 + text-shadow 托可读（禁 display/visibility 藏文本）；F-3c #tourBar.travel-ghost 隐边框', noChromeCss && ghostCss,
      `snapshot 段=${noChromeCss}（命中 ${(cssA27.match(/body\.snapshot-chromeless/g) || []).length} 处）· travel-ghost 段=${ghostCss}`]);
  }
  // ④ camera.js 行进相位半透明接线：sync() 内 toggle travel-ghost，opacity 由 LAYOUT 参与运算（非硬编码）
  {
    const s = camA27.indexOf('function sync()');
    const e = camA27.indexOf('function takeover', s);
    const region = s >= 0 && e > s ? camA27.slice(s, e) : '';
    const wired = /classList\.toggle\('travel-ghost'/.test(region) && /LAYOUT\.ui\.tourBar/.test(region) && /travelOpacity/.test(region) && /style\.opacity\s*=\s*dim \? String\(dimOp\) : ''/.test(region);
    const noHard = !/style\.opacity\s*=\s*['"]0\.5/.test(region);
    subs27.push(['④', 'F-3c camera.js sync() 行进态接线（travel 布尔驱动 travel-ghost + opacity 读 LAYOUT.ui.tourBar.travelOpacity 参与运算；dwell/暂停复位）', s >= 0 && wired && noHard,
      `sync 区间=${s >= 0 && e > s} · 接线=${wired} · 硬编码残留=${!noHard}`]);
  }
  // ⑤ selftest 真矩形行在位：T21 F3a/F3c + T22 F3b（达成证据 = 浏览器逐档 rect，非结构存在性）
  {
    const feats = [['F3a行', /F3a名牌上三分之一/], ['maxBottomRatio 读 LAYOUT', /maxBottomRatio/], ['F3b行', /F3b快照去底/], ['F3c行', /F3c行进半透明可点/], ['四钮命中清单', /tourPrev[\s\S]{0,80}tourNext[\s\S]{0,80}tourExit/], ['getComputedStyle 实测', /getComputedStyle\(bar3c\)/]];
    const miss = feats.filter(([, re]) => !re.test(mainA27)).map(f => f[0]);
    const denom3 = /F3a名牌上三分之一[\s\S]{0,900}(rect|视口)/.test(mainA27) && /F3b快照去底[\s\S]{0,1200}分母/.test(mainA27) && /F3c行进半透明可点[\s\S]{0,700}四钮命中/.test(mainA27);
    subs27.push(['⑤', 'selftest F-3 三行判据在位（真矩形 + elementFromPoint + 每行分母打印）', miss.length === 0 && denom3,
      `分母 ${feats.length} 特征 · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''} · 三行分母打印=${denom3}`]);
  }
  // ⑥ 产物镜像（src 改了没出件 = 假绿，同 A17⑥/A22⑥/A24⑧/A25⑤/A26⑪ 纪律）
  {
    const featDefs = [
      ['⑥a plate 阈值镜像', /"maxBottomRatio"/],
      ['⑥b tourBar 镜像', /"travelOpacity"/],
      ['⑥c snapshot 镜像', /"chromeless":\s*true/],
      ['⑥d travel-ghost 接线', /travel-ghost/],
      ['⑥e snapshot-chromeless css', /body\.snapshot-chromeless \.provenance-hud/],
      ['⑥f F3a 行', /F3a名牌上三分之一/],
      ['⑥g F3b 行', /F3b快照去底/],
      ['⑥h F3c 行', /F3c行进半透明可点/],
    ];
    const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs27.push(['⑥', '八项特征全部出现在产物 web/index.html', html.length > 0 && miss.length === 0,
      `分母 ${featDefs.length} · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  // ⑦ 环绕视角迁主控组（12-01 队长 10:45 截图令：视角模式不该埋进环境弹层，紧跟「全岛俯瞰」放主控件条）：
  //    toggle 改 container 签名；settingsBody 只剩 4 个 toggle；cruise 挂 bar 且 insertBefore 定序；
  //    aria-pressed 语义原样（initial 入参不删）；旧签名调用不得残留（移动非复制、非删除）。
  {
    const sig = /function\s+toggle\(\s*container\s*,\s*label/.test(uiA27);
    const env4 = (uiA27.match(/toggle\(\s*settingsBody\s*,/g) || []).length;
    const cruiseBar = /toggle\(\s*bar\s*,\s*'环绕视角'/.test(uiA27) && /bar\.insertBefore\(\s*cruise\s*,\s*settings\s*\)/.test(uiA27);
    const noOld = !/toggle\(\s*'环绕视角'/.test(uiA27);
    const aria = /setAttribute\(\s*'aria-pressed'\s*,\s*String\(\s*initial\s*\)\s*\)/.test(uiA27);
    subs27.push(['⑦', '环绕视角 = bar 主控钮（toggle(bar) + insertBefore 定序紧跟全岛俯瞰）；环境弹层 4 toggle；aria-pressed 语义保留；旧弹层签名调用零残留（移动非删除）', sig && env4 === 4 && cruiseBar && noOld && aria,
      `toggle(container) 签名=${sig} · settingsBody 调用 ${env4}（阈 =4）· bar 挂载+定序=${cruiseBar} · 旧签名残留=${!noOld} · aria-pressed=${aria}`]);
  }
  // ⑧ 环绕迁移的产物镜像 + D01/D02 弹层分母同账（5→4 只许随迁移改，不许随口感改）
  {
    const featDefs = [
      ['⑧a ui.js bar 挂载', /toggle\(\s*bar\s*,\s*'环绕视角'/],
      ['⑧b 定序 insertBefore', /bar\.insertBefore\(\s*cruise\s*,\s*settings\s*\)/],
      ['⑧c T21 弹层分母 4', /sbBtns\.length === 4/],
      ['⑧d F3d 行', /F3d环绕主控/],
    ];
    const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs27.push(['⑧', '环绕迁移四项特征出现在产物 web/index.html', html.length > 0 && miss.length === 0,
      `分母 ${featDefs.length} · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  for (const [n, name, ok, detail] of subs27) console.log(`${ok ? '  ✓' : '  ✗'} A27·${n} ${name} —— ${detail}`);
  T('A27', '施工单F·F-3 视觉降噪 + 环绕视角主控收口（F-3a 名牌贴顶栏下+上三分之一 / F-3b 快照条去底无边框不删文本 / F-3c 行进半透明且四钮可点 / 环绕视角迁主控；达成以浏览器 T21/T22 真矩形为准）',
    subs27.length === 8 && subs27.every(s => s[2]),
    `${subs27.filter(s => s[2]).length}/${subs27.length} 项通过 · 分母 ${subs27.length}`);
}

// ── A28 施工单H（12-02 队长三图令）·H-2 面板瘦身 + 学习助手承接条目 · H-1 引导步骤条回跳 ──
// 判据源 = web/template.html 面板区 / src/ui.js [H2:feed] / src/assistant-ui.js [H2:list] / LAYOUT.ui.onboarding /
//   src/main.js selftest T26 真矩形与真点击（达成证据在浏览器：360/375/1440 三档回执）。
// 红线：迁移≠删除（入口不减）、不做假装能聊的输入框、信任信号行不动、命中区 44/24 口径（C-8 同条硬前提）。
{
  const tmplH2 = exists('web/template.html') ? read('web/template.html') : '';
  const uiH2 = exists('src/ui.js') ? read('src/ui.js') : '';
  const asstH2 = exists('src/assistant-ui.js') ? read('src/assistant-ui.js') : '';
  const mainH2 = exists('src/main.js') ? read('src/main.js') : '';
  const vbH2 = exists('tools/verify_browser.mjs') ? read('tools/verify_browser.mjs') : '';
  const subs28 = [];
  // ① H-2 面板瘦身：.plan 区 = 移动方式 + 站点列表，#planBody 已迁出；btnAssistant 顶栏入口常驻（入口不减）
  {
    const ps = tmplH2.indexOf('<div class="plan" id="plan"');
    const pe = tmplH2.indexOf('<div class="toast"', ps);
    const panel = ps >= 0 && pe > ps ? tmplH2.slice(ps, pe) : '';
    const slim = ps >= 0 && pe > ps && !panel.includes('id="planBody"') && /id="movePick"/.test(panel) && /id="stopList"/.test(panel);
    const entrance = /id="btnAssistant"/.test(tmplH2);
    subs28.push(['①', 'H-2 今日路线面板只剩移动方式+站点列表（#planBody 迁出）；学习助手顶栏入口常驻', slim && entrance,
      `面板锚点切片=${ps >= 0 && pe > ps} · 面板含#planBody=${panel.includes('id="planBody"')}（期望 false）· #movePick=${/id="movePick"/.test(panel)} · #stopList=${/id="stopList"/.test(panel)} · #btnAssistant=${entrance}`]);
  }
  // ② H-2 唯一投喂通道：refreshUI 不再直写 #planBody；计划结果经 [H2:feed] 单点喂给助手页（迁移不是第二份公式）
  {
    const f0 = uiH2.indexOf('/*H2:feed:start*/'), f1 = uiH2.indexOf('/*H2:feed:end*/');
    const region = f0 >= 0 && f1 > f0 ? uiH2.slice(f0, f1) : '';
    const has = /__inkkeepPlanFeed/.test(region) && /__inkkeepAssistantRenderItems/.test(region);
    const noOld = !/\$\('#planBody'\)\.innerHTML/.test(uiH2);
    subs28.push(['②', 'H-2 ui.js [H2:feed] 唯一投喂在位 · $(\'#planBody\').innerHTML 直写退役', f0 >= 0 && f1 > f0 && has && noOld,
      `锚点=${f0 >= 0 && f1 > f0} · __inkkeepPlanFeed=${/__inkkeepPlanFeed/.test(region)} · renderItems调用=${/__inkkeepAssistantRenderItems/.test(region)} · 旧直写残留=${!noOld}`]);
  }
  // ③ H-2 助手页=条目列表且零对话控件：[H2:list] 区含同名 #planBody 容器（T11 分母同点）+ form/input/发送全退役
  //    + N1 互斥（open→collapsePlan、__inkkeepAssistantClose 导出）原样保留 + 文案「按你的进度」
  {
    const l0 = asstH2.indexOf('/*H2:list:start*/'), l1 = asstH2.indexOf('/*H2:list:end*/');
    const listRegion = l0 >= 0 && l1 > l0 ? asstH2.slice(l0, l1) : '';
    const hasList = l0 >= 0 && l1 > l0 && /id="planBody"/.test(listRegion) && /renderItems/.test(asstH2);
    const noChat = !/<form/.test(asstH2) && !/cyAssistantInput/.test(asstH2) && !/cyAssistantSend/.test(asstH2);
    const n1 = /__inkkeepAssistantClose\s*=\s*close/.test(asstH2) && /collapsePlan/.test(asstH2);
    const copy = /按你的进度/.test(asstH2);
    subs28.push(['③', 'H-2 助手 overlay=条目页（#planBody 同名迁移）· 无假装对话的控件 · N1 互斥保留 · 进度文案在位', hasList && noChat && n1 && copy,
      `锚点=${l0 >= 0 && l1 > l0} · #planBody=${/id="planBody"/.test(listRegion)} · renderItems=${/renderItems/.test(asstH2)} · 对话控件残留=${!noChat} · N1=${n1} · 文案=${copy}`]);
  }
  // ④ selftest T26 判据在位 + verify_browser 分母同步（施工单D⑦同纪律：每加一行同改两处）
  {
    const t26 = /add\('T26'/.test(mainH2);
    const exp = /total:\s*28,\s*pass:\s*28/.test(vbH2);
    subs28.push(['④', 'selftest T26（施工单H 真点击/真矩形判据）在位 + verify EXPECTED 28', t26 && exp,
      `add('T26')=${t26} · verify 分母26=${exp}`]);
  }
  // ⑤ 产物镜像（src 改了没出件 = 假绿，A17⑥ 同式）
  {
    const featDefs = [
      ['⑤a feed 通道', /__inkkeepAssistantRenderItems/],
      ['⑤b 进度文案', /按你的进度/],
      ['⑤c 无假对话输入', !html.includes('cyAssistantInput')],
      ['⑤d 面板无 planBody 直写', !/\$\('#planBody'\)\.innerHTML/.test(html)],
      ['⑤e T26 行', /add\('T26'/],
      ['⑤f 模板面板无 #planBody', (() => { const s = html.indexOf('<div class="plan" id="plan"'); const e = html.indexOf('<div class="toast"', s); return s >= 0 && e > s && !html.slice(s, e).includes('id="planBody"'); })()],
    ];
    const miss = html ? featDefs.filter(f => (typeof f[1] === 'boolean' ? !f[1] : !f[1].test(html))).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs28.push(['⑤', '施工单H-2 六项特征出现在产物 web/index.html', html.length > 0 && miss.length === 0,
      `分母 ${featDefs.length} · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  // ⑥ H-1 步骤条可点回跳 + 节奏默认关（施工单H·H-1 + 群反馈 A5：两次独立试玩都在读完前被自动跳走）：
  //    LAYOUT.ui.onboarding 数值真源（autoAdvance 必须默认 false；dwellMs 进 LAYOUT 不写死）；
  //    [H1:dots] 区渲染 button[data-step] 且经 gotoStep 路由；自动推进只认 LAYOUT 开关（旧 1900ms 写死必须绝迹）。
  {
    const O = ((D.layout || {}).ui || {}).onboarding || null;
    const oOk = !!O && O.autoAdvance === false && Number.isFinite(Number(O.dwellMs)) && Number(O.dwellMs) >= 1500
      && Number.isInteger(O.stepCount) && O.stepCount >= 3 && O.hitTouchPx === 44 && O.hitDeskPx === 24;
    const s0 = uiH2.indexOf('/*H1:dots:start*/'), s1 = uiH2.indexOf('/*H1:dots:end*/');
    const dotsRegion = s0 >= 0 && s1 > s0 ? uiH2.slice(s0, s1) : '';
    const dotsBtn = s0 >= 0 && /<button class="mia-step[\s\S]{0,120}?data-step="/.test(dotsRegion) && /gotoStep/.test(dotsRegion);
    const timerGate = /OB\.autoAdvance === true/.test(uiH2) && !/setTimeout\(showRead, 1900\)/.test(uiH2);
    const probe = /__inkkeepOnboarding/.test(uiH2);
    subs28.push(['⑥', 'H-1 LAYOUT.ui.onboarding 数值真源（autoAdvance=false 默认关）+ [H1:dots] 步骤钮渲染 + 自动推进只认 LAYOUT 开关 + 探针导出', oOk && dotsBtn && timerGate && probe,
      `onboarding=${JSON.stringify(O)} · 锚点=${s0 >= 0 && s1 > s0} · button[data-step]+gotoStep=${dotsBtn} · 旧 1900ms 写死残留=${/setTimeout\(showRead, 1900\)/.test(uiH2)} · autoAdvance 闸=${/OB\.autoAdvance === true/.test(uiH2)} · 探针=${probe}`]);
  }
  // ⑦ H-1 命中区口径（透明 padding 撑命中，视觉小横杠不放大）：ui.css coarse ≥44 / fine ≥24 双档 + ::before 视觉条仍 3px
  {
    const cssH2 = exists('src/ui.css') ? read('src/ui.css') : '';
    const desk = /\.mia-step\{[^}]*min-height:24px[^}]*min-width:24px/.test(cssH2);
    const touch = /@media\(pointer:coarse\)\{[\s\S]*?\.mia-step\{[^}]*min-height:44px[^}]*min-width:44px/.test(cssH2);
    const pad = /\.mia-step\{[^}]*padding:10px 14px/.test(cssH2);
    const visual = /\.mia-step::before\{[^}]*height:3px/.test(cssH2);
    subs28.push(['⑦', 'H-1 步骤点命中区双档在位（coarse ≥44 / fine ≥24，透明 padding 撑命中、视觉条经 ::before 保持 3px 高）', desk && touch && pad && visual,
      `fine24=${desk} · coarse44=${touch} · 透明padding=${pad} · 视觉条3px=${visual}`]);
  }
  // ⑧ H-1 产物镜像
  {
    const featDefs = [
      ['⑧a onboarding 镜像', /"onboarding"/],
      ['⑧b 步骤钮渲染', /data-step=/],
      ['⑧c gotoStep 路由', /gotoStep/],
      ['⑧d 探针导出', /__inkkeepOnboarding/],
      ['⑧e 命中区 css', /\.mia-step::before/],
    ];
    const miss = html ? featDefs.filter(([, re]) => !re.test(html)).map(f => f[0]) : featDefs.map(f => f[0] + '(无产物)');
    subs28.push(['⑧', '施工单H-1 五项特征出现在产物 web/index.html', html.length > 0 && miss.length === 0,
      `分母 ${featDefs.length} · 缺 ${miss.length}${miss.length ? '：' + miss.join('，') : ''}`]);
  }
  for (const [n, name, ok, detail] of subs28) console.log(`${ok ? '  ✓' : '  ✗'} A28·${n} ${name} —— ${detail}`);
  T('A28', '施工单H 收口（H-2 面板瘦身+学习助手承接条目 · H-1 步骤条可点回跳+节奏默认关；达成以浏览器 T26 真点击 + 三档截图为准）',
    subs28.length === 8 && subs28.every(s => s[2]),
    `${subs28.filter(s => s[2]).length}/${subs28.length} 项通过 · 分母 ${subs28.length}`);
}

console.log(`\n${fail ? '❌' : '✅'} 冒烟结果：通过 ${pass} · 失败 ${fail} · 共 ${pass + fail}`);
// 说明只针对「真正红了的那条」打印。
// 为什么不用 if (fail) 直接写死一句：11-27 实测就是这样误导过一次——
// 脚注永远说 A5 红，而 A5 早已转绿、当时红的是 A7。解释跟着状态漂移，读的人就被带偏。
if (fail) for (const id of failed) {
  const why = KNOWN_RED[id];
  console.log(`说明：${id} 红＝${why || '非预期红灯，需排查'}`);
}
process.exit(fail ? 1 : 0);
