'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('构建产物只有一个 script 闭合标签，入口在闭合前', async () => {
  const { compose } = await import('../build_web.mjs');
  const html = compose();
  const closes = html.match(/<\/script\s*>/gi) || [];
  assert.equal(closes.length, 1);
  assert.ok(html.indexOf('window.inkkeep =') >= 0);
  assert.ok(html.indexOf('window.inkkeep =') < html.toLowerCase().indexOf('</script>'));
  assert.equal(html.includes('//__ASSISTANT_UI__'), false);
  assert.equal(html.includes('/*__ASSISTANT_CSS__*/'), false);
  assert.ok(html.includes('dailyPlanAt'));
  assert.ok(html.includes('calibrationAt'));
  assert.ok(html.includes("CALIBRATION: 'calibration'"));
});

test('src JavaScript 不得夹带 HTML script 闭合标签', () => {
  const dir = path.join(ROOT, 'src');
  for (const name of fs.readdirSync(dir).filter(name => name.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.equal(/<\/script\s*>/i.test(source), false, `${name} 不得包含 </script>`);
  }
});

test('HUD 消费 dailyPlan，内核 nextReview 保持 ISO 时间戳', () => {
  const ui = fs.readFileSync(path.join(ROOT, 'src', 'ui.js'), 'utf8');
  const kernel = fs.readFileSync(path.join(ROOT, 'src', 'kernel.js'), 'utf8');
  assert.match(ui, /InkkeepPath\.dailyPlan\(/);
  assert.match(ui, /今日计划/);
  assert.doesNotMatch(ui, /const ranked = \[\.\.\.UNITS\]\.sort/);
  assert.match(kernel, /const nr = new Date\([^\n]+\)\.toISOString\(\);/);
});
