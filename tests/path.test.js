'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const InkkeepPath = require('../src/path.js');

const NOW = Date.parse('2026-11-26T12:00:00.000Z');

function makeData() {
  return {
    buildings: [
      { id: 'a', label: '甲殿', defaultMethod: 'recall', items: [{ id: 'a1', title: '甲一' }, { id: 'a2', title: '甲二' }] },
      { id: 'b', label: '乙殿', defaultMethod: 'contrast', items: [{ id: 'b1', title: '乙一' }] },
      { id: 'c', label: '丙殿', defaultMethod: 'feynman', items: [{ id: 'c1', title: '丙一' }] },
      { id: 'd', label: '丁殿', defaultMethod: 'chunk', items: [{ id: 'd1', title: '丁一' }] },
    ],
    links: [
      { from: 'building:a', to: 'building:b', word: 'ab', kind: 'shared-content', evidence: 'fixture', strength: 0.8 },
      { from: 'building:b', to: 'building:c', word: 'bc', kind: 'term-overlap', evidence: 'fixture', strength: 0.4 },
      { from: 'building:c', to: 'building:d', word: 'cd', kind: 'co-occurrence', evidence: 'fixture', strength: 0.2 },
    ],
  };
}

function unitsOf(data) {
  return data.buildings.flatMap(building => building.items.map(item => ({
    ...item,
    buildingId: building.id,
    buildingLabel: building.label,
    method: building.defaultMethod,
  })));
}

function isDueAt(nowMs) {
  return unit => !unit.nextReview || nowMs >= Date.parse(unit.nextReview);
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

test('导出冻结常量与函数，并提供 UMD 浏览器全局', () => {
  assert.deepEqual(InkkeepPath.ROAD_STATUSES, ['walked', 'unwalked', 'recommended']);
  for (const name of ['nextStop', 'nextStopAt', 'recommendChain', 'recommendChainAt', 'dailyPlan', 'dailyPlanAt', 'calibration', 'calibrationAt', 'roadStates', 'pathState']) {
    assert.equal(typeof InkkeepPath[name], 'function', name);
  }
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'path.js'), 'utf8');
  const sandbox = { window: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'path.js' });
  assert.equal(typeof sandbox.InkkeepPath.nextStop, 'function');
});

test('nextStopAt 按到期、今天没练、掌握度排序', () => {
  const data = makeData();
  const state = {
    a1: { mastery: 80, difficulty: 40, nextReview: '2026-12-01T00:00:00.000Z' },
    a2: { mastery: 90, difficulty: 30, nextReview: '2026-12-02T00:00:00.000Z' },
    b1: { mastery: 20, difficulty: 80, nextReview: '2026-11-01T00:00:00.000Z' },
    c1: { mastery: 55, difficulty: 60, nextReview: '2026-11-02T00:00:00.000Z', history: [{ ts: '2026-11-26T08:00:00.000Z' }] },
    d1: { mastery: 30, difficulty: 90, nextReview: '2026-11-03T00:00:00.000Z' },
  };
  const result = InkkeepPath.nextStopAt('a1', state, [], data.links, NOW, {
    data,
    units: unitsOf(data),
    isDue: isDueAt(NOW),
  });
  assert.equal(result.unitId, 'b1');
  assert.equal(result.basis.routeBucket, 0);
  assert.equal(result.basis.isDue, true);
  assert.equal(result.basis.practicedToday, false);
  assert.match(result.reason, /到期/);
});

test('同档同掌握度按薄弱度、边强度、ID 排序', () => {
  const data = makeData();
  const state = {
    a1: { mastery: 50, difficulty: 50, nextReview: '2026-11-01T00:00:00.000Z' },
    a2: { mastery: 70, difficulty: 40, nextReview: '2026-12-01T00:00:00.000Z' },
    b1: { mastery: 50, difficulty: 70, nextReview: '2026-11-01T00:00:00.000Z' },
    c1: { mastery: 50, difficulty: 60, nextReview: '2026-11-01T00:00:00.000Z' },
    d1: { mastery: 50, difficulty: 60, nextReview: '2026-11-01T00:00:00.000Z' },
  };
  const first = InkkeepPath.nextStopAt('a1', state, [], data.links, NOW, {
    data,
    units: unitsOf(data),
    isDue: isDueAt(NOW),
  });
  assert.equal(first.unitId, 'b1');
  assert.equal(first.basis.edgeStrength, 0.8);
  assert.deepEqual(first.basis.edgeLinkIndexes, [0]);
});

test('recommendChain 不重复且不超过 limit', () => {
  const data = makeData();
  const state = {
    a1: { mastery: 50, difficulty: 50, nextReview: '2026-11-01T00:00:00.000Z' },
    b1: { mastery: 40, difficulty: 80, nextReview: '2026-11-01T00:00:00.000Z' },
    c1: { mastery: 30, difficulty: 70, nextReview: '2026-11-02T00:00:00.000Z' },
    d1: { mastery: 20, difficulty: 60, nextReview: '2026-12-01T00:00:00.000Z' },
  };
  const chain = InkkeepPath.recommendChainAt('a1', state, [], data.links, NOW, 3, {
    data,
    units: unitsOf(data),
    isDue: isDueAt(NOW),
  });
  assert.equal(chain.length, 3);
  assert.equal(new Set(chain).size, 3);
  assert.equal(chain.includes('a1'), false);
});

test('dailyPlanAt 按共享排序生成今日计划并统计负载', () => {
  const data = makeData();
  const state = {
    a1: { mastery: 80, difficulty: 40, nextReview: '2026-12-01T00:00:00.000Z' },
    a2: { mastery: 90, difficulty: 30, nextReview: '2026-12-02T00:00:00.000Z' },
    b1: { mastery: 20, difficulty: 80, nextReview: '2026-11-01T00:00:00.000Z' },
    c1: { mastery: 55, difficulty: 60, nextReview: '2026-11-02T00:00:00.000Z', history: [{ ts: '2026-11-26T08:00:00.000Z' }] },
    d1: { mastery: 30, difficulty: 90, nextReview: '2026-12-03T00:00:00.000Z' },
  };
  const result = InkkeepPath.dailyPlanAt({
    currentUnitId: 'a1',
    state,
    signals: [],
    links: data.links,
    data,
    units: unitsOf(data),
    limit: 2,
    nowMs: NOW,
    isDue: isDueAt(NOW),
  });
  assert.equal(result.date, '2026-11-26');
  assert.equal(result.limit, 2);
  assert.equal(result.dueCount, 2);
  assert.equal(result.candidateDueCount, 2);
  assert.equal(result.plannedCount, 2);
  assert.equal(result.plannedDueCount, 2);
  assert.equal(result.deferredCount, 0);
  assert.deepEqual(result.items.map(item => item.unitId), ['b1', 'c1']);
  assert.deepEqual(result.items.map(item => item.position), [1, 2]);
  assert.equal(result.items[0].basis.isDue, true);
  assert.equal(result.items[1].basis.practicedToday, true);
});

test('dailyPlanAt 兼容日期与时间戳 nextReview，并限制 1-8 站', () => {
  const data = makeData();
  const state = {
    a1: { mastery: 50, difficulty: 50, nextReview: '2026-11-26' },
    b1: { mastery: 50, difficulty: 50, nextReview: '2026-11-26T13:00:00.000Z' },
    c1: { mastery: 50, difficulty: 50, nextReview: '2026-11-26T11:59:59.000Z' },
    d1: { mastery: 50, difficulty: 50, nextReview: null },
  };
  const base = { state, signals: [], links: data.links, data, units: unitsOf(data), nowMs: NOW, isDue: isDueAt(NOW) };
  const low = InkkeepPath.dailyPlanAt({ ...base, limit: 0 });
  const high = InkkeepPath.dailyPlanAt({ ...base, limit: 99 });
  assert.equal(low.limit, 1);
  assert.equal(low.plannedCount, 1);
  assert.equal(high.limit, 8);
  assert.equal(high.plannedCount, 5);
  assert.equal(high.dueCount, 4);
  assert.deepEqual(high.items.map(item => item.unitId), ['a2', 'a1', 'c1', 'd1', 'b1']);
});

test('calibrationAt 只配对同单元的下一次自评并计算高估率', () => {
  const signals = [
    { id: 's1', ts: '2026-11-20T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: 5 } },
    { id: 's2', ts: '2026-11-21T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfRating: 2 } },
    { id: 's3', ts: '2026-11-22T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: 4 } },
    { id: 's4', ts: '2026-11-23T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: 4 } },
    { id: 's5', ts: '2026-11-24T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'b1', result: { selfScore: 5 } },
    { id: 's6', ts: '2026-11-25T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'b1', result: { selfScore: 3 } },
    { id: 'bad', ts: '2026-11-26T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: 99 } },
  ];
  const result = InkkeepPath.calibrationAt(signals);
  assert.equal(result.sampleSize, 6);
  assert.equal(result.eligibleCount, 3);
  assert.equal(result.overestimatedCount, 1);
  assert.equal(result.rate, 1 / 3);
  assert.equal(result.percent, 33);
  assert.equal(result.label, '轻度高估');
  assert.equal(result.certain, true);
});

test('calibrationAt 支持 history 回退，样本不足时返回 null', () => {
  const history = [
    { ts: '2026-11-20T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'c1', selfScore: 5 },
    { ts: '2026-11-21T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'c1', selfRating: 1 },
  ];
  const measured = InkkeepPath.calibrationAt([], history);
  assert.equal(measured.eligibleCount, 1);
  assert.equal(measured.overestimatedCount, 1);
  assert.equal(measured.percent, 100);
  assert.equal(measured.label, '高估明显');

  const empty = InkkeepPath.calibrationAt([
    { ts: '2026-11-20T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: 5 } },
  ]);
  assert.equal(empty.rate, null);
  assert.equal(empty.percent, null);
  assert.equal(empty.label, '样本不足');
  assert.equal(empty.certain, false);
});

test('dailyPlanAt 与 nextStopAt 保持边强度排序一致', () => {
  const data = makeData();
  const state = Object.fromEntries(unitsOf(data).map(unit => [unit.id, {
    mastery: 50, difficulty: 50, nextReview: '2026-11-01T00:00:00.000Z',
  }]));
  const options = { data, units: unitsOf(data), isDue: isDueAt(NOW) };
  const direct = InkkeepPath.nextStopAt('a1', state, [], data.links, NOW, options);
  const plan = InkkeepPath.dailyPlanAt({
    currentUnitId: 'a1', state, signals: [], links: data.links, data,
    units: unitsOf(data), nowMs: NOW, limit: 1, isDue: isDueAt(NOW),
  });
  assert.equal(direct.unitId, 'b1');
  assert.equal(plan.items[0].unitId, direct.unitId);
  assert.equal(plan.items[0].basis.edgeStrength, direct.basis.edgeStrength);
  assert.equal(plan.items[0].basis.edgeStrengthMissing, false);
});

test('calibrationAt 只把有限数值或数值字符串视为有效自评', () => {
  const signals = [
    { ts: '2026-11-20T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: '5' } },
    { ts: '2026-11-21T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: 2 } },
    { ts: '2026-11-22T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'b1', result: { selfScore: '' } },
    { ts: '2026-11-22T12:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'b1', result: { selfScore: '   ' } },
    { ts: '2026-11-23T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'b1', result: { selfScore: true } },
    { ts: '2026-11-24T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'b1', result: { selfScore: [] } },
    { ts: '2026-11-25T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'b1', result: { selfScore: null } },
  ];
  const result = InkkeepPath.calibrationAt(signals);
  assert.equal(result.sampleSize, 2);
  assert.equal(result.eligibleCount, 1);
  assert.equal(result.overestimatedCount, 1);
  assert.equal(result.percent, 100);
});

test('roadStates 输出 recommended/walked/unwalked 且保持边顺序', () => {
  const data = makeData();
  const state = {
    a1: { memTime: 10 },
    b1: { history: [{ ts: '2026-11-20T00:00:00.000Z' }] },
    c1: { memTime: 1 },
    d1: {},
  };
  const roads = InkkeepPath.roadStates({
    currentUnitId: 'a1',
    state,
    signals: [],
    links: data.links,
    data,
    units: unitsOf(data),
    recommendation: { unitId: 'b1' },
  });
  assert.deepEqual(roads.map(road => road.index), [0, 1, 2]);
  assert.deepEqual(roads.map(road => road.status), ['recommended', 'walked', 'unwalked']);
});

test('pathState 返回 visited 与 recommended 边键', () => {
  const data = makeData();
  const state = { a1: { memTime: 1 }, b1: { memTime: 1 }, c1: { memTime: 1 }, d1: {} };
  const result = InkkeepPath.pathState({
    currentUnitId: 'a1',
    state,
    signals: [],
    links: data.links,
    data,
    recommendation: { unitId: 'b1' },
  });
  assert.deepEqual(result.visited, ['building:b->building:c']);
  assert.equal(result.recommended, 'building:a->building:b');
});

test('所有入口不修改输入', () => {
  const data = deepFreeze(makeData());
  const state = deepFreeze({
    a1: { mastery: 50, difficulty: 50, nextReview: '2026-11-01T00:00:00.000Z' },
    b1: { mastery: 40, difficulty: 80, nextReview: '2026-11-01T00:00:00.000Z' },
    c1: { mastery: 30, difficulty: 70, nextReview: '2026-11-02T00:00:00.000Z' },
    d1: { mastery: 20, difficulty: 60, nextReview: '2026-12-01T00:00:00.000Z' },
  });
  const snapshot = JSON.stringify({ data, state });
  InkkeepPath.nextStopAt('a1', state, [], data.links, NOW, { data, units: unitsOf(data), isDue: isDueAt(NOW) });
  InkkeepPath.recommendChainAt('a1', state, [], data.links, NOW, 8, { data, units: unitsOf(data), isDue: isDueAt(NOW) });
  InkkeepPath.dailyPlanAt({ currentUnitId: 'a1', state, signals: [], links: data.links, data, units: unitsOf(data), nowMs: NOW, isDue: isDueAt(NOW) });
  InkkeepPath.calibrationAt([{ ts: '2026-11-20T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: 5 } }]);
  InkkeepPath.roadStates({ currentUnitId: 'a1', state, signals: [], links: data.links, data, recommendation: { unitId: 'b1' } });
  assert.equal(JSON.stringify({ data, state }), snapshot);
});

test('边界脏数据不抛错', () => {
  assert.doesNotThrow(() => InkkeepPath.nextStopAt(null, null, null, null, NOW, { data: { buildings: [], links: [] }, units: [] }));
  assert.deepEqual(InkkeepPath.recommendChainAt(null, {}, [], [], NOW, 0, { data: { buildings: [], links: [] }, units: [] }), []);
  assert.deepEqual(InkkeepPath.dailyPlanAt({ data: { buildings: [], links: [] }, units: [], nowMs: NOW }).items, []);
  assert.equal(InkkeepPath.calibrationAt(null).rate, null);
  assert.deepEqual(InkkeepPath.roadStates({}), []);
});
