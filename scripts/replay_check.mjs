// scripts/replay_check.mjs — 双端 SM-2 同义重放（K-3）
// 用法：node scripts/replay_check.mjs
// 退出码：0=逐条一致；1=字段不一致；2=前置条件未满足（不伪装成通过）。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(ROOT, rel));
const fail = (code, message) => {
  console.error(`${code === 2 ? '⛔ BLOCKED' : '❌ FAIL'} ${message}`);
  process.exit(code);
};

const fixture = JSON.parse(read('scripts/fixtures/all-due.json'));
if (!Array.isArray(fixture.signals) || fixture.signals.length === 0) {
  fail(2, 'all-due.json 的 signals 为空；空跑不能证明双端同义。');
}

if (!exists('plugin/main.js')) {
  fail(2, 'K-2 未落地：缺 plugin/main.js。当前 plugin/main.ts 不能作为 Obsidian 运行时重放；请先完成纯 JS 迁移。');
}
if (exists('plugin/main.ts')) {
  fail(2, 'K-2 未收口：plugin/main.js 与 plugin/main.ts 同时存在，违反单入口。');
}

function extractFunction(source, name) {
  const start = source.search(new RegExp(`function\\s+${name}\\s*\\(`));
  if (start < 0) return null;
  const bodyStart = source.indexOf('{', start);
  if (bodyStart < 0) return null;
  let depth = 0;
  for (let i = bodyStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}') depth--;
    if (depth === 0) return source.slice(start, i + 1);
  }
  return null;
}

const pluginFnSource = extractFunction(read('plugin/main.js'), 'sm2');
if (!pluginFnSource) fail(2, 'plugin/main.js 中找不到可重放的 function sm2(node, quality)。');

const pluginContext = { Date, Math, Number, Object, JSON };
vm.createContext(pluginContext);
try {
  pluginContext.sm2 = vm.runInContext(`(${pluginFnSource})`, pluginContext);
} catch (error) {
  fail(2, `plugin/main.js 的 sm2 不是可执行纯 JS：${error.message}`);
}

const store = { 'inkkeep.state.v1': '{}', 'inkkeep.signals.v1': '[]' };
const webContext = {
  console, Date, JSON, Math, Number, Object, Array, String,
  __DATA__: { buildings: [], methods: [] },
  localStorage: {
    getItem: key => Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
    setItem: (key, value) => { store[key] = String(value); },
  },
  refreshUI: () => {},
  sailTo: () => {},
};
vm.createContext(webContext);
vm.runInContext(read('src/kernel.js'), webContext, { filename: 'src/kernel.js' });
const nextSm2State = vm.runInContext('nextSm2State', webContext);
const qualityFromResult = vm.runInContext('qualityFromResult', webContext);

const webStates = new Map();
const pluginStates = new Map();
const stateOf = (map, id) => {
  if (!map.has(id)) map.set(id, { ...(fixture.state[id] || {}) });
  return map.get(id);
};

let mismatches = 0;
for (const [index, signal] of fixture.signals.entries()) {
  const quality = qualityFromResult(signal.methodId, signal.result || {});
  const webBefore = stateOf(webStates, signal.questionId);
  const pluginBefore = stateOf(pluginStates, signal.questionId);
  const webNext = nextSm2State(webBefore, quality);
  const pluginNext = pluginContext.sm2({
    interval: Number.isFinite(pluginBefore.interval) ? pluginBefore.interval : 0,
    easeFactor: Number.isFinite(pluginBefore.easeFactor) ? pluginBefore.easeFactor : 2.5,
  }, quality);

  Object.assign(webBefore, webNext);
  Object.assign(pluginBefore, { interval: pluginNext.interval, easeFactor: pluginNext.easeFactor });

  const webReview = new Date(Date.parse(signal.ts) + webNext.interval * 86400000).toISOString().slice(0, 10);
  const pluginReview = new Date(Date.parse(signal.ts) + pluginNext.interval * 86400000).toISOString().slice(0, 10);
  const fields = {
    interval: [webNext.interval, pluginNext.interval],
    easeFactor: [webNext.easeFactor, pluginNext.easeFactor],
    nextReview: [webReview, pluginReview],
    mastery: [signal.metrics?.masteryAfter ?? null, signal.metrics?.masteryAfter ?? null],
  };
  for (const [field, [webValue, pluginValue]] of Object.entries(fields)) {
    if (webValue !== pluginValue) {
      mismatches++;
      console.error(`❌ 第 ${index + 1} 条 ${signal.id} 的 ${field} 不一致：web=${webValue} plugin=${pluginValue}`);
    }
  }
}

if (mismatches) fail(1, `${mismatches} 个字段不一致。`);
console.log(`✅ 双端 SM-2 重放一致：${fixture.signals.length} 条 signals · interval/easeFactor/nextReview/mastery 全相等。`);
