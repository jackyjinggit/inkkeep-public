// scripts/make_fixtures.mjs — 生成七份测试 fixture（L1-JP-03）
// 每份 = { name, note, data, state, signals, expect }：data 与线上同一 schema，state/signals 用来预置本机学习状态。
// 用法：node scripts/make_fixtures.mjs [--now=2026-11-27T00:00:00.000Z]
// 默认跟随数据 generatedAt（其默认值是 provenance.fetchedAt），不使用墙上时钟；
// 可用 --now / INKKEEP_FIXTURE_TIME / INKKEEP_BUILD_TIME 显式覆盖，CI 仍钉死独立 fixture 纪元。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readNowArg, resolveTimestamp } from './lib/clock.mjs';

const require = createRequire(import.meta.url);
const { calibrationAt } = require('../src/path.js');

const OUT = 'scripts/fixtures';
const full = JSON.parse(fs.readFileSync('data/world-data.json', 'utf8'));
const baseTime = resolveTimestamp(
  readNowArg() ?? process.env.INKKEEP_FIXTURE_TIME ?? process.env.INKKEEP_BUILD_TIME,
  full.generatedAt ?? full.source?.fetchedAt,
);
fs.mkdirSync(OUT, { recursive: true });
console.log(`🕒 fixture 基准时刻 ${baseTime.toISOString()}`);

const clone = o => JSON.parse(JSON.stringify(o));
const allUnits = d => d.buildings.flatMap(b => b.items.map(i => ({ ...i, buildingId: b.id })));
const day = 86400000;
function refreshStats(d) {
  const items = allUnits(d);
  const verification = { verified: 0, partial: 0, pending: 0, unverified: 0 };
  for (const item of items) {
    const status = item.verification?.status;
    if (status in verification) verification[status] += 1;
  }
  d.stats = {
    ...d.stats,
    buildings: d.buildings.length,
    items: items.length,
    links: d.links.length,
    verification,
  };
  return d;
}

// 学习状态预置器：mastery 给值，due=true 时 nextReview 落在过去
function seed(d, { mastery = 0, due = null, difficulty = 60, attention = 40 } = {}) {
  const state = {};
  for (const u of allUnits(d)) {
    const m = typeof mastery === 'function' ? mastery(u) : mastery;
    state[u.id] = {
      mastery: m, difficulty, attention,
      memTime: m > 0 ? 6 * day / 1000 : 0,
      nextReview: due === null ? null : new Date(baseTime.getTime() + (due ? -day : 5 * day)).toISOString(),
      reps: m > 0 ? 2 : 0,
      easeFactor: 2.5,
      interval: m > 0 ? 6 : 0,
      history: [],
    };
  }
  return state;
}

function sampleSignals(d) {
  const units = allUnits(d);
  const methods = [
    { methodId: 'recall', action: 'review', result: { selfScore: 4, selfRating: 4 }, quality: 4 },
    { methodId: 'contrast', action: 'diagnose', result: { wroteContrast: true, hasDifference: true, differenceText: '两者前提不同' }, quality: 4 },
    { methodId: 'feynman', action: 'plan', result: { explained: true, stuckAt: '', hasGap: false }, quality: 4 },
    { methodId: 'chunk', action: 'memory', result: { chunkName: '记忆科学', chunk: '记忆科学' }, quality: 3 },
    { methodId: 'ablate', action: 'ablate', result: { verdict: 'holds', stillValid: true }, quality: 4 },
  ];
  return methods.map((m, i) => {
    const u = units[i % units.length];
    const ts = new Date(Date.UTC(2026, 10, 27, 8 + i, 0, 0)).toISOString();
    const reps = i + 1;
    const interval = reps === 1 ? 1 : reps === 2 ? 6 : 15;
    const easeFactor = Number((2.5 + (i + 1) * 0.02).toFixed(2));
    return {
      id: `sig-fixture-${String(i + 1).padStart(4, '0')}`,
      ts,
      date: ts.slice(0, 10),
      methodId: m.methodId,
      action: m.action,
      questionId: u.id,
      conceptIds: [`building:${u.buildingId}`],
      result: m.result,
      metrics: { masteryBefore: 20 + i, masteryAfter: 24 + i, memTime: interval * 86400, nextReview: new Date(Date.parse(ts) + interval * day).toISOString(), reps, easeFactor },
      source: 'fixture',
    };
  });
}

function calibrationSignals(d, variant) {
  const units = allUnits(d);
  const sequences = variant === 'all-due'
    ? [[5, 2], [4, 3]]
    : [[5, 2, 4, 1], [3, 2, 5, 4]];
  let seq = 0;
  return sequences.flatMap((scores, unitIndex) => {
    const u = units[10 + unitIndex];
    return scores.map((score, index) => {
      const ts = new Date(Date.UTC(2026, 10, 26, 8 + unitIndex, index * 10)).toISOString();
      const reps = index + 1;
      const interval = reps === 1 ? 1 : reps === 2 ? 6 : 15;
      return {
        id: `sig-cal-${variant}-${String(++seq).padStart(4, '0')}`,
        ts,
        date: ts.slice(0, 10),
        methodId: 'recall',
        action: 'review',
        questionId: u.id,
        conceptIds: [`building:${u.buildingId}`],
        result: { selfScore: score, selfRating: score, correct: score >= 2, wroteAttempt: true },
        metrics: { masteryBefore: 30 + index, masteryAfter: 30 + score * 5, memTime: interval * 86400, nextReview: new Date(Date.parse(ts) + interval * day).toISOString(), reps, easeFactor: 2.5 },
        source: 'fixture',
      };
    });
  });
}

const fixtures = [];
const empty = { ...clone(full), buildings: [], links: [], stats: { ...full.stats, buildings: 0, items: 0, links: 0 } };
refreshStats(empty);

fixtures.push({
  name: 'empty', note: '0 条内容：空数据降级与诚实空状态',
  data: empty,
  state: {}, signals: [],
  expect: { items: 0, due: 0, halls: 0 },
});

const one = clone(full);
one.buildings = one.buildings.filter(b => b.id === 'recall').map(b => ({ ...b, items: b.items.slice(0, 3) }));
one.links = [];
refreshStats(one);
fixtures.push({
  name: 'single-hall', note: '1 座殿堂 3 条：最小可运行体',
  data: one, state: seed(one, { mastery: 0 }), signals: [],
  expect: { items: 3, halls: 1 },
});

fixtures.push({
  name: 'full-8halls', note: '与线上一致的 8 座 52 条',
  data: clone(full), state: seed(full, { mastery: 0 }), signals: [],
  expect: { items: full.stats.items, halls: full.stats.buildings },
});

const allDueSignals = [...sampleSignals(full), ...calibrationSignals(full, 'all-due')];
fixtures.push({
  name: 'all-due', note: '全部到期：今日路线与金环分支',
  data: clone(full), state: seed(full, { mastery: u => (u.rank * 7) % 60, due: true }), signals: allDueSignals,
  expect: { dueEqualsItems: true, calibration: calibrationAt(allDueSignals) },
});

fixtures.push({
  name: 'none-due', note: '全部未到期：到期分支的反例',
  data: clone(full), state: seed(full, { mastery: 45, due: false }), signals: [],
  expect: { due: 0 },
});

const lowMasterySignals = calibrationSignals(full, 'low-mastery');
fixtures.push({
  name: 'low-mastery', note: '掌握度普遍 <20：世界偏暗，推荐偏向"今天没练"',
  data: clone(full), state: seed(full, { mastery: u => 5 + (u.rank % 12), due: false }), signals: lowMasterySignals,
  expect: { maxAvgMastery: 20, calibration: calibrationAt(lowMasterySignals) },
});

fixtures.push({
  name: 'high-mastery', note: '掌握度普遍 >80：世界全亮，推荐偏向"到期"',
  data: clone(full), state: seed(full, { mastery: u => 82 + (u.rank % 15), due: true }), signals: [],
  expect: { minAvgMastery: 80 },
});

for (const f of fixtures) {
  fs.writeFileSync(path.join(OUT, `${f.name}.json`), JSON.stringify(f, null, 2), 'utf8');
  console.log(`✅ scripts/fixtures/${f.name}.json · ${f.data.stats.items ?? 0} 条 / ${f.data.buildings.length} 座 · ${f.note}`);
}
