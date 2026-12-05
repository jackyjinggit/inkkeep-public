'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const NOW = '2026-11-27T00:00:00.000Z';

function copy(relative, cwd) {
  const target = path.join(cwd, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(ROOT, relative), target);
}

function run(script, cwd, dataTime) {
  const result = spawnSync(process.execPath, [script, `--now=${NOW}`], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      INKKEEP_BUILD_TIME: dataTime,
      // 故意与 CLI --now 不同：验证 CLI 优先级，而不是被环境变量掩盖。
      INKKEEP_FIXTURE_TIME: '2020-01-01T00:00:00.000Z',
    },
  });
  assert.equal(result.status, 0, `${script} 失败：${result.stdout}\n${result.stderr}`);
}

function prepareRepo(cwd) {
  copy('build_data.mjs', cwd);
  copy('scripts/make_fixtures.mjs', cwd);
  copy('scripts/lib/clock.mjs', cwd);
  copy('src/path.js', cwd);
  copy('src/world.js', cwd);
  fs.cpSync(path.join(ROOT, 'data', 'raw'), path.join(cwd, 'data', 'raw'), { recursive: true });
  return JSON.parse(fs.readFileSync(path.join(cwd, 'data', 'raw', 'provenance.json'), 'utf8')).fetchedAt;
}

function digest(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function snapshot(cwd) {
  const files = [
    'data/world-data.json',
    ...fs.readdirSync(path.join(cwd, 'scripts', 'fixtures'))
      .filter(name => name.endsWith('.json'))
      .sort()
      .map(name => `scripts/fixtures/${name}`),
  ];
  return Object.fromEntries(files.map(file => [file, digest(path.join(cwd, file))]));
}

test('固定 --now 后，数据与七份 fixture 连跑两次逐字节一致', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'inkkeep-repro-'));
  try {
    const dataTime = prepareRepo(cwd);

    run('build_data.mjs', cwd, dataTime);
    run('scripts/make_fixtures.mjs', cwd, dataTime);
    const first = snapshot(cwd);

    run('build_data.mjs', cwd, dataTime);
    run('scripts/make_fixtures.mjs', cwd, dataTime);
    const second = snapshot(cwd);

    assert.equal(Object.keys(first).length, 8, '应包含 world-data 与七份 fixture');
    assert.deepEqual(second, first);
    const data = JSON.parse(fs.readFileSync(path.join(cwd, 'data', 'world-data.json'), 'utf8'));
    assert.equal(data.generatedAt, NOW);
    assert.equal(data.source.fetchedAt, dataTime);
    const allDue = JSON.parse(fs.readFileSync(path.join(cwd, 'scripts', 'fixtures', 'all-due.json'), 'utf8'));
    assert.equal(Object.values(allDue.state)[0].nextReview, '2026-11-26T00:00:00.000Z');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test('未显式注时钟时 fixture 跟随数据 generatedAt，不使用墙上日期', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'inkkeep-fixture-clock-'));
  try {
    const dataTime = prepareRepo(cwd);
    run('build_data.mjs', cwd, dataTime);
    const env = { ...process.env };
    delete env.INKKEEP_BUILD_TIME;
    delete env.INKKEEP_FIXTURE_TIME;
    const result = spawnSync(process.execPath, ['scripts/make_fixtures.mjs'], { cwd, env, encoding: 'utf8' });
    assert.equal(result.status, 0, `make_fixtures 失败：${result.stdout}\n${result.stderr}`);
    const data = JSON.parse(fs.readFileSync(path.join(cwd, 'data', 'world-data.json'), 'utf8'));
    const allDue = JSON.parse(fs.readFileSync(path.join(cwd, 'scripts', 'fixtures', 'all-due.json'), 'utf8'));
    const expected = new Date(Date.parse(data.generatedAt) - 86400000).toISOString();
    assert.equal(Object.values(allDue.state)[0].nextReview, expected);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test('目录枚举顺序反转不影响 world-data 字节', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'inkkeep-order-'));
  try {
    const dataTime = prepareRepo(cwd);
    run('build_data.mjs', cwd, dataTime);
    const normal = digest(path.join(cwd, 'data', 'world-data.json'));

    const preload = path.join(cwd, 'reverse-readdir.mjs');
    fs.writeFileSync(preload, [
      "import fs from 'node:fs';",
      "import { syncBuiltinESMExports } from 'node:module';",
      'const original = fs.readdirSync;',
      'fs.readdirSync = function (...args) { return original.apply(this, args).reverse(); };',
      'syncBuiltinESMExports();',
      '',
    ].join('\n'), 'utf8');
    const result = spawnSync(process.execPath, [
      '--import', pathToFileURL(preload).href, 'build_data.mjs', `--now=${NOW}`,
    ], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, INKKEEP_BUILD_TIME: dataTime },
    });
    assert.equal(result.status, 0, `反转 readdir 后构建失败：${result.stdout}\n${result.stderr}`);
    assert.equal(digest(path.join(cwd, 'data', 'world-data.json')), normal);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test('时钟工具拒绝非法时间，显式时刻优先于 fallback', async () => {
  const { parseTimestamp, resolveTimestamp } = await import('../scripts/lib/clock.mjs');
  assert.equal(parseTimestamp(NOW).toISOString(), NOW);
  assert.throws(() => parseTimestamp('not-a-date'), /不是合法 ISO 时间|必须带 Z/);
  assert.throws(() => parseTimestamp('2026-11-27T00:00:00'), /必须带 Z 或时区偏移/);
  assert.equal(parseTimestamp('2026-11-27T08:00:00+08:00').toISOString(), NOW);
  assert.equal(resolveTimestamp(NOW, '2020-01-01T00:00:00.000Z').toISOString(), NOW);
  assert.equal(resolveTimestamp(undefined, '2020-01-01T00:00:00.000Z').toISOString(), '2020-01-01T00:00:00.000Z');
  assert.equal(resolveTimestamp(undefined, null, new Date('2026-11-27T23:59:59.000Z')).toISOString(), NOW);
});
