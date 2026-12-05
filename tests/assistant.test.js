'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const Assistant = require('../src/assistant.js');
const InkkeepPath = require('../src/path.js');

const NOW = Date.parse('2026-11-26T12:00:00.000Z');

function makeData() {
  return {
    buildings: [
      { id: 'a', label: '甲殿', defaultMethod: 'recall', items: [{ id: 'a1', title: '甲一' }, { id: 'a2', title: '甲二' }] },
      { id: 'b', label: '乙殿', defaultMethod: 'contrast', items: [{ id: 'b1', title: '乙一' }] },
      { id: 'c', label: '丙殿', defaultMethod: 'feynman', items: [{ id: 'c1', title: '丙一' }] },
    ],
    links: [
      { from: 'building:a', to: 'building:b', word: 'ab', kind: 'shared-content', evidence: 'fixture', strength: 0.8 },
      { from: 'building:b', to: 'building:c', word: 'bc', kind: 'term-overlap', evidence: 'fixture', strength: 0.4 },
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

function makeSignals() {
  return [
    {
      id: 's1', ts: '2026-11-20T00:00:00.000Z', date: '2026-11-20',
      methodId: 'recall', action: 'review', questionId: 'a1', conceptIds: ['a1', 'missing'],
      result: { selfScore: 2, selfRating: 2 }, metrics: {}, source: 'web-demo',
    },
    {
      id: 's2', ts: '2026-11-25T00:00:00.000Z', date: '2026-11-25',
      methodId: 'contrast', action: 'diagnose', questionId: 'b1', conceptIds: ['b1', 'c1', 'ghost'],
      result: { differenceText: '甲与乙的边界不同' }, metrics: {}, source: 'web-demo',
    },
  ];
}

test('导出冻结常量与函数，并提供 UMD 浏览器全局', () => {
  assert.deepEqual(Assistant.INTENTS, {
    REVIEW_TODAY: 'review_today',
    DARKEST_HALL: 'darkest_hall',
    LAST_SELF_ASSESSMENT: 'last_self_assessment',
    VIEWPOINT_CONFLICT: 'viewpoint_conflict',
    CALIBRATION: 'calibration',
    UNKNOWN: 'unknown',
  });
  assert.equal(Assistant.HISTORY_LIMIT, 100);
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'assistant.js'), 'utf8');
  const sandbox = { window: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'assistant.js' });
  assert.equal(typeof sandbox.InkkeepAssistant.answer, 'function');
});

test('识别四类中文意图与优先级', () => {
  const { detectIntent, INTENTS } = Assistant;
  const cases = [
    ['今天复习什么？', INTENTS.REVIEW_TODAY],
    ['今日路线', INTENTS.REVIEW_TODAY],
    ['哪座殿堂最暗？', INTENTS.DARKEST_HALL],
    ['上次自评怎么样？', INTENTS.LAST_SELF_ASSESSMENT],
    ['谁和谁冲突？', INTENTS.VIEWPOINT_CONFLICT],
    ['我的自评校准怎么样？', INTENTS.CALIBRATION],
    ['我是不是高估了自己？', INTENTS.CALIBRATION],
    ['今天复习哪个观点冲突最暗？', INTENTS.VIEWPOINT_CONFLICT],
    ['今天复习哪个殿堂最暗，上次自评如何？', INTENTS.LAST_SELF_ASSESSMENT],
  ];
  for (const [question, expected] of cases) assert.equal(detectIntent(question), expected, question);
  for (const question of [undefined, null, 42, {}, '', '你好']) assert.equal(detectIntent(question), INTENTS.UNKNOWN);
});

test('今日复习回答消费真实 path.nextStopAt', () => {
  const data = makeData();
  const state = {
    a1: { mastery: 80, difficulty: 40, nextReview: '2026-12-01T00:00:00.000Z' },
    a2: { mastery: 90, difficulty: 30, nextReview: '2026-12-02T00:00:00.000Z' },
    b1: { mastery: 20, difficulty: 80, nextReview: '2026-11-01T00:00:00.000Z' },
    c1: { mastery: 55, difficulty: 60, nextReview: '2026-11-02T00:00:00.000Z' },
  };
  const result = Assistant.answerAt('今天复习什么？', state, [], data, NOW, {
    path: InkkeepPath,
    units: unitsOf(data),
    isDue: unit => !unit.nextReview || NOW >= Date.parse(unit.nextReview),
  });
  assert.deepEqual(Object.keys(result).sort(), ['cites', 'certain', 'text'].sort());
  assert.match(result.text, /乙一/);
  assert.deepEqual(result.cites, ['b1']);
  assert.equal(result.certain, true);
});

test('最暗殿堂按平均掌握度选择，同值按 ID', () => {
  const data = makeData();
  const state = { a1: { mastery: 90 }, a2: { mastery: 90 }, b1: { mastery: 10 }, c1: { mastery: 50 } };
  const result = Assistant.answerAt('哪座殿堂最暗？', state, [], data, NOW);
  assert.match(result.text, /乙殿/);
  assert.deepEqual(result.cites, ['b1']);
  assert.equal(result.certain, true);
});

test('最近自评与观点冲突读取真实信号并过滤越界出处', () => {
  const data = makeData();
  const state = {};
  const signals = makeSignals();
  const recall = Assistant.answerAt('上次自评？', state, signals, data, NOW);
  assert.match(recall.text, /2\/5/);
  assert.deepEqual(recall.cites, ['a1']);
  assert.equal(recall.certain, true);

  const conflict = Assistant.answerAt('观点冲突？', state, signals, data, NOW);
  assert.match(conflict.text, /甲与乙的边界不同/);
  assert.deepEqual(conflict.cites, ['b1', 'c1']);
  assert.equal(conflict.certain, true);
});

test('校准回答消费真实 signals，样本不足时明确降级', () => {
  const data = makeData();
  const signals = [
    { id: 'c1', ts: '2026-11-20T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: 5 } },
    { id: 'c2', ts: '2026-11-21T00:00:00.000Z', methodId: 'recall', action: 'review', questionId: 'a1', result: { selfScore: 2 } },
  ];
  const measured = Assistant.answerAt('我的自评校准怎么样？', {}, signals, data, NOW, { path: InkkeepPath });
  assert.match(measured.text, /高估率 100%/);
  assert.equal(measured.certain, true);
  assert.deepEqual(measured.cites, []);

  const insufficient = Assistant.answerAt('我是不是高估了自己？', {}, [signals[0]], data, NOW, { path: InkkeepPath });
  assert.match(insufficient.text, /样本不足/);
  assert.equal(insufficient.certain, false);
});

test('信号只给殿堂概念时，助手回退到 questionId 作为可点击出处', () => {
  const data = makeData();
  const signal = {
    id: 's3', ts: '2026-11-26T08:00:00.000Z', date: '2026-11-26',
    methodId: 'recall', action: 'review', questionId: 'a1', conceptIds: ['building:a'],
    result: { selfScore: 3, selfRating: 3 }, metrics: {}, source: 'web-demo',
  };
  const answer = Assistant.answerAt('上次自评？', {}, [signal], data, NOW);
  assert.deepEqual(answer.cites, ['a1']);
});

test('无数据与未知问题明确降级', () => {
  const unknown = Assistant.answerAt('宇宙的终点是什么？', {}, [], {}, NOW);
  assert.deepEqual(unknown, {
    text: '我暂时答不上来。请查看「数据与出处」面板；我不会编造。',
    cites: [],
    certain: false,
  });
  assert.deepEqual(Assistant.answerAt('上次自评？', {}, [], {}, NOW), {
    text: '暂无自评记录。', cites: [], certain: false,
  });
  assert.deepEqual(Assistant.answerAt('观点冲突？', {}, [], {}, NOW), {
    text: '暂无观点冲突记录。', cites: [], certain: false,
  });
});

test('appendMessage 保持纯函数、ISO 时间与 100 条上限', () => {
  const history = Object.freeze([Object.freeze({ role: 'user', text: '旧问题', at: '2026-11-25T00:00:00.000Z' })]);
  const next = Assistant.appendMessage(history, 'assistant', '旧回答', NOW);
  assert.equal(next.length, 2);
  assert.notEqual(next, history);
  assert.equal(next[0], history[0]);
  assert.deepEqual(next[1], { role: 'assistant', text: '旧回答', at: '2026-11-26T12:00:00.000Z' });

  const many = Array.from({ length: Assistant.HISTORY_LIMIT }, (_, index) => ({
    role: index % 2 ? 'assistant' : 'user', text: `m${index}`, at: '2026-11-25T00:00:00.000Z',
  }));
  const trimmed = Assistant.appendMessage(many, 'user', '新问题', NOW);
  assert.equal(trimmed.length, Assistant.HISTORY_LIMIT);
  assert.equal(trimmed[0].text, 'm1');
  assert.equal(trimmed[trimmed.length - 1].text, '新问题');
  assert.throws(() => Assistant.appendMessage([], 'system', 'x', NOW), error => error.code === 'ERR_INVALID_ROLE');
});

test('源码与运行环境禁用网络和 localStorage', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'assistant.js'), 'utf8');
  for (const token of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'importScripts', 'import(', 'localStorage']) {
    assert.equal(source.includes(token), false, `源码不得包含 ${token}`);
  }
  const sandbox = { module: { exports: {} }, window: {}, console };
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts']) {
    Object.defineProperty(sandbox, name, { configurable: true, get() { throw new Error(`${name} disabled`); } });
  }
  Object.defineProperty(sandbox, 'localStorage', { configurable: true, get() { throw new Error('localStorage disabled'); } });
  vm.runInNewContext(source, sandbox, { filename: 'assistant.js' });
  assert.deepEqual(Array.from(sandbox.module.exports.answerAt('未知问题', {}, [], {}, NOW).cites), []);
});
