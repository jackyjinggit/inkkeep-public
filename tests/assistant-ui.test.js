'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const AssistantUI = require('../src/assistant-ui.js');
const Assistant = require('../src/assistant.js');

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  };
}

test('导出对话窗函数、快捷问题与 UMD 浏览器全局', () => {
  assert.deepEqual(AssistantUI.QUICK_PROMPTS, ['今天复习什么？', '哪座殿堂最暗？', '上次自评怎么样？', '有没有观点冲突？', '我的自评校准怎么样？']);
  for (const name of ['normalizeHistory', 'loadHistory', 'saveHistory', 'browserStorage', 'historyForOpen', 'focusableWithin', 'answerQuestion', 'mountAssistantUI']) {
    assert.equal(typeof AssistantUI[name], 'function', name);
  }
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'assistant-ui.js'), 'utf8');
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'assistant-ui.js' });
  assert.equal(typeof sandbox.InkkeepAssistantUI.mountAssistantUI, 'function');
});

test('历史规范化过滤坏消息并限制 100 条', () => {
  const raw = [
    { role: 'user', text: '问题', at: '2026-11-26T08:00:00.000Z' },
    { role: 'system', text: '越权', at: '2026-11-26T08:00:00.000Z' },
    { role: 'assistant', text: '', at: '2026-11-26T08:00:00.000Z' },
    { role: 'assistant', text: '回答', at: 'bad-date' },
    null,
  ];
  assert.deepEqual(AssistantUI.normalizeHistory(raw), [raw[0]]);
  const many = Array.from({ length: 120 }, (_, index) => ({ role: 'user', text: `m${index}`, at: '2026-11-26T08:00:00.000Z' }));
  const normalized = AssistantUI.normalizeHistory(many);
  assert.equal(normalized.length, 100);
  assert.equal(normalized[0].text, 'm20');
});

test('历史持久化损坏 JSON 降级，存储失败显式抛出', () => {
  const storage = memoryStorage({ [AssistantUI.HISTORY_KEY]: '{bad' });
  assert.deepEqual(AssistantUI.loadHistory(storage), []);
  const message = { role: 'user', text: '今天复习什么？', at: '2026-11-26T08:00:00.000Z' };
  AssistantUI.saveHistory(storage, [message]);
  assert.deepEqual(AssistantUI.loadHistory(storage), [message]);
  assert.throws(() => AssistantUI.saveHistory(null, [message]), /存储不可用/);
});

test('重新打开对话窗时，存储不可用或为空不会清空内存历史', () => {
  const memory = [{ role: 'user', text: '内存问题', at: '2026-11-26T08:00:00.000Z' }];
  assert.equal(AssistantUI.historyForOpen(memory, null), memory);
  assert.equal(AssistantUI.historyForOpen(memory, memoryStorage()), memory);
  const stored = [{ role: 'assistant', text: '已保存', at: '2026-11-26T08:00:00.000Z' }];
  const storage = memoryStorage();
  AssistantUI.saveHistory(storage, stored);
  assert.deepEqual(AssistantUI.historyForOpen(memory, storage), stored);
});

test('focusableWithin 只返回可见且未禁用的控件', () => {
  const visible = { disabled: false, getClientRects: () => [{}] };
  const hidden = { disabled: false, getClientRects: () => [] };
  const disabled = { disabled: true, getClientRects: () => [{}] };
  const container = { querySelectorAll: () => [visible, hidden, disabled] };
  assert.deepEqual(AssistantUI.focusableWithin(container), [visible]);
});

test('answerQuestion 只消费助手模块并传递真实状态', () => {
  const calls = [];
  const fakeAssistant = {
    answer(...args) { calls.push(args); return { text: 'ok', cites: ['a1'], certain: true }; },
  };
  const state = { a1: { mastery: 10 } };
  const signals = [{ id: 's1' }];
  const data = { buildings: [] };
  const units = [{ id: 'a1' }];
  const pathModule = { nextStopAt() {} };
  const result = AssistantUI.answerQuestion('今天复习什么？', {
    assistant: fakeAssistant, state, signals, data, units, path: pathModule, tourCtx: { unitId: 'a1' },
  });
  assert.deepEqual(result, { text: 'ok', cites: ['a1'], certain: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '今天复习什么？');
  assert.equal(calls[0][1], state);
  assert.equal(calls[0][2], signals);
  assert.equal(calls[0][3], data);
  assert.deepEqual(calls[0][4], { unitId: 'a1' });
  assert.deepEqual(calls[0][5], { units, path: pathModule });
  assert.throws(() => AssistantUI.answerQuestion('x', { assistant: null }), /助手模块未加载/);
});

test('对话窗源码无网络请求，真实助手回答保持契约', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'assistant-ui.js'), 'utf8');
  for (const token of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'importScripts']) {
    assert.equal(source.includes(token), false, `源码不得包含 ${token}`);
  }
  const answer = Assistant.answer('上次自评怎么样？', {}, [{
    id: 's1', ts: '2026-11-26T08:00:00.000Z', date: '2026-11-26', methodId: 'recall', action: 'review',
    questionId: 'a1', conceptIds: ['a1'], result: { selfScore: 4 }, metrics: {}, source: 'web-demo',
  }], { buildings: [{ id: 'a', label: '甲殿', items: [{ id: 'a1' }] }] });
  assert.match(answer.text, /4\/5/);
  assert.deepEqual(answer.cites, ['a1']);
});
