'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { calibrationAt } = require('../src/path.js');

function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'fixtures', `${name}.json`), 'utf8'));
}

test('七份 fixture 的逐条数、stats.items 与四档之和一致', () => {
  const names = ['empty', 'single-hall', 'full-8halls', 'all-due', 'none-due', 'low-mastery', 'high-mastery'];
  for (const name of names) {
    const data = fixture(name).data;
    const items = data.buildings.flatMap(b => b.items).length;
    const verification = Object.values(data.stats.verification).reduce((sum, value) => sum + value, 0);
    assert.equal(items, data.stats.items, `${name} 逐条数应等于 stats.items`);
    assert.equal(verification, data.stats.items, `${name} 四档之和应等于 stats.items`);
  }
});

test('low-mastery 与 all-due 的校准指标由 signals 可复算', () => {
  for (const name of ['low-mastery', 'all-due']) {
    const data = fixture(name);
    assert.deepEqual(data.expect.calibration, calibrationAt(data.signals));
  }
});

test('校准验收确定值：low-mastery 67%，all-due 50%', () => {
  const low = fixture('low-mastery').expect.calibration;
  const allDue = fixture('all-due').expect.calibration;
  assert.equal(low.eligibleCount, 3);
  assert.equal(low.overestimatedCount, 2);
  assert.equal(low.percent, 67);
  assert.equal(allDue.eligibleCount, 2);
  assert.equal(allDue.overestimatedCount, 1);
  assert.equal(allDue.percent, 50);
});
