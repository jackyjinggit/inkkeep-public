// repo-scan:allow
/**
 * 静态发布薄 CLI。
 *
 * 默认只打印 dry-run 计划；只有 --execute 且 ALLOW_RELEASE=1 才进入执行门。
 * token 只从环境变量读取，绝不写入命令行或源码。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRelease } from './check.mjs';

const TARGETS = new Set(['cloudbase', 'cloudflare', 'github-pages', 'gitee-pages']);

function cloudbaseEnvId(root, env) {
  if (String(env.CLOUDBASE_ENV_ID || '').trim()) return env.CLOUDBASE_ENV_ID;
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'cloudbaserc.json'), 'utf8'));
    if (config && String(config.envId || '').trim()) return config.envId;
  } catch { /* dry-run 仍可给出占位计划 */ }
  return '<CLOUDBASE_ENV_ID>';
}

function shellQuote(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(text)) return text;
  return `'${text.replaceAll("'", `'"'"'`)}'`;
}

function targetPlan(target, env, root) {
  if (!TARGETS.has(target)) throw new Error(`unsupported target: ${target}`);
  if (target === 'cloudbase') {
    const envId = cloudbaseEnvId(root, env);
    return {
      target,
      command: ['tcb', 'hosting', 'deploy', 'web', '/', '-e', envId, '--verify'],
      requiredEnv: [],
      credentialGroups: [],
    };
  }
  if (target === 'cloudflare') {
    const project = env.CLOUDFLARE_PROJECT_NAME || 'inkkeep';
    return {
      target,
      command: ['npx', 'wrangler', 'pages', 'deploy', 'web', '--project-name', project],
      requiredEnv: ['CLOUDFLARE_API_TOKEN'],
      credentialGroups: [['CLOUDFLARE_API_TOKEN']],
    };
  }
  if (target === 'github-pages') {
    return {
      target,
      command: ['npx', 'gh-pages', '-d', 'web', '--branch', 'gh-pages'],
      requiredEnv: ['GH_TOKEN|GITHUB_TOKEN'],
      credentialGroups: [['GH_TOKEN', 'GITHUB_TOKEN']],
    };
  }
  const repository = env.GITEE_REPOSITORY || '<GITEE_REPOSITORY>';
  return {
    target,
    command: ['npx', 'gh-pages', '-d', 'web', '--branch', 'gh-pages', '--repo', repository],
    requiredEnv: ['GITEE_TOKEN', 'GITEE_REPOSITORY'],
    credentialGroups: [['GITEE_TOKEN'], ['GITEE_REPOSITORY']],
  };
}

export function buildPublishPlan({ rootDir, target = 'cloudbase', env = process.env } = {}) {
  const root = path.resolve(rootDir || process.cwd());
  const plan = targetPlan(target, env, root);
  return { ...plan, rootDir: root, cwd: root, displayCommand: plan.command.map(shellQuote).join(' ') };
}

function missingCredentials(plan, env) {
  const missing = [];
  for (const group of plan.credentialGroups) {
    if (!group.some(key => String(env[key] || '').trim())) missing.push(group.join(' 或 '));
  }
  return missing;
}

export function runPublish({ rootDir, target = 'cloudbase', execute = false, env = process.env, spawn = spawnSync } = {}) {
  const plan = buildPublishPlan({ rootDir, target, env });
  const report = validateRelease({ rootDir: plan.rootDir });
  if (!report.ok) {
    return { ok: false, executed: false, dryRun: !execute, code: 'release-check-failed', message: `release check failed (${report.errors.length} error(s))`, plan, report };
  }
  if (!execute) return { ok: true, executed: false, dryRun: true, plan, report };
  if (env.ALLOW_RELEASE !== '1') {
    return { ok: false, executed: false, dryRun: false, code: 'release-not-allowed', message: '--execute requires ALLOW_RELEASE=1', plan, report };
  }
  const missing = missingCredentials(plan, env);
  if (missing.length) {
    return { ok: false, executed: false, dryRun: false, code: 'missing-credentials', message: `missing deployment credential environment variables: ${missing.join(', ')}`, plan, report };
  }
  const result = spawn(plan.command[0], plan.command.slice(1), { cwd: plan.cwd, env: { ...env }, stdio: 'inherit', shell: false });
  const ok = !result.error && result.status === 0;
  return {
    ok,
    executed: true,
    dryRun: false,
    code: ok ? 'executed' : 'command-failed',
    message: ok ? 'publish command completed' : result.error ? result.error.message : `publish command exited with ${result.status}`,
    status: result.status,
    plan,
    report,
  };
}

function usage() {
  return [
    '用法：node scripts/release/publish.mjs [--root <目录>] [--target cloudbase|cloudflare|github-pages|gitee-pages] [--dry-run] [--execute]',
    '默认 target=cloudbase；不带 --execute 时只打印 dry-run 计划，不改文件、不联网。',
    '真实执行必须同时提供 --execute 与 ALLOW_RELEASE=1，并配置目标平台凭证环境变量。',
  ].join('\n');
}

function parseArgs(argv) {
  const options = { rootDir: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), target: 'cloudbase', execute: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') options.rootDir = argv[++i];
    else if (arg.startsWith('--root=')) options.rootDir = arg.slice('--root='.length);
    else if (arg === '--target') options.target = argv[++i];
    else if (arg.startsWith('--target=')) options.target = arg.slice('--target='.length);
    else if (arg === '--execute') options.execute = true;
    else if (arg === '--dry-run') options.execute = false;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`未知参数: ${arg}`);
  }
  return options;
}

export function runPublishCli(argv = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(argv); }
  catch (error) { console.error(`[release:publish] ${error.message}`); console.error(usage()); return 2; }
  if (options.help) { console.log(usage()); return 0; }
  if (!TARGETS.has(options.target)) { console.error(`[release:publish] unsupported target: ${options.target}`); return 2; }

  const result = runPublish({ rootDir: options.rootDir, target: options.target, execute: options.execute });
  if (result.code === 'release-check-failed') {
    console.error(`[release:publish] release check failed (${result.report.errors.length} error(s))`);
    for (const error of result.report.errors) console.error(`[release:publish] ${error.type}: ${error.file ? `${error.file}: ` : ''}${error.message}`);
    return 1;
  }
  console.log(`[release:publish] target: ${result.plan.target}`);
  console.log(`[release:publish] command: ${result.plan.displayCommand}`);
  if (result.dryRun) {
    console.log('[release:publish] mode: DRY-RUN');
    console.log('[release:publish] no command executed; no files changed; no network requests made');
    return 0;
  }
  if (!result.executed) { console.error(`[release:publish] refused: ${result.message}`); return 1; }
  if (!result.ok) { console.error(`[release:publish] ${result.message}`); return 1; }
  console.log('[release:publish] publish command completed');
  return 0;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) process.exitCode = runPublishCli();
