'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'methods.js'), 'utf8');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'world-data.json'), 'utf8'));
const methodIds = data.methods.map(method => method.id);

function emittedMethodIds() {
  return [...source.matchAll(/emit\(\{[^}]*?methodId:\s*'([^']+)'/g)].map(match => match[1]);
}

test('五法 emit 全部使用 canonical methodId', () => {
  assert.deepEqual(methodIds, ['recall', 'contrast', 'feynman', 'chunk', 'ablate']);
  assert.deepEqual(emittedMethodIds(), methodIds);
  for (const legacy of ['recall-lab', 'attention-lab', 'skill-loader', 'gnn-lab', 'dropout-lab']) {
    assert.equal(source.includes(`methodId: '${legacy}'`), false, legacy);
  }
});

test('五法结果字段满足助手与验收契约', () => {
  assert.match(source, /selfScore:\s*s/);
  assert.match(source, /selfRating:\s*s/);
  assert.match(source, /differenceText/);
  assert.match(source, /pairEvidence/);
  assert.match(source, /explanation/);
  assert.match(source, /stuckAt/);
  assert.match(source, /gaps:/);
  assert.match(source, /hasGap/);
  assert.match(source, /hasDifference/);
  assert.match(source, /chunkName/);
  assert.match(source, /itemIds/);
  assert.match(source, /stillValid/);
  assert.match(source, /correct:/);
  assert.match(source, /quality:\s*s/);
  assert.match(source, /quality:\s*wrote\s*\?\s*4\s*:\s*2/);
  assert.match(source, /quality:\s*hasGap\s*\?\s*1\s*:\s*4/);
  assert.match(source, /quality:\s*tag\s*\?\s*3\s*:\s*2/);
  assert.match(source, /quality:\s*\(\{\s*holds:\s*4,\s*partial:\s*2,\s*breaks:\s*1\s*\}\)\[v\]/);
});

test('方法卡仍调用唯一内核 apply*，不复制公式', () => {
  for (const fn of ['applyRecall', 'applyContrast', 'applyFeynman', 'applyChunk', 'applyAblate']) {
    assert.match(source, new RegExp(`\\b${fn}\\(`), fn);
  }
  assert.doesNotMatch(source, /function\s+computeNextReviewSec/);
});
