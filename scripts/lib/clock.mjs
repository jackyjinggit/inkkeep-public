// scripts/lib/clock.mjs — 构建与 fixture 共用的可注入时钟
// 目标：同一份输入在同一基准时刻下逐字节可复现；默认行为仍要诚实、可解释。
import fs from 'node:fs';

export function parseTimestamp(value, label = '时间') {
  if (value == null || value === '') throw new Error(`${label}不能为空`);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${label}不是合法时间戳：${value}`);
    return new Date(value);
  }
  const text = String(value).trim();
  // 显式时间必须带 Z 或偏移，避免 Date.parse 把无偏移 ISO 按主机时区解释，跨平台产出不同字节。
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    throw new Error(`${label}必须带 Z 或时区偏移（例如 2026-11-27T00:00:00.000Z）：${value}`);
  }
  const ms = Date.parse(text);
  if (!Number.isFinite(ms)) throw new Error(`${label}不是合法 ISO 时间：${value}`);
  return new Date(ms);
}

export function utcDayStart(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function readNowArg(argv = process.argv.slice(2)) {
  const item = argv.find(arg => arg.startsWith('--now='));
  if (!item) return undefined;
  const value = item.slice('--now='.length);
  if (!value) throw new Error('--now= 后必须给出 ISO 时间，例如 --now=2026-11-27T00:00:00.000Z');
  return value;
}

export function resolveTimestamp(explicit, fallback = null, now = new Date()) {
  if (explicit != null && explicit !== '') return parseTimestamp(explicit, '--now/INKKEEP_BUILD_TIME');
  if (fallback != null && fallback !== '') return parseTimestamp(fallback, 'fallback');
  return utcDayStart(now);
}

export function readFetchedAt(provenancePath) {
  if (!fs.existsSync(provenancePath)) {
    throw new Error(`缺 ${provenancePath}，宁可不出件也不虚报抓取时间`);
  }
  const provenance = JSON.parse(fs.readFileSync(provenancePath, 'utf8'));
  if (!provenance.fetchedAt) throw new Error(`${provenancePath} 缺 fetchedAt`);
  return parseTimestamp(provenance.fetchedAt, `${provenancePath}.fetchedAt`).toISOString();
}
