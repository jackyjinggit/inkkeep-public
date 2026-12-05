// tools/pr_hygiene.mjs — 开 PR / 合并前的分支起点闸（pr-hygiene:allow）
// 为什么需要它：12-02 与 12-03 两次同类事故，都是**分支起点选错**——记账/文档分支从集成分支上切出，
// 于是 PR 标题写着 A、实际把 B 一起合进主干并上线。靠"记得跑 git log 确认"已经证明不够（我自己第二次栽进去），
// 所以把可机械判定的三条指纹钉成闸。
//
// 用法：node tools/pr_hygiene.mjs [--title "<PR 标题>"] [--base origin/main]
// 退出码：0 = 通过；1 = 违规（禁止合并）；2 = 无法判定（如取不到 base ref）。
//
// 三条判据（任一命中即失败）：
//   ① 范围内出现 **merge commit** —— 功能分支应当是线性提交，出现 merge 就说明起点不是干净的 base 尖端。
//   ② 范围内出现**多个作者** —— 一个 PR 只应承载一个人的工作（署名与责任必须可追）。
//   ③ **标题语义与改动面不符** —— 标题是 chore(release)/docs/chore(ci) 这类记账或文档单，
//      却动了 src/ 或 web/ 的功能件：这正是 #58（docs PR 带进 6 个 intro 提交）与 #69（基线单带进 #67/#68）的指纹。
import { execSync } from 'node:child_process';

const argv = process.argv.slice(2);
const titleIdx = argv.indexOf('--title');
const title = titleIdx >= 0 ? (argv[titleIdx + 1] || '') : (process.env.PR_TITLE || '');
const baseIdx = argv.indexOf('--base');
const BASE = baseIdx >= 0 ? (argv[baseIdx + 1] || 'origin/main') : 'origin/main';

const sh = cmd => { try { return execSync(cmd, { encoding: 'utf8' }).trim(); } catch { return null; } };
const head = sh('git rev-parse --short HEAD');
const baseSha = sh(`git rev-parse ${BASE}`);
if (!baseSha) { console.log(`⚠️ 取不到 ${BASE}（先 git fetch）——无法判定，禁止当作已通过`); process.exit(2); }

const range = `${BASE}..HEAD`;
const count = Number(sh(`git rev-list --count ${range}`) || '0');
console.log(`pr_hygiene · HEAD=${head} · base=${BASE}(${baseSha.slice(0, 7)}) · 范围内提交 ${count} 个`);
if (count === 0) { console.log('✅ 范围内无提交（分支等于 base），无事可判'); process.exit(0); }

// 注意：Windows 下 execSync 走 cmd.exe，`--pretty` 里出现 `|` 会被当成管道（12-04 实测踩到，
// 三条判据全部因崩溃而"假红"）。故字段分隔一律用 %x09（制表符），不用任何 shell 元字符。
const commits = sh(`git log ${range} --pretty=format:%h%x09%an%x09%P%x09%s`)
  .split('\n').filter(Boolean).map(l => {
    const [sha, an, parentsField, ...rest] = l.split('\t');
    return { sha, an, parents: (parentsField || '').trim().split(/\s+/).filter(Boolean), s: rest.join('\t') };
  });
const merges = commits.filter(c => c.parents.length > 1);
const authors = [...new Set(commits.map(c => c.an))];

const violations = [];
if (merges.length) violations.push(`① 范围内有 merge commit ${merges.map(m => m.sha).join(',')} —— 分支起点不是干净的 base 尖端`);
if (authors.length > 1) violations.push(`② 范围内有多个作者（${authors.join(' / ')}）—— 一个 PR 只承载一个人的工作`);

const bookkeeping = /chore\(release\)|chore\(ci\)|docs\(|^docs|基线|记账|任务板|PRD/i.test(title);
const touchedRaw = sh(`git diff --name-only ${BASE}...HEAD`) || '';
const touched = touchedRaw.split('\n').filter(Boolean);
const functional = touched.filter(f => /^(src|tests|scripts\/smoke\.mjs|tools\/verify)/.test(f));
if (bookkeeping && functional.length) {
  violations.push(`③ 标题是记账/文档单（"${title.slice(0, 40)}"）却动了功能件：${functional.slice(0, 6).join(', ')}${functional.length > 6 ? ` 等 ${functional.length} 件` : ''}`);
}

console.log('   范围内提交：');
commits.forEach(c => console.log(`     ${c.sha} [${c.an}] ${c.s.slice(0, 72)}`));
console.log(`   改动面 ${touched.length} 件，其中功能件 ${functional.length} 件`);

if (violations.length) {
  console.log('\n❌ 分支起点/范围不干净，禁止开 PR 或合并：');
  violations.forEach(v => console.log('   ' + v));
  console.log('\n处置：从 `git fetch` 后的 base 尖端重新切分支，把本单该要的提交 cherry-pick 过来（cherry-pick 保留原作者署名），重跑本闸。');
  process.exit(1);
}
console.log('\n✅ 线性、单作者、标题与改动面一致，可以开 PR。');
process.exit(0);
