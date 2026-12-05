// tools/verify_assets.mjs — 线上子资源清单校验（多文件形态交付的必需一环）
// 为什么单独成件：产物自 PR #14 起是 index.html + web/models/*.glb。
// 只比入口件时，模型漏传 / 改错名 / 传了旧版本，入口件全绿而线上 3D 集体 404 ——
// 本仓这周反复抓的「全绿但没跑」形态。
// 用法：node tools/verify_assets.mjs [--record] [--base <url 去尾斜杠>]
// 退出码：0 全对齐 / 1 有差异 / 2 取不到或本地缺件。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web');
const SIDE = path.join(ROOT, 'data', 'live.manifest.json');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

const list = dir => {
  const out = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name !== 'template.html' && e.name !== 'index.html') out.push(path.relative(WEB, p).replace(/\\/g, '/'));
  });
  walk(dir);
  return out;
};

const argv = process.argv.slice(2);
const record = argv.includes('--record');
const bi = argv.indexOf('--base');
const BASE = (bi >= 0 ? argv[bi + 1] : null)
  || 'https://naughty-chicken-d3ftih1x13c58251-1459612981.tcloudbaseapp.com';

if (!fs.existsSync(WEB)) { console.error('❌ 缺 web/ 目录，先跑构建'); process.exitCode = 2; }
else {
  const files = list(WEB);
  if (!files.length) { console.error('❌ web/ 下除入口件与模板外无任何子资源 —— 若已上 3D 模型即为异常'); process.exitCode = 2; }
  else {
    console.log(`子资源 ${files.length} 件 @ ${BASE}`);
    const bad = [];
    const rec = {};
    for (const rel of files) {
      const local = fs.readFileSync(path.join(WEB, rel));
      const lsha = sha(local);
      rec[rel] = { sha256: lsha, bytes: local.length };
      let r;
      try { r = await fetch(BASE + '/' + rel, { headers: { 'Cache-Control': 'no-cache' } }); }
      catch (e) { bad.push(`${rel} 取不到：${e.message}`); continue; }
      if (!r.ok) { bad.push(`${rel} HTTP ${r.status}`); continue; }
      const buf = Buffer.from(await r.arrayBuffer());
      if (sha(buf) !== lsha) bad.push(`${rel} 内容不同（本地 ${lsha.slice(0, 10)} / 线上 ${sha(buf).slice(0, 10)}）`);
    }
    console.log(`  逐字节一致 ${files.length - bad.length}/${files.length} · 本地合计 ${(Object.values(rec).reduce((n, x) => n + x.bytes, 0) / 1048576).toFixed(1)} MB`);
    if (bad.length) { bad.slice(0, 10).forEach(x => console.error('  ❌ ' + x)); process.exitCode = 1; }
    else if (record) {
      fs.mkdirSync(path.dirname(SIDE), { recursive: true });
      fs.writeFileSync(SIDE, JSON.stringify({ at: new Date().toISOString(), base: BASE, files: rec }, null, 1) + '\n', 'utf8');
      console.log('✅ 子资源基线已写 data/live.manifest.json');
      process.exitCode = 0;
    } else process.exitCode = 0;
  }
}
