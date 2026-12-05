'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { fileURLToPath } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const CHECK_CLI = path.join(ROOT, 'scripts', 'release', 'check.mjs');
const PUBLISH_CLI = path.join(ROOT, 'scripts', 'release', 'publish.mjs');
const DEFAULT_FILES = [
  'web/index.html', 'data/world-data.json', 'build_data.mjs', 'build_web.mjs',
  'src/kernel.js', 'src/three.bundle.js', 'src/path.js', 'src/assistant.js',
  'src/data-port.js', 'src/path-config.js', 'src/layer2-ui.js', 'src/layer2.css',
  'src/assistant-ui.js', 'src/assistant.css',
  'src/methods.js', 'src/ui.js', 'src/ui.css', 'src/world.js', 'src/camera.js', 'src/main.js',
  'scripts/release/check.mjs', 'scripts/release/data-schema.mjs', 'scripts/release/publish.mjs', 'scripts/release/bundle.mjs',
  'scripts/release/rollback.mjs', 'docs/learning-actions.md',
  'docs/contracts/lab-method-map.md', 'plugin/methods.json',
];

let check;
let publish;
const tempRoots = [];

test.before(async () => {
  check = await import('../scripts/release/check.mjs');
  publish = await import('../scripts/release/publish.mjs');
});

test.afterEach(() => {
  while (tempRoots.length) fs.rmSync(tempRoots.pop(), { recursive: true, force: true });
});

function makeTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inkkeep-release-'));
  tempRoots.push(root);
  return root;
}

function write(root, relativePath, content) {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  return target;
}

function makeData() {
  return {
    schemaVersion: 1,
    methods: ['recall', 'contrast', 'feynman', 'chunk', 'ablate'].map(id => ({ id, name: id })),
    buildings: [{ id: 'a', label: '甲殿', tag: 'fixture', defaultMethod: 'recall', pos: [0, 0, 0], color: '#ffffff', items: [{ id: 'a1', title: '甲一', excerpt: 'fixture', fullLen: 7, kind: 'answer', verification: { status: 'pending', checkedAt: null, checkedBy: null, evidence: [], missingFields: [], reason: null }, url: 'https://example.com/a1' }] }],
    links: [{ from: 'building:a', to: 'building:a', word: 'x', kind: 'co-occurrence', evidence: 'fixture', strength: 1 }],
  };
}

function makeValidFixture() {
  const root = makeTempRoot();
  write(root, 'data/world-data.json', JSON.stringify(makeData(), null, 2) + '\n');
  write(root, 'web/index.html', '<!doctype html><title>fixture</title><script>' + 'x'.repeat(500_100) + '</script>\n');
  for (const file of DEFAULT_FILES) {
    if (file === 'web/index.html' || file === 'data/world-data.json') continue;
    if (file === 'docs/contracts/lab-method-map.md' || file === 'plugin/methods.json') {
      write(root, file, fs.readFileSync(path.join(ROOT, file), 'utf8'));
    } else {
      write(root, file, file.endsWith('.mjs') ? 'export const ok = true;\n' : 'const fixture = true;\n');
    }
  }
  return root;
}

function snapshot(root) {
  const rows = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      const relative = path.relative(root, full).replaceAll('\\', '/');
      if (entry.isDirectory()) { rows.push(['dir', relative]); walk(full); }
      else rows.push(['file', relative, crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')]);
    }
  }
  walk(root);
  return rows;
}

function runCli(cli, args, env = {}) {
  const clean = { ...process.env };
  for (const key of ['ALLOW_RELEASE', 'CLOUDFLARE_API_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'GITEE_TOKEN', 'GITEE_REPOSITORY']) delete clean[key];
  return spawnSync(process.execPath, [cli, ...args], { cwd: ROOT, env: { ...clean, ...env }, encoding: 'utf8', timeout: 60000 });
}

test('发布流程先验子资源再验入口件，两道线上闸都必跑', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'DEPLOY.md'), 'utf8');
  const assets = doc.indexOf('node tools/verify_assets.mjs --record');
  const live = doc.indexOf('node tools/verify_live.mjs --record');
  assert.ok(assets >= 0, '发布流程必须包含 verify_assets');
  assert.ok(live > assets, 'verify_live 必须在 verify_assets 之后');
});

test('check.mjs 导出纯校验函数', () => {
  assert.equal(typeof check.validateRelease, 'function');
  assert.equal(typeof check.scanText, 'function');
  assert.equal(typeof check.assertInsideRoot, 'function');
});

test('scanText 允许 data URL 与相对资源', () => {
  const text = [
    '<img src="data:image/png;base64,AAAA">',
    '<script src="./app.js"></script>',
    '<link href="../styles.css" rel="stylesheet">',
    'fetch("./local.json");',
    'const xhr = new XMLHttpRequest(); xhr.open("GET", "data.json");',
  ].join('\n');
  assert.deepEqual(check.scanText(text), []);
});

test('scanText 拒绝凭证、绝对路径和外部资源', () => {
  const samples = [
    'const token = "abcdefghijklmnop";',
    'PASSWORD=abcdefghijklmnop',
    'const vault = "C:" + "/Users/alice/notes";',
    'const note = "/home/alice/notes/a.md";',
    '<script src="https://cdn.example/app.js"></script>',
    'fetch("https://api.example/data");',
    'const socket = new WebSocket("wss://api.example/socket");',
  ];
  for (const sample of samples) assert.ok(check.scanText(sample).length > 0, sample);
});

test('validateRelease 接受完整临时夹具', () => {
  const root = makeValidFixture();
  const report = check.validateRelease({ rootDir: root });
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.equal(report.version, 1);
  assert.deepEqual(report.files.map(file => file.path), DEFAULT_FILES);
});

test('validateRelease 校验 lab 映射并拒绝非法 lab/method id', () => {
  const badLab = makeValidFixture();
  const labMapPath = path.join(badLab, 'docs', 'contracts', 'lab-method-map.md');
  const labMap = fs.readFileSync(labMapPath, 'utf8').replace('"labId": "cloze-space"', '"labId": "not-in-registry"');
  fs.writeFileSync(labMapPath, labMap);
  const labReport = check.validateRelease({ rootDir: badLab });
  assert.equal(labReport.ok, false);
  assert.ok(labReport.errors.some(error => error.type === 'lab-method-map' && /not-in-registry/.test(error.message)));

  const badMethod = makeValidFixture();
  const methodMapPath = path.join(badMethod, 'docs', 'contracts', 'lab-method-map.md');
  const methodMap = fs.readFileSync(methodMapPath, 'utf8').replace('"methodIds": ["recall"]', '"methodIds": ["not-a-method"]');
  fs.writeFileSync(methodMapPath, methodMap);
  const methodReport = check.validateRelease({ rootDir: badMethod });
  assert.equal(methodReport.ok, false);
  assert.ok(methodReport.errors.some(error => error.type === 'lab-method-map' && /not-a-method/.test(error.message)));
});

test('validateRelease 报告缺件、版本/数据错误与路径逃逸', () => {
  const root = makeValidFixture();
  fs.rmSync(path.join(root, 'src', 'path.js'));
  write(root, 'data/world-data.json', JSON.stringify({ ...makeData(), methods: [] }, null, 2));
  const report = check.validateRelease({ rootDir: root, requiredFiles: [...DEFAULT_FILES, '../outside.txt'] });
  assert.equal(report.ok, false);
  assert.ok(report.errors.some(error => error.type === 'missing-file'));
  assert.ok(report.errors.some(error => error.type === 'method-registry'));
  assert.ok(report.errors.some(error => error.type === 'path-escape'));
});

test('validateRelease 拒绝外部资源与纯逻辑模块越界', () => {
  const root = makeValidFixture();
  write(root, 'web/index.html', '<script src="https://cdn.example/app.js"></script>' + 'x'.repeat(500_100));
  write(root, 'src/assistant.js', 'fetch("https://example.com");\n');
  const report = check.validateRelease({ rootDir: root });
  assert.equal(report.ok, false);
  assert.ok(report.findings.some(finding => finding.type === 'external-resource'));
  assert.ok(report.errors.some(error => error.type === 'network-or-storage'));
});

test('validateRelease 接受 verification 对象并拒绝非法状态', () => {
  const root = makeValidFixture();
  const dataPath = path.join(root, 'data', 'world-data.json');
  const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  data.buildings[0].items[0].verification.status = 'bad';
  fs.writeFileSync(dataPath, JSON.stringify(data));
  const report = check.validateRelease({ rootDir: root });
  assert.equal(report.ok, false);
  assert.ok(report.errors.some(error => error.type === 'verification'));
});

test('assertInsideRoot 拒绝穿越与其他盘符', () => {
  const root = makeTempRoot();
  assert.equal(check.assertInsideRoot(root, path.join('dist', '..', 'web', 'index.html')), path.join(root, 'web', 'index.html'));
  assert.throws(() => check.assertInsideRoot(root, path.join('..', 'outside.txt')), error => error.code === 'PATH_ESCAPE');
  if (process.platform === 'win32') assert.throws(() => check.assertInsideRoot(root, 'Z:\\outside.txt'), error => error.code === 'PATH_ESCAPE');
});

test('check CLI dry-run 不改文件，缺件时明确非零', () => {
  const root = makeValidFixture();
  const before = snapshot(root);
  const ok = runCli(CHECK_CLI, ['--root', root]);
  assert.equal(ok.status, 0, ok.stderr || ok.stdout);
  assert.deepEqual(snapshot(root), before);

  const empty = makeTempRoot();
  write(empty, 'data/world-data.json', JSON.stringify(makeData()));
  const bad = runCli(CHECK_CLI, ['--root', empty]);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stdout + bad.stderr, /missing-file/);
});

test('publish CLI 默认 cloudbase dry-run，不执行命令', () => {
  const root = makeValidFixture();
  const before = snapshot(root);
  const result = runCli(PUBLISH_CLI, ['--root', root, '--target', 'cloudbase', '--dry-run']);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /DRY-RUN/);
  assert.match(result.stdout, /tcb hosting deploy web \/ -e '?<CLOUDBASE_ENV_ID>'? --verify/);
  assert.deepEqual(snapshot(root), before);
});

test('publish cloudbase 计划读取 envId 并保留 --verify', () => {
  const root = makeValidFixture();
  const plan = publish.buildPublishPlan({ rootDir: root, target: 'cloudbase', env: { CLOUDBASE_ENV_ID: 'env-test' } });
  assert.equal(plan.target, 'cloudbase');
  assert.deepEqual(plan.command, ['tcb', 'hosting', 'deploy', 'web', '/', '-e', 'env-test', '--verify']);
  assert.deepEqual(plan.requiredEnv, []);
});

test('publish cloudbase 执行门只依赖 ALLOW_RELEASE', () => {
  const root = makeValidFixture();
  const calls = [];
  const result = publish.runPublish({
    rootDir: root,
    target: 'cloudbase',
    execute: true,
    env: { ALLOW_RELEASE: '1', CLOUDBASE_ENV_ID: 'env-test' },
    spawn: (...args) => { calls.push(args); return { status: 0 }; },
  });
  assert.equal(result.ok, true);
  assert.equal(result.executed, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'tcb');
  assert.ok(calls[0][1].includes('hosting'));
});

test('publish 执行门拒绝未授权与缺凭证', () => {
  const root = makeValidFixture();
  const calls = [];
  const spawn = (...args) => { calls.push(args); return { status: 0 }; };
  const denied = publish.runPublish({ rootDir: root, target: 'cloudflare', execute: true, env: { CLOUDFLARE_API_TOKEN: 'test-only' }, spawn });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'release-not-allowed');
  const missing = publish.runPublish({ rootDir: root, target: 'cloudflare', execute: true, env: { ALLOW_RELEASE: '1' }, spawn });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'missing-credentials');
  assert.equal(calls.length, 0);
});

test('publish 在产品检查失败时不 spawn', () => {
  const root = makeTempRoot();
  write(root, 'data/world-data.json', JSON.stringify(makeData()));
  const calls = [];
  const result = publish.runPublish({
    rootDir: root,
    target: 'cloudflare',
    execute: true,
    env: { ALLOW_RELEASE: '1', CLOUDFLARE_API_TOKEN: 'test-only' },
    spawn: (...args) => { calls.push(args); return { status: 0 }; },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'release-check-failed');
  assert.equal(calls.length, 0);
});

test('publish 仅在双门与凭证齐全时 spawn', () => {
  const root = makeValidFixture();
  const calls = [];
  const result = publish.runPublish({
    rootDir: root,
    target: 'cloudflare',
    execute: true,
    env: { ALLOW_RELEASE: '1', CLOUDFLARE_API_TOKEN: 'test-only' },
    spawn: (...args) => { calls.push(args); return { status: 0 }; },
  });
  assert.equal(result.ok, true);
  assert.equal(result.executed, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'npx');
  assert.ok(calls[0][1].includes('wrangler'));
});
