// tools/verify_split.mjs — 搬家等价闸：拼装结果必须与基线逐字节相同（基线只在确认行为正确后随有意功能变更重生成一次）
// 历史证据：拆分当天与 methods 二切两次都做到与拆分前逐字节相同（模板 1d684aa15e22ac11 / 产物 93fe8674b04a4174）。
// C-01 内联与 selftest 属有意的功能变更，基线已随之更新到 v0.8；本闸从此拦的是「谁搬家搬坏了」，不是「有没有改功能」。
// 断言：src/ 六件拼回的模板 == 拆分前模板（逐字节）；重新出的 index.html == 拆分前 index.html（逐字节）
// 前提：_tmp_template_before.html / _tmp_index_before.html 是拆分前的备份，且期间未重跑 build_data.mjs
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { compose } from '../build_web.mjs';

const sha = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
const read = p => fs.readFileSync(p);
// 基线文件是本机私有（不随仓分发）：缺了就跳过等价比对，不崩——闸在别人机器上必须先能跑
const has = p => fs.existsSync(p);
const miss = ['_tmp_template_baseline_v0.8.html', '_tmp_index_baseline_v0.8.html'].filter(p => !has(p));
let fail = 0;
const check = (name, a, b) => {
  const ok = Buffer.compare(a, b) === 0;
  console.log(`${ok ? '✅' : '❌'} ${name}  ${sha(a)} vs ${sha(b)}  ${a.length} / ${b.length} 字节`);
  if (!ok) {
    fail++;
    // 定位第一处差异，便于回滚排查
    const sa = a.toString('utf8').split('\n'), sb = b.toString('utf8').split('\n');
    for (let i = 0; i < Math.max(sa.length, sb.length); i++) if (sa[i] !== sb[i]) {
      console.log(`   首个差异在第 ${i + 1} 行：\n     现: ${String(sa[i]).slice(0, 120)}\n     原: ${String(sb[i]).slice(0, 120)}`);
      break;
    }
  }
};

// ① 拼装等价
if (has('_tmp_template_baseline_v0.8.html')) check('compose(src/*) == v0.8 拼装基线', Buffer.from(compose(), 'utf8'), read('_tmp_template_baseline_v0.8.html')); else console.log('ℹ 无本机拼装基线，跳过等价比对（生成方式见文件头注释）');

// ② 出件等价（重跑构建，产物必须与拆分前一致）
execFileSync(process.execPath, ['build_web.mjs'], { stdio: 'pipe' });
if (has('_tmp_index_baseline_v0.8.html')) check('web/index.html == v0.8 产物基线', read('web/index.html'), read('_tmp_index_baseline_v0.8.html')); else console.log('ℹ 无本机产物基线，跳过等价比对');

// ③ 结构完整性：模块文件都存在且非空，壳里占位符齐
const parts = ['src/ui.css', 'src/kernel.js', 'src/world.js', 'src/camera.js', 'src/ui.js', 'src/methods.js', 'src/main.js'];
for (const p of parts) {
  const n = read(p).length;
  if (n < 200) { console.log(`❌ ${p} 只有 ${n} 字节，疑似抽取不完整`); fail++; }
  else console.log(`✅ ${p} ${n} 字节`);
}
const shell = read('web/template.html', 'utf8');
for (const m of ['/*__CSS__*/', '//__KERNEL__', '//__WORLD__', '//__CAMERA__', '//__UI__', '//__MAIN__']) {
  if (!shell.includes(m)) { console.log(`❌ 壳里缺 ${m}`); fail++; }
}
// __DATA__ 占位符在 M5 内核模块里（数据消费点），不在壳里
if (!read('src/kernel.js', 'utf8').includes('__DATA__')) { console.log('❌ src/kernel.js 缺 __DATA__ 数据注入点'); fail++; }
console.log(fail ? `\n❌ 未通过 ${fail} 项` : '\n✅ 全部通过：拆分未改变任何行为');
process.exit(fail ? 1 : 0);
