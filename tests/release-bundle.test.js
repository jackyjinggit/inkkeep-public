'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BUNDLE_CLI = path.join(ROOT, 'scripts', 'release', 'bundle.mjs');
const ROLLBACK_CLI = path.join(ROOT, 'scripts', 'release', 'rollback.mjs');
const tempRoots = [];
let bundleModule;

test.before(async () => { bundleModule = await import('../scripts/release/bundle.mjs'); });
test.afterEach(() => { while (tempRoots.length) fs.rmSync(tempRoots.pop(), { recursive: true, force: true }); });

function makeTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inkkeep-bundle-'));
  tempRoots.push(root);
  return root;
}

function write(root, relativePath, content) {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

function makeReleaseFixture() {
  const root = makeTempRoot();
  const required = [
    'web/index.html', 'data/world-data.json', 'build_data.mjs', 'build_web.mjs',
    'src/kernel.js', 'src/three.bundle.js', 'src/path.js', 'src/assistant.js',
    'src/data-port.js', 'src/path-config.js', 'src/layer2-ui.js', 'src/layer2.css',
    'src/assistant-ui.js', 'src/assistant.css',
    'src/methods.js', 'src/ui.js', 'src/ui.css', 'src/world.js', 'src/camera.js', 'src/main.js',
    'scripts/release/check.mjs', 'scripts/release/data-schema.mjs', 'scripts/release/publish.mjs', 'scripts/release/bundle.mjs',
    'scripts/release/rollback.mjs', 'docs/learning-actions.md',
    'docs/contracts/lab-method-map.md', 'plugin/methods.json',
  ];
  for (const file of required) {
    if (file === 'docs/contracts/lab-method-map.md' || file === 'plugin/methods.json') {
      write(root, file, fs.readFileSync(path.join(ROOT, file), 'utf8'));
    } else {
      write(root, file, file === 'web/index.html' ? '<title>x</title>' + 'x'.repeat(500_100) : 'const fixture = true;\n');
    }
  }
  write(root, 'data/world-data.json', JSON.stringify({
    schemaVersion: 1,
    methods: ['recall', 'contrast', 'feynman', 'chunk', 'ablate'].map(id => ({ id, name: id })),
    buildings: [{ id: 'a', label: '甲殿', tag: 'fixture', defaultMethod: 'recall', pos: [0, 0, 0], color: '#ffffff', items: [{ id: 'a1', title: '甲一', excerpt: 'fixture', fullLen: 7, kind: 'answer', verification: { status: 'pending', checkedAt: null, checkedBy: null, evidence: [], missingFields: [], reason: null }, url: 'https://example.com/a1' }] }],
    links: [{ from: 'building:a', to: 'building:a', word: 'x', kind: 'co-occurrence', evidence: 'fixture', strength: 1 }],
  }));
  return root;
}

function runCli(cli, args, env = {}) {
  const clean = { ...process.env };
  for (const key of ['ALLOW_RELEASE', 'CLOUDFLARE_API_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'GITEE_TOKEN', 'GITEE_REPOSITORY']) delete clean[key];
  return spawnSync(process.execPath, [cli, ...args], { cwd: ROOT, env: { ...clean, ...env }, encoding: 'utf8', timeout: 60000 });
}

test('createBundle 复制允许清单并生成 SHA-256 清单', () => {
  const root = makeReleaseFixture();
  const result = bundleModule.createBundle({ rootDir: root, outDir: 'dist/release/test-bundle', version: '1.0.0', commit: 'abc123' });
  assert.equal(fs.existsSync(path.join(result.bundleDir, 'release-manifest.json')), true);
  assert.ok(result.manifest.artifacts.length >= 20);
  assert.equal(result.manifest.version, '1.0.0');
  assert.equal(result.manifest.commit, 'abc123');
  assert.ok(result.manifest.artifacts.every(artifact => /^[a-f0-9]{64}$/.test(artifact.sha256)));
});

test('verifyBundle 通过完整 bundle，拒绝篡改与路径逃逸', () => {
  const root = makeReleaseFixture();
  const result = bundleModule.createBundle({ rootDir: root, outDir: 'dist/release/test-bundle' });
  assert.equal(bundleModule.verifyBundle(result.bundleDir).ok, true);

  fs.appendFileSync(path.join(result.bundleDir, 'web', 'index.html'), 'tampered');
  assert.equal(bundleModule.verifyBundle(result.bundleDir).ok, false);

  const manifestPath = path.join(result.bundleDir, 'release-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.artifacts.push({ path: '../outside.txt', bytes: 0, sha256: '0'.repeat(64) });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const escaped = bundleModule.verifyBundle(result.bundleDir);
  assert.equal(escaped.ok, false);
  assert.ok(escaped.errors.some(error => error.type === 'path-escape'));
});

test('bundle CLI 在隔离目录创建 bundle，不部署', () => {
  const root = makeReleaseFixture();
  const result = runCli(BUNDLE_CLI, ['--root', root, '--out', 'dist/release/cli-bundle']);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /created:/);
  assert.equal(fs.existsSync(path.join(root, 'dist', 'release', 'cli-bundle', 'release-manifest.json')), true);
});

test('rollback CLI 对损坏 bundle 明确拒绝', () => {
  const root = makeTempRoot();
  write(root, 'release-manifest.json', JSON.stringify({ schemaVersion: 1, app: 'inkkeep', artifacts: [{ path: '../outside.txt', bytes: 0, sha256: '0'.repeat(64) }] }));
  const result = runCli(ROLLBACK_CLI, ['--bundle', root]);
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /path-escape|verification failed/);
});

test('rollback CLI 对完整 bundle 默认 dry-run', () => {
  const root = makeReleaseFixture();
  const created = bundleModule.createBundle({ rootDir: root, outDir: 'dist/release/rollback-bundle' });
  const result = runCli(ROLLBACK_CLI, ['--bundle', created.bundleDir, '--target', 'cloudflare']);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /DRY-RUN/);
  assert.match(result.stdout, /wrangler pages deploy web/);
});
