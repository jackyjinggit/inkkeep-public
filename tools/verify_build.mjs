// tools/verify_build.mjs — 构建回归闸（v0.7 起取代 verify_split 的逐字节基线）
// 为什么换基线：C-01 内联与 methods 二切之后，产物相对 11-25 拆分前已经发生功能变化，
// 再用"等于拆分前"当判据会把正确改动判成失败。所以改以 v0.7 基线做回归对照。
// 历史等价性证据仍在：verify_split.mjs 保留了 1d684aa15e22ac11 / 93fe8674b04a4174 两次逐字节一致的记录。
// 基线纪律：_tmp_index_baseline_v0.8.html 只在确认当前产物正确后手工重生成一次；每次跑之前重拷会让本闸自证失效。当前基线 sha 前缀见本文件末尾输出；基线随 fetchedAt 修正重生成一次（11-25 13:10，构建时间冒充抓取时间的修复导致产物变化，属有意变更）。
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { compose } from '../build_web.mjs';

const sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
let fail = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? '✅' : '❌'} ${name}${extra ? '  ' + extra : ''}`); if (!cond) fail++; };

// ① 拼装完整性：不许有未替换的标记（用带斜杠的标记形式，避免 three 源码里的 window.__THREE__ 误报）
const t = compose();
const markers = ['/*__CSS__*/', '/*__LAYER2_CSS__*/', '/*__ASSISTANT_CSS__*/', '//__THREE__', '//__KERNEL__', '//__PATH__', '//__ASSISTANT__', '//__DATA_PORT__', '//__PATH_CONFIG__', '//__WORLD__', '//__CAMERA__', '//__UI__', '//__METHODS__', '//__LAYER2_UI__', '//__ASSISTANT_UI__', '//__MAIN__']; // __DATA__ 是数据注入点，只能在成品里查
ok('拼装无残留标记', !markers.some(m => t.includes(m)), markers.filter(m => t.includes(m)).join(',') || 'clean');

// ② 回归基线：与 v0.7 基线逐字节相同
execFileSync(process.execPath, ['build_web.mjs'], { stdio: 'pipe' });
const out = fs.readFileSync('web/index.html');
const BASE = '_tmp_index_baseline_v0.8.html';
const base = fs.existsSync(BASE) ? fs.readFileSync(BASE) : null;
if (!base) console.log('ℹ 本机无基线文件（首次 clone 属正常）：跳过逐字节回归，其余检查照跑。基线只在确认产物正确后手工生成一次。');
if (base) ok('index.html 与本机基线逐字节相同', Buffer.compare(out, base) === 0, `${sha(out)} / ${sha(base)} · ${out.length} 字节`);

// ③ 零外部依赖：产物里不得出现 CDN、importmap、裸模块 import
ok('无 jsdelivr 引用', !/cdn\.jsdelivr/.test(out.toString()));
ok('无 importmap', !/type="importmap"/.test(out.toString()));
ok('无裸模块 import', !/from 'three'/.test(out.toString()));
ok('数据占位符已替换干净', !out.toString().includes('__DATA__'));

// ④ 敏感闸仍在位
ok('构建脚本含敏感扫描', /app_key|access_secret/.test(fs.readFileSync('build_web.mjs', 'utf8'))); // repo-scan:allow

console.log(fail ? `\n❌ 未通过 ${fail} 项` : `\n✅ 全部通过 · 产物 ${(out.length / 1024).toFixed(1)} KB`);
process.exit(fail ? 1 : 0);
