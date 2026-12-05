// tools/repo_scan.mjs — 进仓前的仓库级脱敏闸 repo-scan:allow
// 为什么需要它：build_web.mjs 里的敏感扫描只覆盖产物 web/index.html，不覆盖 src/ scripts/ docs/ 这些要进仓的文件。
// 用法：node tools/repo_scan.mjs [路径...]     不给参数时扫默认进仓集
// 退出码非 0 = 有禁进仓命中。
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

// 修于 11-26：原默认集只列了 docs/contracts，漏掉根 *.md、docs/*.md、plugin/、tests/、prototype/、web/template.html
// 共 26 个实际进仓的文件不受闸保护（含"plugin/methods.json 禁绝对路径"这条规则本该管的对象）。
// 现改为：整仓扫描，只跳过 .git 与本机专用件。
const DEFAULT_SET = ['.'];
const SKIP_DIRS = ['.git', 'node_modules'];
// 这些文件留在本机，不进仓：调试链路（127.0.0.1 截图接收器 / 本机预览服务 _preview.mjs）与旧构建路径
const PUSH_EXCLUDE = ['tools/snap_receiver.mjs', 'tools/build_web.legacy.mjs', 'web/template.pre-split.html', '_tmp_template_before.html', '_tmp_index_before.html', '_tmp_index_legacy.html', '_tmp_index_baseline_v0.7.html', '_tmp_index_baseline_v0.8.html', '_preview.mjs'];

// 行内豁免：写 `repo-scan:allow` 的行不被判为命中（用于扫描器自身与构建脚本里的"禁止模式定义"本身）
const ALLOW = /repo-scan:allow/;

const RULES = [
  ['本机绝对路径', /([A-Za-z]:[\\/]{1,2}(?:Users|research_workspace|OldObsidianVault|Temp))|\/home\/[a-z]+\/[A-Z]/g, '禁进仓：改成相对路径或 docs/ 引用'],
  // 凭证：按形态识别，不按字段名猜。sk- / JWT / 私钥头 / 独立 32–40 位十六进制 / 长 Bearer。
  // 裸十六进制不单列规则（那是哈希形态，会命中 API 返回的 SearchHashId）；只在键名锚定那条里查。
  ['凭证形态', /(app_key|access_secret|Access Secret|ghp_[A-Za-z0-9]{6,}|gho_[A-Za-z0-9]{6,}|sk-[A-Za-z0-9]{12,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|password\s*[:=]|Bearer\s+[A-Za-z0-9._-]{20,})/g, '禁进仓：凭证只走本机密钥链'],
  // 裸十六进制不是密钥（那是哈希，会命中 API 返回的 SearchHashId / work_id）。
  // 只有当它出现在 apiKey / secret / token / credential 这类键名旁边时，才按凭证处理。
  ['密钥形态（键名锚定）', /["']?(api[_-]?key|secret|token|credential|access[_-]?key)["']?\s*[:=]\s*["']?[0-9a-f]{24,40}["']?/gi, '禁进仓：疑似密钥值，改成环境变量引用'],
  ['本机回环地址', /(127\.0\.0\.1|localhost:\d)/g, '禁进仓：调试链路不得进交付物'],
  // 【公开快照说明】主干仓在此处有一条"成员实名与账号"逐人枚举规则；名单本身是敏感项，不随本快照分发，
  // 因此**本快照没有这一类检测**（不是弱版，是没有）。通用 @ 提及/句柄形态的正则实测会误伤 CSS 的
  // @keyframes / @media 与三方许可头 @license，属于假阳性闸，故不采用。
  // 结论：脱敏是否到位，在公开快照侧靠"装配时排除 + 人工读行"保证；闸的强度以主干仓为准。
  ['微信侧来源痕迹', /(wxid|chatroom|微信群|微信记录)/g, '禁进仓：来源标注写"团队协作文档"即可'],
  // 【公开快照说明】主干仓在此处有一条"内部体系用语"枚举规则；被检测的词表本身就是内部协作细节，
  // 不随本快照分发，因此**本快照没有这一类检测**。同理见上一条"成员实名与账号"。
  ['邮箱形态', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '需改：个人邮箱不进仓'],
];

// 存量债（11-26 拓宽扫描时暴露，均为本闸建立之前已入仓的内容）：报警但不失败。
// 为什么不干脆整类放行：那样「是否推公开仓库」一旦裁定通过，实名与内部用语就随仓出去，闸形同虚设。
// 处置条件：决定推公开仓库之前，这些文件必须改成角色名或移出进仓集；不公开则作为队内史料保留。
const LEGACY = {
  'README.md': ['成员实名与账号'],
  'CONTRIBUTING.md': ['成员实名与账号'],
  'docs/TASKS.md': ['成员实名与账号', '内部体系用语'],
  'docs/ASSETS.md': ['成员实名与账号', '内部体系用语'],
  'docs/COLLABORATION.md': ['成员实名与账号'],
  'docs/decisions.md': ['成员实名与账号', '内部体系用语'],
  'docs/meeting-2026-11-23.md': ['成员实名与账号'],
  'docs/meeting-2026-11-23-voice.md': ['成员实名与账号', '内部体系用语'],
  'plugin/manifest.json': ['成员实名与账号'], // 命中处是仓库自身地址
};
const isLegacy = (f, rule) => (LEGACY[f] || []).includes(rule);
// 压缩/内联产物（three.js bundle、打包 main.js）对"密钥形态（键名锚定）"豁免：
// 这里只对该一条规则豁免（键名锚定仍可能命中内联 JSON 里的示例值），其它规则照常生效——不是给压缩件开总免检。
const BUNDLE_RULES = new Set(['密钥形态（键名锚定）']);
const BUNDLE_FILES = [/three\.bundle\.js$/, /vendor\//];


const norm = p => p.replace(/\\/g, '/').replace(/^\.\//, '');
// 忽略集 = git 自己的判定（.gitignore 等），不是本工具另写一份目录名单。
// 教训（12-01 三次踩同一坑）：本工具原先走文件系统，把 verify_browser 刚产出的 screenshots/*.json 回执
// 算成「禁进仓·本机绝对路径」，三次得出「分支不能推」的假结论——而那些文件既未跟踪也已被 .gitignore 排除。
// 判据与交付物口径对齐 git，才是「会不会被推出去」的真问题。
const IGNORED = (() => {
  try {
    // core.quotePath=false：git 默认把非 ASCII 文件名八进制转义并加引号输出，
    // 本仓中文文件名是常态——不关掉就会让所有中文名忽略件匹配不上，忽略集形同虚设（12-02 实证）。
    return new Set(execSync('git -c core.quotePath=false ls-files --others --ignored --exclude-standard --directory', { encoding: 'utf8' })
      .split('\n').map(norm).filter(Boolean));
  } catch { return new Set(); }
})();
const isIgnored = rel => IGNORED.has(rel) || IGNORED.has(rel + '/')
  || [...IGNORED].some(d => d.endsWith('/') && rel.startsWith(d));
const walk = p => {
  const st = fs.statSync(p);
  if (st.isDirectory()) {
    const here = norm(p);
    if (here !== '.' && SKIP_DIRS.some(d => here === d || here.startsWith(d + '/'))) return [];
    if (here !== '.' && isIgnored(here)) return [];
    return fs.readdirSync(p).flatMap(f => walk(path.join(p, f)));
  }
  const rel = norm(p);
  if (isIgnored(rel)) return [];
  return /\.(js|mjs|json|html|css|md|txt)$/.test(p) ? [rel] : [];
};

const targets = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_SET;
const files = targets.flatMap(t => fs.existsSync(t) ? walk(t) : []);
if (!files.length) { console.log('❌ 没找到任何待扫文件'); process.exit(2); }

const report = [];
const debt = [];
const excludedSeen = [];
for (const f of files) {
  if (PUSH_EXCLUDE.some(x => f.replace(/\\/g, '/').endsWith(x))) { excludedSeen.push(f); continue; }
  const text = fs.readFileSync(f, 'utf8');
  const lines = text.split('\n');
  if (ALLOW.test(lines[0])) continue;                       // 文件级豁免
  for (const [name, re, action] of RULES) {
    const hits = [];
    const bundleExempt = BUNDLE_RULES.has(name) && BUNDLE_FILES.some(re2 => re2.test(f));
    if (bundleExempt) continue;
    lines.forEach((ln, i) => { re.lastIndex = 0; if (!ALLOW.test(ln) && re.test(ln)) hits.push(`L${i + 1}: ${ln.trim().slice(0, 70)}`); });
    if (hits.length) (isLegacy(f, name) ? debt : report).push({ file: f, rule: name, action, count: hits.length, sample: hits.slice(0, 3) });
  }
}
if (excludedSeen.length) console.log(`ℹ 已按进仓排除清单跳过：${excludedSeen.join(' , ')}`);

console.log(`扫描 ${files.length} 个文件\n`);
if (!report.length && !debt.length) { console.log('✅ 无命中，可进仓'); process.exit(0); }
for (const r of report) {
  console.log(`❌ ${r.file}  —— ${r.rule} × ${r.count}  【${r.action}】`);
  r.sample.forEach(s => console.log(`      ${s}`));
}
for (const r of debt) {
  console.log(`⚠️ 存量 ${r.file}  —— ${r.rule} × ${r.count}  【闸建立前已入仓，不计失败；推公开仓库前必须处置】`);
  r.sample.slice(0, 1).forEach(s => console.log(`      ${s}`));
}
const hard = report.filter(r => /禁进仓/.test(r.action));
console.log(`\n汇总：新命中 ${report.length} 类（禁进仓 ${hard.length} 类、需改 ${report.length - hard.length} 类）· 存量债 ${debt.length} 类`);
console.log(hard.length ? '结论：存在禁进仓项，处置后才能 push。' : report.length ? '结论：仅需改项处理。' : `结论：可进仓${debt.length ? '（存量债见上，公开仓库前处置）' : ''}。`);
process.exit(hard.length ? 1 : report.length ? 1 : 0);
