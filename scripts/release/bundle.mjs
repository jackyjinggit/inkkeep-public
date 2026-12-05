// repo-scan:allow
/**
 * 创建不可变发布 bundle，并生成逐文件 SHA-256 清单。
 * 只复制允许清单内的文件；不访问网络，不执行部署。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DEFAULT_REQUIRED_FILES, validateRelease, assertInsideRoot } from './check.mjs';

export const BUNDLE_EXTRA_FILES = Object.freeze([
  'docs/learning-actions.md',
  'scripts/release/check.mjs',
  'scripts/release/publish.mjs',
  'scripts/release/bundle.mjs',
  'scripts/release/rollback.mjs',
]);

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function collectFiles(rootDir) {
  const files = new Set([...DEFAULT_REQUIRED_FILES, ...BUNDLE_EXTRA_FILES]);
  for (const dir of ['src', 'scripts/release', 'tests', 'web/models']) {
    const full = path.join(rootDir, dir);
    if (!fs.existsSync(full)) continue;
    for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
      if (entry.isFile()) files.add(`${dir}/${entry.name}`);
    }
  }
  return [...files].sort();
}

export function createBundle({ rootDir, outDir, version, commit, overwrite = false } = {}) {
  const root = path.resolve(rootDir || process.cwd());
  const report = validateRelease({ rootDir: root });
  if (!report.ok) {
    const error = new Error(`release check failed (${report.errors.length} error(s))`);
    error.code = 'RELEASE_CHECK_FAILED';
    error.report = report;
    throw error;
  }
  if (!outDir) throw new Error('outDir is required');
  const destination = assertInsideRoot(root, outDir);
  if (fs.existsSync(destination)) {
    if (!overwrite) {
      const error = new Error(`bundle directory already exists: ${destination}`);
      error.code = 'BUNDLE_EXISTS';
      throw error;
    }
    fs.rmSync(destination, { recursive: true, force: true });
  }
  fs.mkdirSync(destination, { recursive: true });

  const artifacts = [];
  for (const relativeFile of collectFiles(root)) {
    const source = assertInsideRoot(root, relativeFile);
    if (!fs.existsSync(source) || !fs.statSync(source).isFile()) continue;
    const target = path.join(destination, relativeFile);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const buffer = fs.readFileSync(source);
    fs.writeFileSync(target, buffer);
    artifacts.push({ path: relativeFile.split(path.sep).join('/'), bytes: buffer.length, sha256: sha256(buffer) });
  }

  const manifest = {
    schemaVersion: 1,
    app: 'inkkeep',
    version: version || report.version || 'unknown',
    commit: commit || null,
    createdAt: new Date().toISOString(),
    artifacts,
  };
  fs.writeFileSync(path.join(destination, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { bundleDir: destination, manifest };
}

export function verifyBundle(bundleDir) {
  const root = path.resolve(bundleDir);
  const errors = [];
  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(root, 'release-manifest.json'), 'utf8'));
  } catch (error) {
    return { ok: false, errors: [{ type: 'manifest', message: error.message }], manifest: null };
  }
  if (!manifest || manifest.schemaVersion !== 1 || manifest.app !== 'inkkeep' || !Array.isArray(manifest.artifacts)) {
    return { ok: false, errors: [{ type: 'manifest', message: 'release-manifest.json 结构非法' }], manifest };
  }
  for (const artifact of manifest.artifacts) {
    let fullPath;
    try { fullPath = assertInsideRoot(root, artifact.path); }
    catch (error) { errors.push({ type: 'path-escape', file: artifact.path, message: error.message }); continue; }
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      errors.push({ type: 'missing-file', file: artifact.path, message: '清单文件缺失' });
      continue;
    }
    const buffer = fs.readFileSync(fullPath);
    if (buffer.length !== artifact.bytes) errors.push({ type: 'size-mismatch', file: artifact.path, message: '文件大小不一致' });
    if (sha256(buffer) !== artifact.sha256) errors.push({ type: 'hash-mismatch', file: artifact.path, message: 'SHA-256 不一致' });
  }
  const releaseReport = validateRelease({ rootDir: root });
  if (!releaseReport.ok) errors.push(...releaseReport.errors.map(error => ({ ...error, type: `release-${error.type}` })));
  return { ok: errors.length === 0, errors, manifest };
}

function usage() {
  return [
    '用法：node scripts/release/bundle.mjs [--root <目录>] --out <目录> [--version <版本>] [--commit <sha>] [--overwrite]',
    '创建不可变发布 bundle，并生成 SHA-256 清单；只读校验，不部署。',
  ].join('\n');
}

function parseArgs(argv) {
  const options = { rootDir: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), outDir: null, version: null, commit: null, overwrite: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') options.rootDir = argv[++i];
    else if (arg.startsWith('--root=')) options.rootDir = arg.slice('--root='.length);
    else if (arg === '--out') options.outDir = argv[++i];
    else if (arg.startsWith('--out=')) options.outDir = arg.slice('--out='.length);
    else if (arg === '--version') options.version = argv[++i];
    else if (arg.startsWith('--version=')) options.version = arg.slice('--version='.length);
    else if (arg === '--commit') options.commit = argv[++i];
    else if (arg.startsWith('--commit=')) options.commit = arg.slice('--commit='.length);
    else if (arg === '--overwrite') options.overwrite = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`未知参数: ${arg}`);
  }
  return options;
}

export function runBundleCli(argv = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(argv); }
  catch (error) { console.error(`[release:bundle] ${error.message}`); console.error(usage()); return 2; }
  if (options.help) { console.log(usage()); return 0; }
  if (!options.outDir) { console.error('[release:bundle] --out is required'); return 2; }
  try {
    const result = createBundle(options);
    console.log(`[release:bundle] created: ${result.bundleDir}`);
    console.log(`[release:bundle] artifacts: ${result.manifest.artifacts.length}`);
    console.log(`[release:bundle] version: ${result.manifest.version}`);
    return 0;
  } catch (error) {
    console.error(`[release:bundle] failed: ${error.message}`);
    return 1;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) process.exitCode = runBundleCli();
