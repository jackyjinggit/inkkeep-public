'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'kernel.js'), 'utf8');

function loadKernel(seedState = {}) {
  const store = {
    'inkkeep.state.v1': JSON.stringify(seedState),
    'inkkeep.signals.v1': '[]',
  };
  const context = {
    console,
    Date,
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    __DATA__: { buildings: [], methods: [] },
    localStorage: {
      getItem: key => Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
      setItem: (key, value) => { store[key] = String(value); },
    },
    refreshUI: () => {},
    sailTo: () => {},
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'src/kernel.js' });
  return { context, store };
}

function run(context, code) {
  return vm.runInContext(code, context);
}

test('SM-2 连续三次成功回忆按 1 → 6 → 6×EF 递推', () => {
  const { context } = loadKernel();
  const unit = { reps: 0, interval: 0, easeFactor: 2.5, history: [] };
  const intervals = [];
  const eases = [];
  for (let i = 0; i < 3; i++) {
    const next = run(context, `nextSm2State(${JSON.stringify(unit)}, 4)`);
    Object.assign(unit, next);
    intervals.push(next.interval);
    eases.push(next.easeFactor);
  }
  assert.deepEqual(intervals, [1, 6, 15]);
  assert.deepEqual(eases, [2.52, 2.54, 2.56]);
});

test('SM-2 quality ≤ 1 时 reps 归零、interval=1，EF 仍按原式更新', () => {
  const { context } = loadKernel();
  const next = run(context, 'nextSm2State({ reps: 4, interval: 30, easeFactor: 2.5, history: [] }, 0)');
  assert.equal(next.reps, 0);
  assert.equal(next.interval, 1);
  assert.equal(next.easeFactor, 2.2);
});

test('旧状态按 history.length 迁移 reps，并补默认 EF/interval', () => {
  const { context } = loadKernel({
    legacy: { mastery: 42, memTime: 518400, nextReview: null, history: [{}, {}] },
  });
  const unit = run(context, 'getUnit("legacy")');
  assert.equal(unit.reps, 2);
  assert.equal(unit.easeFactor, 2.5);
  assert.equal(unit.interval, 6);
});

test('五法 quality 映射与提案一致', () => {
  const { context } = loadKernel();
  const cases = [
    ['recall', { selfScore: 0 }, 0],
    ['recall', { selfScore: 5 }, 5],
    ['contrast', { wroteContrast: true }, 4],
    ['contrast', { wroteContrast: false }, 2],
    ['feynman', { stuckAt: '卡点' }, 1],
    ['feynman', { stuckAt: '' }, 4],
    ['chunk', { chunkName: '记忆科学' }, 3],
    ['chunk', { chunkName: '' }, 2],
    ['ablate', { verdict: 'holds' }, 4],
    ['ablate', { verdict: 'partial' }, 2],
    ['ablate', { verdict: 'breaks' }, 1],
  ];
  for (const [methodId, result, expected] of cases) {
    assert.equal(run(context, `qualityFromResult(${JSON.stringify(methodId)}, ${JSON.stringify(result)})`), expected);
  }
});

test('emit 保持顶层 10 字段，metrics 增加 reps/easeFactor 且次日到期', () => {
  const { context, store } = loadKernel();
  const sig = run(context, `emit({ methodId: 'recall', action: 'review', unitId: 'u1', result: { selfScore: 4 }, quality: 4 })`);
  assert.deepEqual(Object.keys(sig), ['id', 'ts', 'date', 'methodId', 'action', 'questionId', 'conceptIds', 'result', 'metrics', 'source']);
  assert.deepEqual(Object.keys(sig.metrics), ['masteryBefore', 'masteryAfter', 'memTime', 'nextReview', 'reps', 'easeFactor']);
  assert.equal(sig.metrics.reps, 1);
  assert.equal(sig.metrics.easeFactor, 2.52);
  assert.equal(sig.metrics.memTime, 86400);
  const unit = run(context, 'getUnit("u1")');
  assert.equal(unit.interval, 1);
  assert.match(unit.nextReview, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(unit.nextReview.slice(0, 10), new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  assert.equal(sig.metrics.nextReview, unit.nextReview);
  assert.equal(JSON.parse(store['inkkeep.signals.v1']).length, 1);
});
