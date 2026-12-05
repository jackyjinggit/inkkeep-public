// tools/build_sprite.mjs — 刘看山纸娃娃图集构建器（构建期拆帧，零运行时第三方依赖）
// 为什么必须构建期拆帧：浏览器不能把 GIF 逐帧解码成 WebGL 纹理（drawImage 只给合成后的首帧形态，
// 透明 GIF 的 disposal 合成更是各家实现不一），所以这里用纯 Node 手写 GIF89a 解码（LZW + GCE +
// disposal + interlace），逐帧合成 RGBA，均匀抽帧后拼成透明 PNG 图集 + 动作清单，供运行时做 billboard 纹理。
// IP 说明：刘看山是知乎官方吉祥物，素材仅作本次赛事 Demo 内部演示，不外扩商用；来源与授权登记见 docs/ASSETS.md。
// 用法：node tools/build_sprite.mjs [素材目录]
//   素材目录默认仓外相对路径（不得写本机绝对路径——repo-scan 禁进仓项）；产物固定写到 web/sprites/。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SRC_DIR = process.argv[2] || '../../知乎S3/刘看山素材/刘看山动态';
const OUT_DIR = 'web/sprites';
const CELL = 160;          // 图集单元边长（源 320×320，盒滤波降采样；billboard 屏占比小，足够锐利）
const MAX_FRAMES = 12;     // 每动作均匀抽帧上限（6 动作 × ≤12 格）
const ACTIONS = [          // 动作映射（状态机语义见 src/camera.js route 机与 LAYOUT.route.avatar）
  ['待机', 'idle'], ['打招呼', 'greet'], ['晃悠', 'swing'],
  ['电脑', 'computer'], ['瞌睡', 'sleep'], ['运球', 'dribble'],
];

// ────────────────────────── GIF89a 解码 ──────────────────────────
const u16 = (b, o) => b[o] | (b[o + 1] << 8);

function lzwDecode(minCodeSize, bytes) {
  const clearCode = 1 << minCodeSize, eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let dict;
  const reset = () => {
    dict = [];
    for (let i = 0; i < clearCode; i++) dict[i] = [i];
    dict[clearCode] = []; dict[eoiCode] = [];
    codeSize = minCodeSize + 1;
  };
  reset();
  const out = [];
  let bitBuf = 0, bitCnt = 0, pos = 0, prev = null;
  for (;;) {
    while (bitCnt < codeSize && pos < bytes.length) { bitBuf |= bytes[pos++] << bitCnt; bitCnt += 8; }
    if (bitCnt < codeSize) break;                       // 数据耗尽
    const code = bitBuf & ((1 << codeSize) - 1);
    bitBuf >>>= codeSize; bitCnt -= codeSize;
    if (code === eoiCode) break;
    if (code === clearCode) { reset(); prev = null; continue; }
    let entry;
    if (code < dict.length && dict[code] && dict[code].length) entry = dict[code];
    else if (prev && code === dict.length) entry = [...prev, prev[0]]; // KwKwK 特例
    else break;                                          // 坏数据，就地收口
    for (let i = 0; i < entry.length; i++) out.push(entry[i]);
    if (prev && dict.length < 4096) {
      dict.push([...prev, entry[0]]);
      if (dict.length === (1 << codeSize) && codeSize < 12) codeSize++; // omggif 同式：表满即加位
    }
    prev = entry;
  }
  return out;
}

function decodeGif(buf) {
  if (buf.slice(0, 6).toString('ascii') !== 'GIF89a') throw new Error('非 GIF89a：' + buf.slice(0, 6).toString('ascii'));
  const W = u16(buf, 6), H = u16(buf, 8);
  const packed = buf[10];
  let o = 13;
  let gct = null;
  if (packed & 0x80) { gct = buf.subarray(o, o + 3 * (2 << (packed & 7))); o += 3 * (2 << (packed & 7)); }
  const frames = [];
  let gce = { delay: 0.04, transparent: -1, dispose: 0 };
  const subBlocks = () => {
    const chunks = [];
    for (;;) { const n = buf[o]; if (!n) { o++; break; } chunks.push(buf.subarray(o + 1, o + 1 + n)); o += 1 + n; }
    return Buffer.concat(chunks);
  };
  while (o < buf.length) {
    const b = buf[o++];
    if (b === 0x3B) break;                       // trailer
    if (b === 0x21) {                            // extension
      const id = buf[o++];
      const data = subBlocks();
      if (id === 0xF9) {
        const f = data[0];
        gce = { dispose: (f >> 2) & 7, transparent: (f & 1) ? data[3] : -1, delay: (u16(data, 1) || 4) / 100 };
      }
      continue;
    }
    if (b === 0x2C) {                            // image descriptor
      const x = u16(buf, o), y = u16(buf, o + 2), w = u16(buf, o + 4), h = u16(buf, o + 6);
      o += 8;
      const ip = buf[o++];
      let pal = gct;
      if (ip & 0x80) { pal = buf.subarray(o, o + 3 * (2 << (ip & 7))); o += 3 * (2 << (ip & 7)); }
      const inter = !!(ip & 0x40);
      const minCode = buf[o++];
      const indices = Uint8Array.from(lzwDecode(minCode, subBlocks()));
      frames.push({ x, y, w, h, pal, indices, inter, delay: gce.delay, transparent: gce.transparent, dispose: gce.dispose });
      gce = { delay: gce.delay, transparent: -1, dispose: 0 };
      continue;
    }
    throw new Error('GIF 未知块 0x' + b.toString(16) + ' @' + o);
  }
  return { W, H, frames };
}

// 交叠行序：GIF 四趟（0,8,16… / 4,12,… / 2,6,10… / 1,3,5…）
function interlacedY(r, h) {
  const p1 = h >> 3, p2 = Math.ceil(h / 8), p3 = Math.ceil(h / 4);
  if (r < p1) return r * 8;
  r -= p1; if (r < p2) return 4 + r * 8;
  r -= p2; if (r < p3) return 2 + r * 4;
  r -= p3; return 1 + r * 2;
}

// 帧合成（disposal 2 清背景、3 还原快照，0/1 保留）→ 每帧一张全画布 RGBA
function composeFrames(gif) {
  const { W, H, frames } = gif;
  const canvas = new Uint8Array(W * H * 4);
  const out = [];
  for (const f of frames) {
    const snap = f.dispose === 3 ? canvas.slice() : null;
    for (let r = 0; r < f.h; r++) {
      let yr = f.inter ? interlacedY(r, f.h) : r;
      if (yr >= f.h) yr = r;
      for (let c = 0; c < f.w; c++) {
        const idx = f.indices[yr * f.w + c];
        const cx = f.x + c, cy = f.y + r;
        if (cx >= W || cy >= H || idx === undefined || idx === f.transparent) continue;
        const di = (cy * W + cx) * 4;
        canvas[di] = f.pal[idx * 3]; canvas[di + 1] = f.pal[idx * 3 + 1]; canvas[di + 2] = f.pal[idx * 3 + 2]; canvas[di + 3] = 255;
      }
    }
    out.push({ rgba: canvas.slice(), delay: f.delay });
    if (f.dispose === 2) {
      for (let r = 0; r < f.h; r++) for (let c = 0; c < f.w; c++) {
        const cx = f.x + c, cy = f.y + r;
        if (cx < W && cy < H) { const di = (cy * W + cx) * 4; canvas[di] = canvas[di + 1] = canvas[di + 2] = canvas[di + 3] = 0; }
      }
    } else if (f.dispose === 3 && snap) canvas.set(snap);
  }
  return out;
}

// 通用盒滤波降采样（alpha 加权平均）
function downscale(src, W, H, dw, dh) {
  const out = new Uint8Array(dw * dh * 4);
  const sx = W / dw, sy = H / dh;
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const x0 = Math.floor(x * sx), x1 = Math.min(W, Math.max(x0 + 1, Math.floor((x + 1) * sx)));
    const y0 = Math.floor(y * sy), y1 = Math.min(H, Math.max(y0 + 1, Math.floor((y + 1) * sy)));
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const i = (yy * W + xx) * 4, A = src[i + 3];
      a += A; r += src[i] * A; g += src[i + 1] * A; b += src[i + 2] * A; n++;
    }
    const di = (y * dw + x) * 4;
    if (a) { out[di] = Math.round(r / a); out[di + 1] = Math.round(g / a); out[di + 2] = Math.round(b / a); out[di + 3] = Math.round(a / n); }
  }
  return out;
}

// 全动作内容包围盒（并集）：统一裁切 + 贴底摆放，角色脚底与尺度在动作间不跳
function bboxOf(framesRGBA, W) {
  let x0 = W, y0 = W, x1 = -1, y1 = -1;
  for (const px of framesRGBA) for (let i = 3; i < px.length; i += 4) {
    if (px[i] > 8) { const p = i >> 2, x = p % W, y = (p / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 >= x0 ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : [0, 0, W, W];
}
function crop(src, W, x0, y0, cw, ch) {
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const si = ((y + y0) * W + x + x0) * 4, di = (y * cw + x) * 4;
    out[di] = src[si]; out[di + 1] = src[si + 1]; out[di + 2] = src[si + 2]; out[di + 3] = src[si + 3];
  }
  return out;
}
function padBottom(px, w, h, size) {
  if (w > size || h > size) throw new Error(`padBottom 溢出：${w}×${h} > cell ${size}（上游必须先等比缩进 cell，否则顶部（头部）会被静默裁掉——11-29「刘看山没头」事故根因）`);
  const out = new Uint8Array(size * size * 4);
  const ox = ((size - w) / 2) | 0, oy = size - h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const si = (y * w + x) * 4, di = ((oy + y) * size + ox + x) * 4;
    out[di] = px[si]; out[di + 1] = px[si + 1]; out[di + 2] = px[si + 2]; out[di + 3] = px[si + 3];
  }
  return out;
}

// ────────────────────────── PNG 编码 ──────────────────────────
const CRC_TABLE = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = buf => { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(px, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter none
    px.copy ? px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
      : raw.set(px.subarray ? px.subarray(y * w * 4, (y + 1) * w * 4) : new Uint8Array(px.buffer, y * w * 4, w * 4), y * (w * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from(raw.buffer, raw.byteOffset, raw.length), { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ────────────────────────── 主流程 ──────────────────────────
function buildAction(cn, key, file) {
  const gif = decodeGif(fs.readFileSync(path.join(SRC_DIR, file)));
  const all = composeFrames(gif);
  const keep = Math.min(MAX_FRAMES, all.length);
  const step = all.length / keep;
  const picked = Array.from({ length: keep }, (_, i) => all[Math.floor(i * step)]);
  const [bx, by, bw, bh] = bboxOf(picked.map(p => p.rgba), gif.W);
  // 11-29 修「刘看山没头」：旧版只按宽缩到 CELL（dh = CELL·bh/bw），六个动作的包围盒全部纵向比横向长
  // （idle 183×261 → dh=228），超出 160 的部分被 padBottom 从**顶部**静默丢弃——丢的正是头。
  // 现在按最长边等比缩进 CELL，padBottom 再加溢出硬闸（见上），杜绝同类回归。
  const fit = CELL / Math.max(bw, bh);
  const dw = Math.max(1, Math.round(bw * fit)), dh = Math.max(1, Math.round(bh * fit));
  const dur = all.reduce((s, f) => s + f.delay, 0);
  const frames = picked.map(p => Buffer.from(padBottom(downscale(crop(p.rgba, gif.W, bx, by, bw, bh), bw, bh, dw, dh), dw, dh, CELL).buffer));
  return { key, frames, fps: +(keep / Math.max(dur, 0.1)).toFixed(2), raw: all.length };
}

function main() {
  if (!fs.existsSync(SRC_DIR)) {
    console.error(`❌ 找不到素材目录 ${SRC_DIR}（用法：node tools/build_sprite.mjs [素材目录]；素材不进仓，见 docs/ASSETS.md）`);
    process.exit(2);
  }
  const files = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.gif'));
  const rows = [];
  let cols = 0;
  for (const [cn, key] of ACTIONS) {
    const file = files.find(f => f.startsWith(cn));
    if (!file) { console.error(`❌ 缺「${cn}」GIF（目录 ${SRC_DIR}）`); process.exit(2); }
    const row = buildAction(cn, key, file);
    rows.push(row); cols = Math.max(cols, row.frames.length);
    console.log(`  · ${cn} → ${key}：源 ${row.raw} 帧，抽 ${row.frames.length} 帧，${row.fps} fps`);
  }
  const AW = cols * CELL, AH = rows.length * CELL;
  const atlas = Buffer.alloc(AW * AH * 4);
  const manifest = { app: 'inkkeep', atlas: { w: AW, h: AH, cell: CELL }, actions: {}, ipNote: '刘看山＝知乎官方吉祥物；素材仅作赛事 Demo 内部演示，不外扩商用，来源登记见 docs/ASSETS.md' };
  rows.forEach((row, r) => {
    const list = [];
    row.frames.forEach((buf, c) => {
      for (let y = 0; y < CELL; y++)
        buf.copy(atlas, ((r * CELL + y) * AW + c * CELL) * 4, y * CELL * 4, (y + 1) * CELL * 4);
      list.push([c * CELL, r * CELL]);
    });
    manifest.actions[row.key] = { frames: list, fps: row.fps };
  });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'liukan.png'), encodePNG(atlas, AW, AH));
  fs.writeFileSync(path.join(OUT_DIR, 'liukan.json'), JSON.stringify(manifest, null, 1));
  const kb = (fs.statSync(path.join(OUT_DIR, 'liukan.png')).size / 1024).toFixed(1);
  console.log(`✅ ${OUT_DIR}/liukan.png ${AW}×${AH} · ${kb} KB · ${OUT_DIR}/liukan.json`);
}
main();
