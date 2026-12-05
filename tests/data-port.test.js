'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const DataPort = require('../src/data-port.js');

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
    _map: map,
  };
}

function validSignal(id = 'sig-1', overrides = {}) {
  return {
    id,
    ts: '2026-11-26T00:00:00.000Z',
    date: '2026-11-26',
    methodId: 'recall',
    action: 'review',
    questionId: 'u1',
    conceptIds: ['u1'],
    result: { selfScore: 3 },
    metrics: { masteryAfter: 40 },
    source: 'web-demo',
    ...overrides,
  };
}

function validDataset(overrides = {}) {
  return {
    schemaVersion: 1,
    app: 'inkkeep',
    exportedAt: '2026-11-26T00:00:00.000Z',
    state: { u1: { mastery: 40, difficulty: 50, attention: 50, memTime: 10, nextReview: '2026-11-27', tags: [], gaps: [], history: [] } },
    signals: [validSignal()],
    assistantHistory: [{ role: 'user', text: '问题', at: '2026-11-26T00:00:00.000Z' }],
    pathConfig: { limit: 5, focusBuilding: 'all', includePracticedToday: true, excludeMethods: [] },
    ...overrides,
  };
}

test('导出冻结常量与函数，并提供 UMD/CommonJS 双入口', () => {
  assert.equal(DataPort.SCHEMA_VERSION, 1);
  assert.deepEqual(DataPort.METHOD_IDS, ['recall', 'contrast', 'feynman', 'chunk', 'ablate']);
  for (const name of ['buildExport', 'serializeExport', 'parseImport', 'planImport', 'collectLocalData', 'writeLocalData', 'backupLocalData', 'restoreBackup']) {
    assert.equal(typeof DataPort[name], 'function', name);
  }
});

test('buildExport/serializeExport/parseImport 往返一致', () => {
  const data = DataPort.buildExport(validDataset());
  const text = DataPort.serializeExport(data);
  const parsed = DataPort.parseImport(text);
  assert.deepEqual(parsed, data);
  assert.equal(text.endsWith('\n'), true);
});

test('拒绝错误版本、错误 app 与非法 JSON', () => {
  assert.throws(() => DataPort.parseImport(JSON.stringify(validDataset({ schemaVersion: 2 }))), error => error.code === 'ERR_UNSUPPORTED_VERSION');
  assert.throws(() => DataPort.parseImport(JSON.stringify(validDataset({ app: 'other' }))), error => error.code === 'ERR_INVALID_APP');
  assert.throws(() => DataPort.parseImport('{bad'), error => error.code === 'ERR_INVALID_JSON');
});

test('拒绝信号缺字段、多字段、重复 ID 与非法 methodId', () => {
  const missing = validSignal();
  delete missing.source;
  assert.throws(() => DataPort.validateDataSet(validDataset({ signals: [missing] })), error => error.code === 'ERR_INVALID_SIGNAL');
  const extra = validSignal('sig-1', { extra: true });
  assert.throws(() => DataPort.validateDataSet(validDataset({ signals: [extra] })), error => error.code === 'ERR_INVALID_SIGNAL');
  assert.throws(() => DataPort.validateDataSet(validDataset({ signals: [validSignal('same'), validSignal('same')] })), error => error.code === 'ERR_DUPLICATE_SIGNAL');
  assert.throws(() => DataPort.validateDataSet(validDataset({ signals: [validSignal('s', { methodId: 'recall-lab' })] })), error => error.code === 'ERR_INVALID_SIGNAL');
});

test('拒绝越界状态、非法日期与危险键', () => {
  assert.throws(() => DataPort.validateDataSet(validDataset({ state: { u1: { mastery: 101 } } })), error => error.code === 'ERR_INVALID_STATE');
  assert.throws(() => DataPort.validateDataSet(validDataset({ state: { u1: { nextReview: 'not-a-date' } } })), error => error.code === 'ERR_INVALID_STATE');
  const dangerous = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => DataPort.validateDataSet(validDataset({ state: dangerous })), error => error.code === 'ERR_UNSAFE_KEY');
});

test('merge 保留现有并覆盖同 ID，replace 完全替换', () => {
  const current = validDataset({
    state: { u1: { mastery: 10 }, u2: { mastery: 20 } },
    signals: [validSignal('s1')],
    assistantHistory: [{ role: 'user', text: '旧', at: '2026-11-25T00:00:00.000Z' }],
  });
  const incoming = validDataset({
    state: { u2: { mastery: 99 }, u3: { mastery: 30 } },
    signals: [validSignal('s2')],
    assistantHistory: [{ role: 'assistant', text: '新', at: '2026-11-26T00:00:00.000Z' }],
  });
  const merged = DataPort.planImport(current, incoming, 'merge');
  assert.deepEqual(Object.keys(merged.data.state).sort(), ['u1', 'u2', 'u3']);
  assert.equal(merged.data.state.u2.mastery, 99);
  assert.deepEqual(merged.data.signals.map(signal => signal.id), ['s1', 's2']);
  assert.equal(merged.data.assistantHistory.length, 2);

  const replaced = DataPort.planImport(current, incoming, 'replace');
  assert.deepEqual(Object.keys(replaced.data.state).sort(), ['u2', 'u3']);
  assert.deepEqual(replaced.data.signals.map(signal => signal.id), ['s2']);
});

test('collect/write/backup/restore 使用注入 storage', () => {
  const storage = memoryStorage();
  const data = DataPort.buildExport(validDataset());
  DataPort.writeLocalData(storage, data);
  const collected = DataPort.collectLocalData(storage);
  assert.deepEqual(collected.state, data.state);
  assert.deepEqual(collected.signals, data.signals);

  const changed = DataPort.buildExport(validDataset({ state: { u2: { mastery: 80 } }, signals: [] }));
  DataPort.writeLocalData(storage, changed);
  DataPort.backupLocalData(storage);
  DataPort.writeLocalData(storage, data);
  const restored = DataPort.restoreBackup(storage);
  assert.deepEqual(restored.state, changed.state);
});

test('损坏 storage 明确报错，不静默覆盖', () => {
  const storage = memoryStorage({ [DataPort.STORAGE_KEYS.state]: '{bad' });
  assert.throws(() => DataPort.collectLocalData(storage), error => error.code === 'ERR_STORAGE_CORRUPT');
});
