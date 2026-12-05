// tools/verify_live.mjs — 线上交付物校验闸（D3）
// 为什么需要它：本周两次事故都在"命令返回成功"就宣布完成——
//   ① 产物缺闭合标签：页面看着完全正常，但 window.inkkeep 未定义（smoke A11 之后已拦）；
//   ② Git Bash 把云路径 /index.html 改写成 C:/Program Files/Git/index.html：部署 CLI 回 Deployment completed，站点根目录其实是空的。
// 所以「发出去了」不是状态，「线上读回来对得上」才是状态。
//
// 两态判定（build_data.mjs 把墙上时钟写进 generatedAt，产物不可复现，见 D5）：
//   语义态：线上与本地重新构建件在抹掉 generatedAt 之后逐字节相同 → 内容等价；
//   精确态：线上 sha256 == data/live.sha256（部署后 --record 写入）→ 线上就是我们上次发布的那件。
//
// 用法：node tools/verify_live.mjs [--record] [--url <url>]
// 退出码：0 通过 / 1 不一致 / 2 取不到、缺基准或参数错。
// 两条平台级注意（都是本文件自己踩过的）：
//   · Windows + Node 下 fetch 之后调 process.exit() 会触发 libuv 断言（UV_HANDLE_CLOSING），
//     进程 abort 并把退出码变成 127（"command not found"），人和 CI 都会被误导 → 只设 process.exitCode。
//   · 顶层 await 必须写在 helper 定义之后，否则命中 TDZ（Cannot access before initialization），
//     表现为"退出码 1 且零输出"，很容易被误读成"校验失败"。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_URL = 'https://naughty-chicken-d3ftih1x13c58251-1459612981.tcloudbaseapp.com/index.html';
const LOCAL = path.join(ROOT, 'web', 'index.html');
const SIDECAR = path.join(ROOT, 'data', 'live.sha256');

const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const stripBuildTime = s => s.replace(/"generatedAt":\s*"[^"]*"/g, '"generatedAt":"<BUILD_TIME>"');

async function run(url) {
  if (!fs.existsSync(LOCAL)) {
    console.error(`❌ 本地基准不存在：${LOCAL}\n   先跑 node build_data.mjs && node build_web.mjs`);
    process.exitCode = 2;
    return;
  }

  let res;
  try {
    res = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } });
  } catch (e) {
    console.error(`❌ 取不到线上件：${e.message}`);
    process.exitCode = 2;
    return;
  }
  if (!res.ok) {
    console.error(`❌ 线上 HTTP ${res.status} ${res.statusText} @ ${url}`);
    process.exitCode = 1;
    return;
  }

  const live = Buffer.from(await res.arrayBuffer());
  const local = fs.readFileSync(LOCAL);
  const liveSha = sha(live);

  console.log(`线上 ${url}`);
  console.log(`  HTTP ${res.status} · ${live.length} 字节 · sha256 ${liveSha.slice(0, 16)}…`);
  console.log(`本地 web/index.html · ${local.length} 字节 · sha256 ${sha(local).slice(0, 16)}…`);

  const text = live.toString('utf8');
  const sentinels = [['<title>笔墨流心', '作品标题'], ['window.inkkeep', '装配出口'], ['function selftest', '端到端自检在产物内']];
  const missing = sentinels.filter(([k]) => !text.includes(k)).map(([, l]) => l);
  if (missing.length) {
    console.error(`❌ 线上件缺关键标记：${missing.join('、')} —— 疑似被别的东西覆盖`);
    process.exitCode = 1;
    return;
  }
  console.log(`  内容哨兵 ${sentinels.length}/${sentinels.length} 在位`);

  let verdict;
  if (liveSha === sha(local)) {
    verdict = '精确一致（线上就是本地这份构建）';
  } else {
    const a = stripBuildTime(text), b = stripBuildTime(local.toString('utf8'));
    if (a === b) {
      verdict = '语义一致（仅 generatedAt 不同；数据构建已可复现，保留此分支兼容旧线上件）';
    } else {
      let i = 0; const n = Math.min(a.length, b.length);
      while (i < n && a[i] === b[i]) i++;
      console.error(`❌ 内容不一致：抹掉构建时刻后仍有差异，首个差异在第 ${i} 字符`);
      console.error(`   线上：${JSON.stringify(a.slice(i, i + 70))}`);
      console.error(`   本地：${JSON.stringify(b.slice(i, i + 70))}`);
      console.error('   排查顺序：① 忘了 tcb hosting deploy；② 传到了错误云路径（Git Bash 改写，用 MSYS_NO_PATHCONV=1）；③ CDN 未刷新（稍等再跑）；④ 传的不是 main 的构建产物。');
      process.exitCode = 1;
      return;
    }
  }

  if (fs.existsSync(SIDECAR)) {
    const prev = fs.readFileSync(SIDECAR, 'utf8').trim().split(/\s+/)[0];
    const ok = liveSha === prev;
    console.log(`发布记录 data/live.sha256 ${prev.slice(0, 16)}… → ${ok ? '✅ 线上与上次发布完全相同' : '❗与上次发布不同（刚部署过则不该不同；未部署仅本地重建不会改变线上 sha）'}`);
  } else {
    console.log('ℹ 无 data/live.sha256 发布记录（首次或从未 --record）');
  }

  if (record) {
    fs.mkdirSync(path.dirname(SIDECAR), { recursive: true });
    fs.writeFileSync(SIDECAR, `${liveSha}  ${new Date().toISOString()}  ${live.length}B  ${url}\n`, 'utf8');
    console.log(`✅ 已记录本次发布：data/live.sha256 = ${liveSha.slice(0, 16)}…`);
  }

  console.log(`\n结论：${verdict}`);
  console.log('线上交付物校验通过，可以按"已发布"记账。');
  process.exitCode = 0;
}

// —— 调度放在最后：helper 与常量都已初始化 ——
const argv = process.argv.slice(2);
const record = argv.includes('--record');
const urlIdx = argv.indexOf('--url');
let target;
if (urlIdx >= 0 && (!argv[urlIdx + 1] || argv[urlIdx + 1].startsWith('--'))) {
  console.error('❌ --url 后面必须跟 URL');
  process.exitCode = 2;
} else {
  // 11-26 自查修 bug：原来写 args[args.indexOf('--url') + 1]，不传 --url 时 indexOf 为 -1、+1 落到 args[0]，
  // 于是 --record 被当成 URL，脚本在 fetch 阶段就退出，精确态从未被真正验证过。
  target = (urlIdx >= 0 ? argv[urlIdx + 1] : argv.find(a => !a.startsWith('--'))) || DEFAULT_URL;
  if (!/^https?:\/\//.test(target)) {
    console.error(`❌ URL 形态不对：${target}`);
    process.exitCode = 2;
  }
}
if (target) await run(target);
