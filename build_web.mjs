// build_web.mjs — 模块拼装 + 数据内联 + 出件自查
// 用法：node build_web.mjs   →  web/index.html（与 web/models 一起部署；使用 HTTP 预览）
//
// 2026-11-25 起改为模块拼装：源码按五条并行开发线拆在 src/，本脚本按 MANIFEST 顺序拼回
// 同一个单文件产物。产物形态不变（模型仅从同源读取、零凭证、零后端、数据构建期内联），
// 所以拼装必须与拆分前逐字节等价 —— 见 tools/verify_split.mjs 的等价性验证。
//
// 模块归属（详见 docs/MODULES.md 与任务板 v0.4）：
//   M1 数据层   = build_data.mjs + data/world-data.json（不在 src 里，接口就是这份 JSON 的 schema）
//   M2 世界层   = src/world.js   建筑几何、材质、关系边渲染、亮度映射
//   M3 相机层   = src/camera.js  轨道相机、拾取、渲染循环（导览 C-13 加在这里）
//   M4 界面层   = src/ui.js + src/ui.css  今日路线、方法卡、出处面板、拍照（C-12/C-15）
//   M5 内核与对话 = src/kernel.js  SM-2、信号契约、apply*（对话应答引擎 C-14 加在这里）
//   装配        = src/main.js    window.inkkeep 演示钩子；各模块通过 UMD 挂载自己的全局入口
import fs from 'node:fs';

const SHELL = 'web/template.html';
const OUT = 'web/index.html';

// 顺序即原文件的代码顺序，改动顺序会改变产物语义 —— 不要重排。
const MANIFEST = [
  ['/*__CSS__*/', 'src/ui.css'],
  ['/*__LAYER2_CSS__*/', 'src/layer2.css'],
  ['/*__ASSISTANT_CSS__*/', 'src/assistant.css'],
  ['//__THREE__', 'src/three.bundle.js'],   // C-01：three.js 构建期内联，产物零外部请求
  ['//__KERNEL__', 'src/kernel.js'],
  ['//__PATH__', 'src/path.js'],
  ['//__ASSISTANT__', 'src/assistant.js'],
  ['//__DATA_PORT__', 'src/data-port.js'],
  ['//__PATH_CONFIG__', 'src/path-config.js'],
  ['//__WORLD__', 'src/world.js'],
  ['//__CAMERA__', 'src/camera.js'],
  ['//__UI__', 'src/ui.js'],
  ['//__METHODS__', 'src/methods.js'],   // 嵌套在 ui.js 内：必须排在 __UI__ 之后才会被替换
  ['//__LAYER2_UI__', 'src/layer2-ui.js'],
  ['//__ASSISTANT_UI__', 'src/assistant-ui.js'],
  ['//__MAIN__', 'src/main.js'],
];

// 把 src/ 拼回模板文本（未注入数据）。导出给验证脚本复用。
export function compose() {
  if (!fs.existsSync(SHELL)) throw new Error(`缺页面壳 ${SHELL}`);
  let html = fs.readFileSync(SHELL, 'utf8');
  for (const [marker, file] of MANIFEST) {
    if (!html.includes(marker)) throw new Error(`壳里缺占位符 ${marker}`);
    if (!fs.existsSync(file)) throw new Error(`缺模块文件 ${file}`);
    const body = fs.readFileSync(file, 'utf8').replace(/\n$/, '');
    if (file.endsWith('.js') && /<\/script\s*>/i.test(body)) {
      throw new Error(`JavaScript 模块含 HTML </script> 结束标签：${file}`);
    }
    html = html.replace(marker, () => body);   // 函数形式：避免 $& 等替换序列被误解析
  }
  return html;
}

function build() {
  const data = fs.readFileSync('data/world-data.json', 'utf8');
  const raw = JSON.parse(data);

  let html = compose();
  if (!html.includes('__DATA__')) throw new Error(`壳里没有 __DATA__ 占位符：${SHELL}`);
  html = html.replace('__DATA__', () => data.trim());
  if (html.includes('__DATA__')) throw new Error('占位符未替换干净');

  // 出件自查：本地绝对路径、凭证键名、本机回环地址 —— 命中即拒绝出件（覆盖全部模块，因为扫的是拼装后的成品）
  const banned = [
    /[A-Za-z]:[\\/]{1,2}(?:Users|OldObsidianVault|research_workspace)/i,
    /app_key|access_secret|Access Secret|password\s*[:=]/i, // repo-scan:allow
    /127\.0\.0\.1|localhost:\d/,
  ];
  const hits = banned.map((re, i) => ({ re, i, at: html.search(re) })).filter(x => x.at >= 0);
  if (hits.length) throw new Error(`敏感/本地内容命中，拒绝出件：${hits.map(x => x.re).join(' , ')}`);

  fs.writeFileSync(OUT, html, 'utf8');
  // M-12 landmarkNotes 随件分发：data/landmarks.json 原样复制为同源子资源 web/landmarks.json
  // （与 world-data 的知乎 items 物理分层：不同文件、不同渲染通道；缺文件则界面自动不显示名牌）
  if (fs.existsSync('data/landmarks.json')) fs.copyFileSync('data/landmarks.json', 'web/landmarks.json');
  else if (fs.existsSync('web/landmarks.json')) fs.rmSync('web/landmarks.json');
  const kb = (fs.statSync(OUT).size / 1024).toFixed(1);
  console.log(`✅ ${OUT} · ${kb} KB · 同源模型 + 内联数据（数据 ${raw.buildings.length} 座建筑 / ${raw.stats.items} 条知乎内容 / ${raw.links.length} 条共现关系）`);
  console.log(`   抓取时间 ${raw.source.fetchedAt} · CLI ${raw.source.cliVersion}`);
  console.log(`   拼装来源：${MANIFEST.map(m => m[1]).join(' + ')}（顺序敏感）`);
}

// 直接执行才出件；被 import 时只暴露 compose()
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('build_web.mjs')) build();
