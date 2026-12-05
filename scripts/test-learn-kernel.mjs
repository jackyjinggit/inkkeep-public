#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const kernelPath = path.resolve('plugin/learn-kernel/main.js');
const source = fs.readFileSync(kernelPath, 'utf8');
const module = { exports: {} };

class Plugin {}
class TFile {}
class Notice {}

vm.runInNewContext(source, {
  module,
  exports: module.exports,
  require: (name) => {
    if (name === 'obsidian') return { Plugin, TFile, Notice };
    return require(name);
  },
  console,
  setTimeout,
  clearTimeout,
  Date,
}, { filename: kernelPath });

const KernelPlugin = module.exports;
const { clampPercent, difficultyToPercent, computeNextReviewSec, parseTs } = KernelPlugin.__internals;

assert.equal(clampPercent('bad'), 50);
assert.equal(clampPercent('bad', 0), 0);
assert.equal(clampPercent(120), 100);
assert.equal(clampPercent(-1), 0);
assert.equal(difficultyToPercent('3'), 60);
assert.equal(difficultyToPercent('bad'), 50);
assert.equal(parseTs('bad-date'), null);
assert.equal(parseTs(0), 0);
assert.ok(Number.isFinite(computeNextReviewSec('bad', 200, -10)));

const plugin = new KernelPlugin();
const [signal] = plugin.adapter('fixture', { items: [{ id: 'q-1', ts: 'bad-date', mastery: 42 }] });
assert.equal(signal.questionId, 'q-1');
assert.notEqual(signal.ts, '1970-01-01T00:00:00.000Z');
assert.ok(Date.parse(signal.ts) > Date.now() - 60_000);

console.log('learn-kernel checks passed');
