'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const PathConfig = require('../src/path-config.js');
const InkkeepPath = require('../src/path.js');

function data() {
  return {
    buildings: [
      { id: 'a', label: '甲殿', items: [{ id: 'a1' }, { id: 'a2' }] },
      { id: 'b', label: '乙殿', items: [{ id: 'b1' }] },
      { id: 'c', label: '丙殿', items: [{ id: 'c1' }] },
    ],
    links: [
      { from: 'building:a', to: 'building:b', word: 'ab', kind: 'shared-content', evidence: 'fixture', strength: 0.8 },
      { from: 'building:b', to: 'building:c', word: 'bc', kind: 'term-overlap', evidence: 'fixture', strength: 0.4 },
    ],
  };
}

function unitsOf(input) {
  return input.buildings.flatMap(building => building.items.map(item => ({
    ...item,
    buildingId: building.id,
    buildingLabel: building.label,
    method: building.id === 'a' ? 'recall' : building.id === 'b' ? 'contrast' : 'feynman',
  })));
}

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { getItem: key => map.has(key) ? map.get(key) : null, setItem: (key, value) => map.set(key, String(value)) };
}

const NOW = Date.parse('2026-11-26T12:00:00.000Z');

test('导出冻结常量与函数，并提供 UMD/CommonJS 双入口', () => {
  assert.deepEqual(PathConfig.DEFAULT_CONFIG, { limit: 5, focusBuilding: 'all', includePracticedToday: true, excludeMethods: [] });
  for (const name of ['normalizeConfig', 'filterUnits', 'recommendWithConfig', 'loadConfig', 'saveConfig', 'describeConfig']) {
    assert.equal(typeof PathConfig[name], 'function', name);
  }
});

test('normalizeConfig 校验 limit、殿堂与方法', () => {
  const input = data();
  assert.deepEqual(PathConfig.normalizeConfig({}, input), PathConfig.DEFAULT_CONFIG);
  assert.equal(PathConfig.normalizeConfig({ limit: 3, focusBuilding: 'b', excludeMethods: ['recall', 'recall', 'bad'] }, input).excludeMethods.length, 1);
  assert.throws(() => PathConfig.normalizeConfig({ limit: 0 }, input), error => error.code === 'ERR_INVALID_CONFIG');
  assert.throws(() => PathConfig.normalizeConfig({ limit: 9 }, input), error => error.code === 'ERR_INVALID_CONFIG');
  assert.throws(() => PathConfig.normalizeConfig({ focusBuilding: 'missing' }, input), error => error.code === 'ERR_INVALID_CONFIG');
});

test('filterUnits 按殿堂、方法和今天已练过滤', () => {
  const input = data();
  const units = unitsOf(input);
  const state = { a1: { history: [{ ts: '2026-11-26T08:00:00.000Z' }] } };
  const filtered = PathConfig.filterUnits(units, {
    limit: 5,
    focusBuilding: 'all',
    includePracticedToday: false,
    excludeMethods: ['contrast'],
  }, state, NOW);
  assert.deepEqual(filtered.map(unit => unit.id), ['a2', 'c1']);
});

test('recommendWithConfig 复用 path 排序并限制站数', () => {
  const input = data();
  const units = unitsOf(input);
  const state = {
    a1: { mastery: 80, difficulty: 40, nextReview: '2026-12-01T00:00:00.000Z' },
    a2: { mastery: 70, difficulty: 50, nextReview: '2026-12-01T00:00:00.000Z' },
    b1: { mastery: 20, difficulty: 80, nextReview: '2026-11-01T00:00:00.000Z' },
    c1: { mastery: 50, difficulty: 60, nextReview: '2026-11-02T00:00:00.000Z' },
  };
  const result = PathConfig.recommendWithConfig({
    currentUnitId: 'a1',
    state,
    signals: [],
    links: input.links,
    data: input,
    units,
    config: { limit: 2, focusBuilding: 'all', includePracticedToday: true, excludeMethods: [] },
    nowMs: NOW,
    path: InkkeepPath,
  });
  assert.equal(result.chain.length, 2);
  assert.equal(result.chain.includes('a1'), false);
  assert.equal(result.filteredCount, 4);
});

test('loadConfig/saveConfig 持久化并容错损坏 JSON', () => {
  const input = data();
  const storage = memoryStorage();
  const saved = PathConfig.saveConfig(storage, { limit: 3, focusBuilding: 'b', includePracticedToday: false, excludeMethods: ['recall'] }, input);
  assert.deepEqual(PathConfig.loadConfig(storage, input), saved);
  storage.setItem(PathConfig.STORAGE_KEY, '{bad');
  assert.deepEqual(PathConfig.loadConfig(storage, input), PathConfig.DEFAULT_CONFIG);
});

test('describeConfig 输出人话', () => {
  const input = data();
  const text = PathConfig.describeConfig({ limit: 3, focusBuilding: 'b', includePracticedToday: false, excludeMethods: ['recall'] }, input);
  assert.match(text, /最多 3 站/);
  assert.match(text, /乙殿/);
  assert.match(text, /排除今天已练/);
  assert.match(text, /recall/);
});
