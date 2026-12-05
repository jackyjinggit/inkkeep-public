'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

let verify;
test.before(async () => {
  verify = await import('../tools/verify_browser.mjs');
});

test('浏览器发现优先使用 CHROME_BIN', () => {
  const env = {
    CHROME_BIN: 'C:\\custom\\chrome.exe',
    PROGRAMFILES: 'C:\\Program Files',
    LOCALAPPDATA: 'fixtures\\local-app-data',
    PATH: 'C:\\path-chrome',
  };
  const existing = new Set([env.CHROME_BIN, `${env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`, 'C:\\path-chrome\\chrome.exe']);
  const found = verify.discoverChrome({
    env,
    platform: 'win32',
    exists: candidate => existing.has(candidate),
  });

  assert.deepEqual(found, { path: env.CHROME_BIN, source: 'CHROME_BIN' });
});

test('Windows 常见路径优先于 PATH', () => {
  const env = {
    PROGRAMFILES: 'C:\\Program Files',
    LOCALAPPDATA: 'fixtures\\local-app-data',
    PATH: 'C:\\path-chrome',
  };
  const common = `${env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`;
  const existing = new Set([common, 'C:\\path-chrome\\chrome.exe']);
  const found = verify.discoverChrome({
    env,
    platform: 'win32',
    exists: candidate => existing.has(candidate),
  });

  assert.deepEqual(found, { path: common, source: 'common-path' });
});

test('PATH 中发现 chrome 或 chromium', () => {
  for (const executable of ['chrome.exe', 'chromium.exe']) {
    const env = { PATH: 'C:\\first;C:\\second' };
    const candidate = `C:\\second\\${executable}`;
    const found = verify.discoverChrome({
      env,
      platform: 'win32',
      exists: value => value === candidate,
    });

    assert.deepEqual(found, { path: candidate, source: 'PATH' });
  }
});

test('找不到浏览器时返回 null', () => {
  assert.equal(verify.discoverChrome({
    env: {},
    platform: 'win32',
    exists: () => false,
  }), null);
});

test('视口环境变量支持 400px 窄屏并夹紧非法尺寸', () => {
  assert.deepEqual(verify.viewportFromEnv('400x800'), { width: 400, height: 800, deviceScaleFactor: 1 });
  assert.deepEqual(verify.viewportFromEnv('1x1'), { width: 320, height: 320, deviceScaleFactor: 1 });
  assert.deepEqual(verify.viewportFromEnv('9999x9999'), { width: 3840, height: 2160, deviceScaleFactor: 1 });
  assert.deepEqual(verify.viewportFromEnv(undefined), { width: 1440, height: 900, deviceScaleFactor: 1 });
});

test('28/0 且 restored=true 的 selftest 通过（施工单D T21/T22 + 施工单F T23/T24/T25 + 施工单H T26 并入分母）', () => {
  const verdict = verify.judgeVerification({
    selftest: { total: 28, pass: 28, fail: 0, skip: 0, restored: true, results: [] },
    consoleErrors: [],
    pageErrors: [],
    thirdPartyRequests: [],
    failedRequests: [],
    expectedAssets: [{ path: 'models/ai.glb', requested: true, status: 200, ok: true }],
  });

  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.failures, []);
});

test('selftest 任一硬判据不满足都失败', () => {
  const cases = [
    { total: 18, pass: 18, fail: 0, restored: true },
    { total: 28, pass: 27, fail: 1, restored: true },
    { total: 19, pass: 19, fail: 0, restored: false },
  ];

  for (const selftest of cases) {
    const verdict = verify.judgeVerification({
      selftest,
      consoleErrors: [],
      pageErrors: [],
      thirdPartyRequests: [],
      failedRequests: [],
      expectedAssets: [],
    });
    assert.equal(verdict.ok, false);
    assert.ok(verdict.failures.length > 0);
  }
});

test('控制台错误、页面异常、第三方请求或失败请求都会导致失败', () => {
  const selftest = { total: 28, pass: 28, fail: 0, skip: 0, restored: true };
  const diagnostics = [
    { consoleErrors: [{ text: 'boom' }] },
    { pageErrors: [{ text: 'uncaught' }] },
    { thirdPartyRequests: [{ url: 'https://example.com/extra.js' }] },
    { failedRequests: [{ url: 'http://127.0.0.1/models/ai.glb', status: 404 }] }, // repo-scan:allow
  ];

  for (const diagnostic of diagnostics) {
    const verdict = verify.judgeVerification({
      selftest,
      consoleErrors: [],
      pageErrors: [],
      thirdPartyRequests: [],
      failedRequests: [],
      expectedAssets: [],
      ...diagnostic,
    });
    assert.equal(verdict.ok, false);
    assert.ok(verdict.failures.length > 0);
  }
});

test('预期同源资源未请求或加载失败都会导致失败', () => {
  const selftest = { total: 28, pass: 28, fail: 0, skip: 0, restored: true };
  const cases = [
    [{ path: 'models/ai.glb', requested: false, status: null, ok: false }],
    [{ path: 'models/ai.glb', requested: true, status: 404, ok: false }],
  ];

  for (const expectedAssets of cases) {
    const verdict = verify.judgeVerification({
      selftest,
      consoleErrors: [],
      pageErrors: [],
      thirdPartyRequests: [],
      failedRequests: [],
      expectedAssets,
    });
    assert.equal(verdict.ok, false);
    assert.ok(verdict.failures.length > 0);
  }
});

test('缺失或非对象 selftest 结果失败且不抛异常', () => {
  for (const selftest of [undefined, null, 'bad']) {
    const verdict = verify.judgeVerification({
      selftest,
      consoleErrors: [],
      pageErrors: [],
      thirdPartyRequests: [],
      failedRequests: [],
      expectedAssets: [],
    });
    assert.equal(verdict.ok, false);
    assert.ok(verdict.failures.length > 0);
  }
});
