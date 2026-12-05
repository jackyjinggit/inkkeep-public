// repo-scan:allow
/**
 * 发布产物检查：只读、零网络、可导入。
 *
 * 纯函数：
 *   - validateRelease({ rootDir, requiredFiles })
 *   - scanText(text)
 *   - assertInsideRoot(rootDir, candidate)
 *
 * 默认 CLI 只做 dry-run 检查，不修改文件，不访问网络。
 */
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { METHOD_IDS, validateWorldData } from './data-schema.mjs';

export const DEFAULT_REQUIRED_FILES = Object.freeze([
  'web/index.html',
  'data/world-data.json',
  'build_data.mjs',
  'build_web.mjs',
  'src/kernel.js',
  'src/three.bundle.js',
  'src/path.js',
  'src/assistant.js',
  'src/data-port.js',
  'src/path-config.js',
  'src/layer2-ui.js',
  'src/layer2.css',
  'src/assistant-ui.js',
  'src/assistant.css',
  'src/methods.js',
  'src/ui.js',
  'src/ui.css',
  'src/world.js',
  'src/camera.js',
  'src/main.js',
  'scripts/release/check.mjs',
  'scripts/release/data-schema.mjs',
  'scripts/release/publish.mjs',
  'scripts/release/bundle.mjs',
  'scripts/release/rollback.mjs',
  'docs/learning-actions.md',
  'docs/contracts/lab-method-map.md',
  'plugin/methods.json',
]);

const BUILD_MARKERS = ['/*__CSS__*/', '/*__LAYER2_CSS__*/', '/*__ASSISTANT_CSS__*/', '//__THREE__', '//__KERNEL__', '//__PATH__', '//__ASSISTANT__', '//__DATA_PORT__', '//__PATH_CONFIG__', '//__WORLD__', '//__CAMERA__', '//__UI__', '//__METHODS__', '//__LAYER2_UI__', '//__ASSISTANT_UI__', '//__MAIN__', '__DATA__'];

const CREDENTIAL_PATTERNS = [
  { name: 'credential-assignment', re: /(?:^|[\s,{;(])(?:"|')?([A-Za-z0-9_.-]*(?:token|secret|password|passwd|api[_-]?key|private[_-]?key|authorization|cookie)[A-Za-z0-9_.-]*)(?:"|')?\s*(?::|=)\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|process\.env\.[A-Za-z_][A-Za-z0-9_]*|[^\s,;}\r\n]+)/gim },
  { name: 'bearer-token', re: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi },
  { name: 'known-token-shape', re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})\b/g },
];

const ABSOLUTE_PATH_PATTERNS = [
  { name: 'windows-drive-path', re: /\b[A-Za-z]:[\\/][^\s"'`<>|)]*/g },
  { name: 'unc-path', re: /\\\\[A-Za-z0-9._-]+\\[^\s"'`<>|)]*/g },
  { name: 'file-url', re: /\bfile:\/\/\/[^\s"'`<>|)]*/gi },
  { name: 'quoted-user-dir-path', re: /(["'`])\/(?:Users|home|tmp|var|etc|opt|root|mnt|media|private|workspace|myzcode)(?:\/[^"'`\r\n]*)?\1/gi },
  { name: 'css-posix-root-path', re: /\burl\(\s*(["']?)\/(?!\/)[^)'"\s]+\1\s*\)/gi },
  { name: 'html-posix-root-path', re: /\b(?:src|href)\s*=\s*\/(?!\/)[^\s>]+/gi },
  { name: 'tilde-home-path', re: /(?:^|[\s"'`=(:])(~\/)[^\s"'`<>|)]*/gim },
];

const EXTERNAL_RESOURCE_PATTERNS = [
  { name: 'html-resource', re: /<(?:script|link|img|source|video|audio|iframe)\b[^>]*?\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi },
  { name: 'html-srcset', re: /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi },
  { name: 'css-resource', re: /\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi },
  { name: 'css-import', re: /@import\s+(?:"([^"]*)"|'([^']*)')/gi },
  { name: 'fetch', re: /\bfetch\s*\(\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/gi },
  { name: 'xhr-open', re: /\.open\s*\(\s*(?:"[^"]*"|'[^']*')\s*,\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/gi },
  { name: 'websocket-or-eventsource', re: /\b(?:WebSocket|EventSource)\s*\(\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/gi },
  { name: 'sendbeacon', re: /\b(?:navigator\s*\.\s*)?sendBeacon\s*\(\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/gi },
  { name: 'dynamic-import', re: /\bimport\s*\(\s*(?:"([^"]*)"|'([^']*)')/gi },
];

function isExternalUrl(value) {
  const url = String(value || '').trim();
  return /^(?:https?:)?\/\//i.test(url) || /^wss?:\/\//i.test(url);
}

function locationOf(text, index) {
  const before = text.slice(0, index);
  const lines = before.split(/\r?\n/);
  return { line: lines.length, column: lines.at(-1).length + 1 };
}

function pushFinding(findings, text, type, rule, message, match, index = match.index) {
  findings.push({ type, rule, message, match: match[0], index, ...locationOf(text, index) });
}

function dedupeFindings(findings) {
  const seen = new Set();
  return findings
    .sort((a, b) => a.index - b.index || a.type.localeCompare(b.type))
    .filter(finding => {
      const key = `${finding.type}:${finding.index}:${finding.match}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function scanText(text) {
  const source = String(text ?? '');
  const findings = [];
  for (const pattern of CREDENTIAL_PATTERNS) {
    pattern.re.lastIndex = 0;
    for (const match of source.matchAll(pattern.re)) {
      pushFinding(findings, source, 'credential', pattern.name, `疑似凭证 (${match[1] || ''})`, match);
    }
  }
  for (const pattern of ABSOLUTE_PATH_PATTERNS) {
    pattern.re.lastIndex = 0;
    for (const match of source.matchAll(pattern.re)) {
      pushFinding(findings, source, 'absolute-path', pattern.name, '本地绝对路径不得进入发布产物', match);
    }
  }
  for (const pattern of EXTERNAL_RESOURCE_PATTERNS) {
    pattern.re.lastIndex = 0;
    for (const match of source.matchAll(pattern.re)) {
      const url = match[1] ?? match[2] ?? match[3];
      const candidates = pattern.name === 'html-srcset'
        ? String(url || '').split(',').map(part => part.trim().split(/\s+/)[0])
        : [url];
      const external = candidates.find(isExternalUrl);
      if (!external) continue;
      pushFinding(findings, source, 'external-resource', pattern.name, `发布产物不得引用外部资源：${String(external).trim()}`, match);
    }
  }
  return dedupeFindings(findings);
}

export function assertInsideRoot(rootDir, candidate) {
  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, candidate);
  const relative = path.relative(root, resolved);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    const error = new Error(`路径逃逸：${candidate} -> ${resolved}`);
    error.code = 'PATH_ESCAPE';
    throw error;
  }
  return resolved;
}

function validateData(data, errors) {
  errors.push(...validateWorldData(data));
}

export function validateLabMethodMap(rootDir) {
  const root = path.resolve(rootDir || process.cwd());
  const errors = [];
  const fail = message => errors.push({ type: 'lab-method-map', message });
  let registry;
  let mapText;
  try {
    registry = JSON.parse(readFileSync(path.join(root, 'plugin', 'methods.json'), 'utf8'));
  } catch (error) {
    fail(`无法读取 plugin/methods.json: ${error.message}`);
    return errors;
  }
  try {
    mapText = readFileSync(path.join(root, 'docs', 'contracts', 'lab-method-map.md'), 'utf8');
  } catch (error) {
    fail(`无法读取 docs/contracts/lab-method-map.md: ${error.message}`);
    return errors;
  }

  const blocks = [...mapText.matchAll(/```json\s*([\s\S]*?)```/g)];
  if (blocks.length !== 1) return [...errors, { type: 'lab-method-map', message: `lab-method-map.md 必须恰有一个 json 代码块，当前 ${blocks.length} 个` }];
  let map;
  try { map = JSON.parse(blocks[0][1]); }
  catch (error) { return [...errors, { type: 'lab-method-map', message: `lab-method-map.md 的 json 块无法解析: ${error.message}` }]; }

  if (map.schemaVersion !== 1) fail(`lab-method-map schemaVersion 必须为 1，当前 ${map.schemaVersion}`);
  if (map.source !== 'plugin/methods.json') fail(`lab-method-map source 必须为 plugin/methods.json，当前 ${map.source}`);
  const registryMethods = Array.isArray(registry?.methods) ? registry.methods : [];
  const registryById = new Map(registryMethods.filter(item => item && typeof item.id === 'string').map(item => [item.id, item]));
  if (registryById.size !== registryMethods.length) fail('plugin/methods.json 存在重复或非法 method id');

  const mappings = Array.isArray(map.mappings) ? map.mappings : [];
  if (!Array.isArray(map.mappings)) fail('lab-method-map mappings 必须是数组');
  const seen = new Set();
  const mappedMethods = new Set();
  for (const [index, mapping] of mappings.entries()) {
    const label = `mappings[${index}]`;
    if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) { fail(`${label} 必须是对象`); continue; }
    const labId = mapping.labId;
    if (typeof labId !== 'string' || !labId) { fail(`${label}.labId 非法`); continue; }
    if (!registryById.has(labId)) fail(`${label}.labId 不在插件注册表: ${labId}`);
    if (seen.has(labId)) fail(`${label}.labId 重复: ${labId}`);
    seen.add(labId);
    if (mapping.layer !== registryById.get(labId)?.layer) fail(`${label}.layer 与插件注册表不一致: ${labId}`);
    if (!Array.isArray(mapping.methodIds)) { fail(`${label}.methodIds 必须是数组`); continue; }
    for (const methodId of mapping.methodIds) {
      if (!METHOD_IDS.includes(methodId)) fail(`${label}.methodId 不在网页五法: ${methodId}`);
      else mappedMethods.add(methodId);
    }
  }
  for (const labId of registryById.keys()) {
    if (!seen.has(labId)) fail(`插件注册表 lab id 未覆盖: ${labId}`);
  }

  const unmappedMethods = Array.isArray(map.unmappedMethods) ? map.unmappedMethods : [];
  if (!Array.isArray(map.unmappedMethods)) fail('lab-method-map unmappedMethods 必须是数组');
  for (const methodId of unmappedMethods) {
    if (!METHOD_IDS.includes(methodId)) fail(`unmappedMethods 含非法 methodId: ${methodId}`);
    if (mappedMethods.has(methodId)) fail(`methodId 同时出现在 mappings 与 unmappedMethods: ${methodId}`);
  }
  for (const methodId of METHOD_IDS) {
    if (!mappedMethods.has(methodId) && !unmappedMethods.includes(methodId)) fail(`网页五法未声明映射状态: ${methodId}`);
  }
  if (!unmappedMethods.includes('feynman')) fail('feynman 必须在 unmappedMethods 中明示无插件侧对应物');
  return errors;
}

export function validateRelease({ rootDir, requiredFiles } = {}) {
  const root = path.resolve(rootDir || process.cwd());
  const errors = [];
  const findings = [];
  const files = [];
  const required = requiredFiles === undefined ? [...DEFAULT_REQUIRED_FILES] : requiredFiles;
  if (!Array.isArray(required)) {
    errors.push({ type: 'required-files', message: 'requiredFiles 必须是数组' });
  }

  for (const relativeFile of Array.isArray(required) ? required : []) {
    if (typeof relativeFile !== 'string' || !relativeFile.trim()) {
      errors.push({ type: 'required-file', message: `无效路径: ${String(relativeFile)}` });
      continue;
    }
    let fullPath;
    try {
      fullPath = assertInsideRoot(root, relativeFile);
    } catch (error) {
      errors.push({ type: 'path-escape', file: relativeFile, message: error.message });
      continue;
    }
    let stat;
    try {
      stat = statSync(fullPath);
    } catch (error) {
      errors.push({ type: 'missing-file', file: relativeFile, message: `无法读取必需文件: ${error.message}` });
      files.push({ path: relativeFile, exists: false });
      continue;
    }
    if (!stat.isFile()) {
      errors.push({ type: 'not-a-file', file: relativeFile, message: '必需路径不是普通文件' });
      continue;
    }
    const text = readFileSync(fullPath, 'utf8');
    files.push({ path: relativeFile, exists: true, bytes: stat.size });
    const fileFindings = scanText(text).map(finding => ({ ...finding, file: relativeFile }));
    if (fileFindings.length) {
      findings.push(...fileFindings);
      errors.push({ type: 'scan-finding', file: relativeFile, message: `${relativeFile} 含 ${fileFindings.length} 处禁用内容` });
    }
    if (relativeFile === 'web/index.html') {
      if (stat.size < 500_000) errors.push({ type: 'artifact-size', file: relativeFile, message: '单文件产物小于 500 KB' });
      const markers = BUILD_MARKERS.filter(marker => text.includes(marker));
      if (markers.length) errors.push({ type: 'build-marker', file: relativeFile, message: `残留拼装标记: ${markers.join(', ')}` });
    }
    if (relativeFile === 'data/world-data.json') {
      try { validateData(JSON.parse(text), errors); }
      catch (error) { errors.push({ type: 'invalid-json', file: relativeFile, message: error.message }); }
    }
    if (relativeFile === 'src/assistant.js' || relativeFile === 'src/path.js' || relativeFile === 'src/data-port.js' || relativeFile === 'src/path-config.js') {
      for (const token of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'localStorage']) {
        if (text.includes(token)) errors.push({ type: 'network-or-storage', file: relativeFile, message: `纯逻辑模块不得包含 ${token}` });
      }
    }
  }

  const hasLabMap = files.some(file => file.path === 'docs/contracts/lab-method-map.md' && file.exists);
  const hasLabRegistry = files.some(file => file.path === 'plugin/methods.json' && file.exists);
  if (hasLabMap && hasLabRegistry) errors.push(...validateLabMethodMap(root));

  let version = null;
  try {
    const data = JSON.parse(readFileSync(path.join(root, 'data', 'world-data.json'), 'utf8'));
    version = data.schemaVersion ?? null;
  } catch (_) { /* validateRelease 已记录缺件/JSON 错误 */ }

  return { ok: errors.length === 0, rootDir: root, version, files, findings, errors };
}

function usage() {
  return [
    '用法：node scripts/release/check.mjs [--root <目录>] [--json]',
    '默认检查单文件产物、数据 schema、源码边界与敏感内容；只读 dry-run。',
  ].join('\n');
}

function parseArgs(argv) {
  const options = { rootDir: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') options.rootDir = argv[++i];
    else if (arg.startsWith('--root=')) options.rootDir = arg.slice('--root='.length);
    else if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`未知参数: ${arg}`);
  }
  return options;
}

export function runCheckCli(argv = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(argv); }
  catch (error) { console.error(`[release:check] ${error.message}`); console.error(usage()); return 2; }
  if (options.help) { console.log(usage()); return 0; }
  const report = validateRelease({ rootDir: options.rootDir });
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`[release:check] root: ${report.rootDir}`);
    console.log(`[release:check] schemaVersion: ${report.version ?? 'unknown'}`);
    for (const file of report.files) console.log(`[release:check] ${file.exists ? 'FOUND' : 'MISSING'} ${file.path}`);
    for (const finding of report.findings) console.error(`[release:check] ${finding.type}: ${finding.file}:${finding.line}:${finding.column} ${finding.message}`);
    for (const error of report.errors) console.error(`[release:check] ${error.type}: ${error.file ? `${error.file}: ` : ''}${error.message}`);
    console.log(report.ok ? `[release:check] passed: ${report.files.length} files, 0 errors` : `[release:check] failed: ${report.errors.length} error(s), ${report.findings.length} finding(s)`);
  }
  return report.ok ? 0 : 1;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) process.exitCode = runCheckCli();
