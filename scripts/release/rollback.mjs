// repo-scan:allow
/**
 * 回滚到已验证的历史 bundle。
 * 默认 dry-run；--execute 必须同时 ALLOW_RELEASE=1 且目标平台凭证齐全。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyBundle } from './bundle.mjs';
import { runPublish } from './publish.mjs';

function usage() {
  return [
    '用法：node scripts/release/rollback.mjs --bundle <目录> [--target cloudflare|github-pages|gitee-pages] [--execute]',
    '先校验 bundle 的 SHA-256 清单，再按普通发布门执行回滚；默认 dry-run。',
  ].join('\n');
}

function parseArgs(argv) {
  const options = { bundleDir: null, target: 'cloudflare', execute: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--bundle') options.bundleDir = argv[++i];
    else if (arg.startsWith('--bundle=')) options.bundleDir = arg.slice('--bundle='.length);
    else if (arg === '--target') options.target = argv[++i];
    else if (arg.startsWith('--target=')) options.target = arg.slice('--target='.length);
    else if (arg === '--execute') options.execute = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`未知参数: ${arg}`);
  }
  return options;
}

export function runRollbackCli(argv = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(argv); }
  catch (error) { console.error(`[release:rollback] ${error.message}`); console.error(usage()); return 2; }
  if (options.help) { console.log(usage()); return 0; }
  if (!options.bundleDir) { console.error('[release:rollback] --bundle is required'); return 2; }

  const bundleDir = path.resolve(options.bundleDir);
  const verification = verifyBundle(bundleDir);
  if (!verification.ok) {
    console.error(`[release:rollback] bundle verification failed (${verification.errors.length} error(s))`);
    for (const error of verification.errors) console.error(`[release:rollback] ${error.type}: ${error.file ? `${error.file}: ` : ''}${error.message}`);
    return 1;
  }

  const result = runPublish({ rootDir: bundleDir, target: options.target, execute: options.execute });
  if (result.code === 'release-check-failed') {
    console.error(`[release:rollback] release check failed (${result.report.errors.length} error(s))`);
    return 1;
  }
  console.log(`[release:rollback] bundle: ${bundleDir}`);
  console.log(`[release:rollback] target: ${result.plan.target}`);
  console.log(`[release:rollback] command: ${result.plan.displayCommand}`);
  if (result.dryRun) {
    console.log('[release:rollback] mode: DRY-RUN');
    console.log('[release:rollback] no command executed; no files changed; no network requests made');
    return 0;
  }
  if (!result.executed) { console.error(`[release:rollback] refused: ${result.message}`); return 1; }
  if (!result.ok) { console.error(`[release:rollback] ${result.message}`); return 1; }
  console.log('[release:rollback] rollback command completed');
  return 0;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) process.exitCode = runRollbackCli();
