// tools/inline_three.mjs — 把 three.js r165 的 ESM 构建内联成单文件可用的全局（C-01）
// 为什么不用 UMD：three 从 r160 起不再发布 UMD 构建，只能自己把 ESM 的 export 列表转成返回值。
// 生成物 src/three.bundle.js 不要手改；改版本就换 src/vendor/ 下的源再重跑本脚本。
import fs from 'node:fs';

const SRC = 'src/vendor/three.module.min.js';
const OUT = 'src/three.bundle.js';

const src = fs.readFileSync(SRC, 'utf8');

// 定位文件末尾唯一的 export{...} 语句（min 构建里就一条，且不含嵌套花括号）
const m = src.match(/export\s*\{([^{}]*)\};?\s*$/);
if (!m) throw new Error('没找到末尾的 export{...} 语句 —— three 构建形态变了，先看源码再改本脚本');
const code = src.slice(0, m.index);

// `mangled as Public` → `Public: mangled`；裸名直接保留
const pairs = m[1].split(',').map(s => s.trim()).filter(Boolean).map(e => {
  const as = e.split(/\s+as\s+/);
  return as.length === 2 ? `${as[1]}:${as[0]}` : `${e}`;
});
if (!pairs.length) throw new Error('export 列表解析为空');
// 去重（同一名字可能出现多次时保留后者）
const seen = new Map();
for (const p of pairs) { const k = p.split(':')[0]; seen.set(k, p); }

const bundle =
  `// three.js r165 · MIT License · 构建期内联产物（C-01）\n` +
  `// 由 tools/inline_three.mjs 从 ${SRC} 生成，请勿手改。\n` +
  `// 做法：ESM 的末尾 export{a as Vector3,...} 转成 IIFE 返回值，模块内部名字与本项目作用域隔离。\n` +
  `const THREE = (function () { 'use strict';\n` +
  code + '\n' +
  `return {${[...seen.values()].join(',')}};\n` +
  `})();\n`;

fs.writeFileSync(OUT, bundle, 'utf8');
console.log(`✅ ${OUT} · ${(bundle.length / 1024).toFixed(1)} KB · 导出符号 ${seen.size} 个`);
console.log(`   源：${SRC}（${(src.length / 1024).toFixed(1)} KB）· three.module.min.js 末尾 export 语句 1 条`);
