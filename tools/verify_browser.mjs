// tools/verify_browser.mjs — 零依赖浏览器真机验收（C1 / D5）
// 本地 HTTP 打开 web/index.html → 跑 window.inkkeep.selftest() → 19/0/0/restored → 截图 + JSON 回执。
// 多文件形态下允许清单内同源子资源，但任何第三方请求或失败请求都会使验收失败。
// 兼容 Node 20：使用 Chrome 的 --remote-debugging-pipe，不依赖 ws / puppeteer / 全局 WebSocket。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const EXPECTED = Object.freeze({ total: 28, pass: 28, fail: 0, skip: 0 });   // 11-30 施工单 T-4 新增 T20：19 → 20；施工单D（12-01 界面收口）新增 T21（点不动六连）+ T22（渐进披露与合规）：20 → 22；施工单F·F-1 新增 T23（阅读层让位）：22 → 23；施工单F·F-4 新增 T24（弹层锚定真矩形，假绿补牙）：23 → 24；施工单F·F-5 新增 T25（起线并入站点 1）：24 → 25；施工单H（12-02）新增 T26（H-2 面板瘦身+助手承接条目 / H-1 步骤条回跳）：25 → 26；T28（PR #62 收口：折叠菜单不挡主控 + 前后翻站 + 练习反馈）：27 → 28；调试读数 T27 并入分母：26 → 27
const DEFAULT_ARTIFACT = path.resolve('web/index.html');
const DEFAULT_OUT_DIR = path.resolve('screenshots');
const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
});

function pathApi(platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

export function discoverChrome({ env = process.env, platform = process.platform, exists = fs.existsSync } = {}) {
  const p = pathApi(platform);
  const candidates = [];
  if (env.CHROME_BIN) candidates.push({ path: env.CHROME_BIN, source: 'CHROME_BIN' });

  if (platform === 'win32') {
    const programFiles = env.PROGRAMFILES || env.ProgramFiles || '';
    const programFilesX86 = env['PROGRAMFILES(X86)'] || env.ProgramFiles || '';
    const localAppData = env.LOCALAPPDATA || env.LocalAppData || '';
    if (programFiles) candidates.push({ path: p.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'), source: 'common-path' });
    if (programFilesX86) candidates.push({ path: p.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'), source: 'common-path' });
    if (localAppData) candidates.push({ path: p.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'), source: 'common-path' });
  } else {
    for (const candidate of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium']) {
      candidates.push({ path: candidate, source: 'common-path' });
    }
  }

  const delimiter = platform === 'win32' ? ';' : ':';
  const executables = platform === 'win32' ? ['chrome.exe', 'chromium.exe'] : ['google-chrome', 'chromium', 'chromium-browser'];
  for (const dir of String(env.PATH || '').split(delimiter).filter(Boolean)) {
    for (const executable of executables) candidates.push({ path: p.join(dir, executable), source: 'PATH' });
  }

  return candidates.find(candidate => candidate.path && exists(candidate.path)) || null;
}

export function listExpectedAssets(root, artifactPath) {
  const artifact = path.resolve(artifactPath);
  const files = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(full);
    }
  };
  walk(root);
  return files
    .filter(file => path.resolve(file) !== artifact && path.basename(file) !== 'template.html')
    // 注：若将来真要往站点加 favicon / apple-touch / manifest，**不要**在这里排除 assets/——
    // 那样等于让「web/ 每个文件都必须被页面取过」这条闸无声失效。正确做法是给图标类文件单列一档
    // （存在性 + 字节一致由 verify_assets 管，是否被 fetch 由这里按类别判），并在 PR 里说明理由。12-05 有过一次教训。
    .map(file => path.relative(root, file).replace(/\\/g, '/'))
    .sort();
}

export function judgeVerification({
  selftest,
  consoleErrors = [],
  pageErrors = [],
  thirdPartyRequests = [],
  failedRequests = [],
  expectedAssets = [],
} = {}) {
  const failures = [];
  if (!selftest || typeof selftest !== 'object' || Array.isArray(selftest)) {
    failures.push('selftest 未返回有效对象');
  } else {
    for (const key of Object.keys(EXPECTED)) {
      if (selftest[key] !== EXPECTED[key]) failures.push(`selftest.${key}=${selftest[key]}，期望 ${EXPECTED[key]}`);
    }
    if (selftest.restored !== true) failures.push(`selftest.restored=${selftest.restored}，期望 true`);
  }
  if (consoleErrors.length) failures.push(`控制台错误 ${consoleErrors.length} 条`);
  if (pageErrors.length) failures.push(`页面异常 ${pageErrors.length} 条`);
  if (thirdPartyRequests.length) failures.push(`第三方请求 ${thirdPartyRequests.length} 条（运行时禁止第三方依赖）`);
  if (failedRequests.length) failures.push(`失败请求 ${failedRequests.length} 条（HTTP 非 2xx 或网络失败）`);
  for (const asset of expectedAssets) {
    if (!asset.requested) failures.push(`预期同源资源未请求：${asset.path}`);
    else if (!asset.ok) failures.push(`预期同源资源未成功加载：${asset.path}（status=${asset.status ?? 'none'}${asset.error ? ` / ${asset.error}` : ''}）`);
  }
  return { ok: failures.length === 0, failures };
}

class CdpConnection {
  constructor(input, output, child) {
    this.input = input;
    this.child = child;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.buffer = '';
    this.closed = false;
    output.setEncoding('utf8');
    output.on('data', chunk => this._onData(chunk));
    child.once('exit', () => this._rejectAll(new Error('Chrome 提前退出')));
  }

  _onData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf('\0')) >= 0) {
      const raw = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 1);
      if (!raw.trim()) continue;
      let message;
      try { message = JSON.parse(raw); } catch { continue; }
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) continue;
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(`${message.method}: ${message.error.message || JSON.stringify(message.error)}`));
        else pending.resolve(message.result || {});
      } else if (message.method) {
        for (const listener of this.listeners.get(message.method) || []) {
          try { listener(message.params || {}, message.sessionId); } catch { /* 监听器失败不改变协议主链 */ }
        }
      }
    }
  }

  send(method, params = {}, sessionId, timeoutMs = 30000) {
    if (this.closed) return Promise.reject(new Error('CDP 连接已关闭'));
    const id = this.nextId++;
    const message = { id, method, params };
    if (sessionId) message.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} 超时（${timeoutMs}ms）`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.input.write(`${JSON.stringify(message)}\0`, error => {
        if (!error) return;
        const pending = this.pending.get(id);
        if (!pending) return;
        this.pending.delete(id);
        clearTimeout(pending.timer);
        reject(error);
      });
    });
  }

  on(method, listener) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(listener);
    return () => {
      const list = this.listeners.get(method) || [];
      const index = list.indexOf(listener);
      if (index >= 0) list.splice(index, 1);
    };
  }

  waitFor(method, sessionId, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      const off = this.on(method, (params, incomingSession) => {
        if (incomingSession !== sessionId) return;
        clearTimeout(timer);
        off();
        resolve(params);
      });
      const timer = setTimeout(() => {
        off();
        reject(new Error(`等待 CDP 事件 ${method} 超时（${timeoutMs}ms）`));
      }, timeoutMs);
    });
  }

  _rejectAll(error) {
    if (this.closed) return;
    this.closed = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  close() {
    this._rejectAll(new Error('CDP 连接已关闭'));
  }
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function chromeVersion(chromePath) {
  const result = spawnSync(chromePath, ['--version'], { encoding: 'utf8', timeout: 10000 });
  return result.status === 0 ? String(result.stdout || '').trim() : '';
}

function timestampForFile(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-');
}

export function viewportFromEnv(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return { width: 1440, height: 900, deviceScaleFactor: 1 };   // 未设置 = 桌面默认，维持旧行为
  const match = raw.match(/^(\d+)x(\d+)$/);
  // 12-01 修复：设置了但解析不出（如 `375,667`）必须炸，不再静默回退 1440×900 假绿。
  if (!match) {
    throw new Error(`INKKEEP_VIEWPORT 格式非法："${raw}"（期望 WxH，如 375x667）；拒绝静默回退默认视口`);
  }
  return {
    width: Math.max(320, Math.min(3840, Number(match[1]))),
    height: Math.max(320, Math.min(2160, Number(match[2]))),
    deviceScaleFactor: 1,
  };
}

// 12-01 施工单E·C-5 收口：INKKEEP_REDUCED_MOTION=reduce 时用 Emulation.setEmulatedMedia 真实翻转
// prefers-reduced-motion（页内 matchMedia 会真的报 reduce，selftest T22「reduce真实媒体」行据此走系统真路径，
// 而非 __inkkeepReduce 注入后门）。与指针档位自证同款纪律：请求了 reduce 而页面没观测到 = 本跑没测到真路径，必判失败。
function reducedMotionFromEnv(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (raw !== 'reduce') throw new Error(`INKKEEP_REDUCED_MOTION 非法值："${raw}"（仅支持 reduce；拒绝静默忽略）`);
  return raw;
}

// 触摸画像判定（与 _tmp/inkkeep_sweep_driver/ 的 mobile_sweep/resweep 系列同源）：
// 任一边 < 760 即视为触摸设备——**手机横屏（如 900×420、844×390）宽度超过 760 但仍是触屏**，
// 只看宽度会让横屏跑成桌面 fine 口径、44px 命中区规则形同不存在（12-01 实测横屏漏判）。
// 注意：Chrome 158 拒收 maxTouchPoints: 0（sweep 窗踩过），桌面档干脆不调用本命令，而不是传 0 关闭。
const TOUCH_MAX_POINTS = 5;
function isTouchViewport(viewport) {
  return Math.min(viewport.width, viewport.height) < 760;
}

async function evaluate(cdp, sessionId, expression) {
  const response = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (response.exceptionDetails) {
    const description = response.exceptionDetails.exception?.description || response.exceptionDetails.text || 'Runtime.evaluate 失败';
    throw new Error(description);
  }
  return response.result?.value;
}

async function waitForSelftest(cdp, sessionId, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate(cdp, sessionId, 'Boolean(window.inkkeep && typeof window.inkkeep.selftest === "function")')) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`等待 window.inkkeep.selftest 超时（${timeoutMs}ms）`);
}

function writeReceipt(outDir, receipt) {
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `selftest-${receipt.id}.json`);
  fs.writeFileSync(file, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  return file;
}

function redactLocalUrls(receipt) {
  const rewrite = value => {
    if (typeof value !== 'string') return value;
    try {
      const blob = value.startsWith('blob:');
      const url = new URL(blob ? value.slice(5) : value);
      if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return value; // repo-scan:allow
      const local = `http://local.invalid${url.port ? `:${url.port}` : ''}${url.pathname}${url.search}${url.hash}`;
      return blob ? `blob:${local}` : local;
    } catch {
      return value;
    }
  };
  receipt.url = rewrite(receipt.url);
  for (const key of ['subresourceRequests', 'thirdPartyRequests', 'failedRequests']) {
    for (const entry of receipt[key] || []) entry.url = rewrite(entry.url);
  }
  return receipt;
}

function startStaticServer(root) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const method = req.method || 'GET';
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' });
        res.end();
        return;
      }

      let pathname;
      try {
        pathname = decodeURIComponent(new URL(req.url || '/', 'http://127.0.0.1').pathname); // repo-scan:allow
      } catch {
        res.writeHead(400);
        res.end('Bad Request');
        return;
      }

      const relative = pathname.replace(/^\/+/, '');
      let filePath = path.resolve(root, relative);
      if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      try {
        if (fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) throw new Error('not a file');
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
          'Content-Length': stat.size,
          'Cache-Control': 'no-store',
        });
        if (method === 'HEAD') res.end();
        else fs.createReadStream(filePath).pipe(res);
      } catch {
        res.writeHead(404);
        res.end('Not Found');
      }
    });

    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { // repo-scan:allow
      const address = server.address();
      const origin = `http://127.0.0.1:${address.port}`; // repo-scan:allow
      resolve({
        origin,
        close: () => new Promise(resolveClose => server.close(() => resolveClose())),
      });
    });
  });
}

function assetUrl(origin, relativePath) {
  return `${origin}/${relativePath.split('/').map(encodeURIComponent).join('/')}`;
}

async function waitForExpectedAssets(requests, expectedPaths, origin, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const pending = expectedPaths.filter(relativePath => {
      const entry = requests.find(item => item.url === assetUrl(origin, relativePath));
      return !entry || (!entry.finished && !entry.failed);
    });
    if (pending.length === 0) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

export async function runVerification({
  artifactPath = process.env.INKKEEP_ARTIFACT || DEFAULT_ARTIFACT,
  outDir = process.env.INKKEEP_SCREENSHOT_DIR || DEFAULT_OUT_DIR,
  env = process.env,
  platform = process.platform,
  viewport,
} = {}) {
  const startedAt = new Date();
  const id = timestampForFile(startedAt);
  const artifact = path.resolve(artifactPath);
  // 12-01：INKKEEP_VIEWPORT 非法值在此显式失败（写回执 + failures），不再静默回退 1440×900。
  let resolvedViewport;
  let viewportError = null;
  try {
    resolvedViewport = viewport ?? viewportFromEnv(env.INKKEEP_VIEWPORT);
  } catch (error) {
    viewportError = error;
    resolvedViewport = null;
  }
  const touchEmulation = resolvedViewport ? isTouchViewport(resolvedViewport) : false;
  // 施工单E·C-5：reduce 模拟请求（非法值在此显式失败，同 INKKEEP_VIEWPORT 纪律，不静默降级）
  let reduceError = null;
  let reduceRequested = null;
  try { reduceRequested = reducedMotionFromEnv(env.INKKEEP_REDUCED_MOTION); }
  catch (error) { reduceError = error; reduceRequested = null; }
  const receipt = {
    id,
    startedAt: startedAt.toISOString(),
    finishedAt: null,
    ok: false,
    artifact: { path: artifact, bytes: null, sha256: null },
    chrome: null,
    url: null,
    viewport: resolvedViewport,
    touchEmulation: { requested: touchEmulation, maxTouchPoints: touchEmulation ? TOUCH_MAX_POINTS : null },
    pointer: null,
    reducedMotion: { requested: reduceRequested, observed: null },
    selftest: null,
    screenshot: null,
    consoleErrors: [],
    pageErrors: [],
    subresourceRequests: [],
    thirdPartyRequests: [],
    failedRequests: [],
    expectedAssets: [],
    failures: [],
  };

  if (viewportError || reduceError) {
    if (viewportError) receipt.failures.push(String(viewportError.message || viewportError));
    if (reduceError) receipt.failures.push(String(reduceError.message || reduceError));
    receipt.finishedAt = new Date().toISOString();
    receipt.receipt = writeReceipt(outDir, receipt);
    return receipt;
  }
  viewport = resolvedViewport;   // 以下主链统一用已校验视口

  if (!fs.existsSync(artifact)) {
    receipt.failures.push(`缺产物 ${artifact}`);
    receipt.finishedAt = new Date().toISOString();
    receipt.receipt = writeReceipt(outDir, receipt);
    return receipt;
  }

  const artifactBytes = fs.readFileSync(artifact);
  receipt.artifact.bytes = artifactBytes.length;
  receipt.artifact.sha256 = sha256(artifactBytes);

  const discovered = discoverChrome({ env, platform });
  if (!discovered) {
    receipt.failures.push('找不到 Chrome；设置 CHROME_BIN 或安装 Chrome/Chromium');
    receipt.finishedAt = new Date().toISOString();
    receipt.receipt = writeReceipt(outDir, receipt);
    return receipt;
  }
  receipt.chrome = { ...discovered, version: chromeVersion(discovered.path) };

  const root = path.dirname(artifact);
  const expectedPaths = listExpectedAssets(root, artifact);
  let staticServer;
  try {
    staticServer = await startStaticServer(root);
  } catch (error) {
    receipt.failures.push(`本地 HTTP 服务启动失败：${error.message}`);
    receipt.finishedAt = new Date().toISOString();
    receipt.receipt = writeReceipt(outDir, receipt);
    return receipt;
  }
  receipt.url = assetUrl(staticServer.origin, path.basename(artifact));

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'inkkeep-browser-'));
  const args = [
    '--headless=new',
    '--remote-debugging-pipe',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-sync',
    '--disable-translate',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--mute-audio',
    '--no-proxy-server',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    `--window-size=${viewport.width},${viewport.height}`,
    'about:blank',
  ];
  if (platform !== 'win32') args.push('--no-sandbox');

  const child = spawn(discovered.path, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const stderr = [];
  child.stderr.on('data', chunk => stderr.push(chunk.toString('utf8')));
  let cdp;
  let targetId;
  try {
    cdp = new CdpConnection(child.stdio[3], child.stdio[4], child);
    ({ targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' }));
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

    const requestById = new Map();
    let mainDocumentSeen = false;

    cdp.on('Runtime.consoleAPICalled', params => {
      if (params.type === 'error') {
        const text = (params.args || []).map(arg => arg.value ?? arg.description ?? '').join(' ');
        receipt.consoleErrors.push({ text, stack: params.stackTrace });
      }
    });
    cdp.on('Runtime.exceptionThrown', params => {
      receipt.pageErrors.push({ text: params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'uncaught exception' });
    });
    cdp.on('Log.entryAdded', params => {
      if (params.entry?.level === 'error') receipt.consoleErrors.push({ text: params.entry.text, url: params.entry.url });
    });
    cdp.on('Network.requestWillBeSent', params => {
      if (params.type === 'Document' && !mainDocumentSeen) {
        mainDocumentSeen = true;
        return;
      }
      const url = params.request?.url || '';
      if (/\/favicon\.ico(?:[?#]|$)/.test(url)) return;
      const entry = {
        requestId: params.requestId,
        url,
        type: params.type,
        method: params.request?.method,
        status: null,
        finished: false,
        failed: false,
        error: null,
      };
      requestById.set(params.requestId, entry);
      receipt.subresourceRequests.push(entry);
      try {
        const parsed = new URL(url);
        if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin !== staticServer.origin) {
          receipt.thirdPartyRequests.push(entry);
        }
      } catch { /* 非网络 URL 不作为第三方请求 */ }
    });
    cdp.on('Network.responseReceived', params => {
      const entry = requestById.get(params.requestId);
      if (!entry) return;
      entry.status = params.response?.status ?? null;
      entry.mimeType = params.response?.mimeType || null;
      entry.ok = entry.status >= 200 && entry.status < 300;
      if (!entry.ok && !receipt.failedRequests.includes(entry)) receipt.failedRequests.push(entry);
    });
    cdp.on('Network.loadingFinished', params => {
      const entry = requestById.get(params.requestId);
      if (entry) entry.finished = true;
    });
    cdp.on('Network.loadingFailed', params => {
      const entry = requestById.get(params.requestId);
      if (!entry) return;
      entry.failed = true;
      entry.error = params.errorText || 'network error';
      if (!receipt.failedRequests.includes(entry)) receipt.failedRequests.push(entry);
    });

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Log.enable', {}, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width, height: viewport.height, deviceScaleFactor: viewport.deviceScaleFactor, mobile: touchEmulation,
    }, sessionId);
    // 12-01 修复：mobile-shaped 视口必须启用触摸模拟，否则页面 matchMedia('(pointer: coarse)') 恒为 false，
    // selftest 命中区断言一直跑桌面 24px 口径，44px（WCAG 2.5.5）从未被本工具真正测过。
    // 桌面档不调用（Chrome 158 拒收 maxTouchPoints: 0，见 sweep 窗踩坑记录）。
    if (touchEmulation) {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: TOUCH_MAX_POINTS }, sessionId);
    }
    // 施工单E·C-5：真实翻转 prefers-reduced-motion（窗口尺寸改不动它，必须走 setEmulatedMedia）
    if (reduceRequested === 'reduce') {
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, sessionId);
    }
    await cdp.send('Page.bringToFront', {}, sessionId);

    const loaded = cdp.waitFor('Page.loadEventFired', sessionId, 30000);
    await cdp.send('Page.navigate', { url: receipt.url }, sessionId);
    await loaded;
    // 指针档位自证：读页面真实 matchMedia，防止「以为在测移动、实际跑桌面规则」再次发生。
    receipt.pointer = await evaluate(cdp, sessionId, `(typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) ? "coarse" : "fine"`);
    // 施工单E·C-5：reduce 档位同样自证（页面真 matchMedia 观测），与 pointer 自证同一条纪律：请求≠观测即假绿，本跑必红。
    receipt.reducedMotion.observed = await evaluate(cdp, sessionId, `Boolean(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)`);
    await waitForSelftest(cdp, sessionId);
    receipt.selftest = await evaluate(cdp, sessionId, 'window.inkkeep.selftest()');
    // selftest 会逐站触发按需模型加载；先跑完再等资源，避免把“尚未请求”误判成失败。
    await waitForExpectedAssets(receipt.subresourceRequests, expectedPaths, staticServer.origin);
    receipt.expectedAssets = expectedPaths.map(relativePath => {
      const entry = receipt.subresourceRequests.find(item => item.url === assetUrl(staticServer.origin, relativePath));
      return {
        path: relativePath,
        requested: Boolean(entry),
        status: entry?.status ?? null,
        ok: Boolean(entry?.ok && entry.finished && !entry.failed),
        error: entry?.error || null,
      };
    });

    const verdict = judgeVerification(receipt);
    receipt.failures.push(...verdict.failures);
    // 指针闸门：移动画像视口若页面仍报 fine，说明触摸模拟没生效——本跑等于用桌面 24px 规则冒充移动验收，必判失败。
    let gateOk = verdict.ok;
    if (touchEmulation && receipt.pointer !== 'coarse') {
      gateOk = false;
      receipt.failures.push(`触摸模拟未生效：视口 ${viewport.width}x${viewport.height} 为移动画像，但页面 matchMedia('(pointer: coarse)') 报 pointer=${receipt.pointer}（期望 coarse）。本跑实际执行的是桌面 24px 命中区规则，44px（WCAG 2.5.5）未被验证，不得判绿。`);
    }
    // 施工单E·C-5 reduce 闸门：请求了 INKKEEP_REDUCED_MOTION=reduce 而页面没观测到，等于这跑根本没测 reduce 真路径——必红，不许静默降级。
    if (reduceRequested === 'reduce' && receipt.reducedMotion.observed !== true) {
      gateOk = false;
      receipt.failures.push(`reduced-motion 模拟未生效：请求 reduce，但页面 matchMedia('(prefers-reduced-motion: reduce)') 报 observed=${receipt.reducedMotion.observed}（期望 true）。本跑 selftest 走的是注入后门而非系统媒体特性，不得判绿。`);
    }

    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, sessionId);
    if (!shot.data) throw new Error('Page.captureScreenshot 未返回图片');
    fs.mkdirSync(outDir, { recursive: true });
    const screenshot = path.join(outDir, `selftest-${id}.png`);
    fs.writeFileSync(screenshot, Buffer.from(shot.data, 'base64'));
    receipt.screenshot = screenshot;
    receipt.ok = gateOk;
  } catch (error) {
    receipt.failures.push(error.stack || error.message || String(error));
    if (stderr.length) receipt.chromeStderr = stderr.join('').slice(-4000);
  } finally {
    if (cdp) {
      if (targetId) {
        try { await cdp.send('Target.closeTarget', { targetId }, undefined, 3000); } catch { /* 浏览器关闭由 kill 兜底 */ }
      }
      cdp.close();
    }
    child.kill();
    await Promise.race([
      new Promise(resolve => child.once('exit', resolve)),
      new Promise(resolve => setTimeout(resolve, 3000)),
    ]);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* Windows 文件锁：临时目录由系统清理 */ }
    if (staticServer) await staticServer.close();
  }

  receipt.finishedAt = new Date().toISOString();
  redactLocalUrls(receipt);
  receipt.receipt = writeReceipt(outDir, receipt);
  return receipt;
}

async function main() {
  const receipt = await runVerification();
  const summary = receipt.selftest
    ? `total=${receipt.selftest.total} pass=${receipt.selftest.pass} fail=${receipt.selftest.fail} skip=${receipt.selftest.skip} restored=${receipt.selftest.restored}`
    : 'selftest 未执行';
  const vp = receipt.viewport ? `${receipt.viewport.width}x${receipt.viewport.height}` : 'invalid';
  const touch = receipt.touchEmulation ? (receipt.touchEmulation.requested ? `on(${receipt.touchEmulation.maxTouchPoints}pt)` : 'off') : 'n/a';
  const rm = receipt.reducedMotion ? `${receipt.reducedMotion.requested || 'off'}→obs=${receipt.reducedMotion.observed ?? 'n/a'}` : 'n/a';
  console.log(`[verify:browser] ${receipt.ok ? 'PASS' : 'FAIL'} · viewport=${vp} pointer=${receipt.pointer ?? 'n/a'} touch=${touch} reducedMotion=${rm} · ${summary}`);
  console.log(`[verify:browser] consoleErrors=${receipt.consoleErrors.length} pageErrors=${receipt.pageErrors.length} thirdPartyRequests=${receipt.thirdPartyRequests.length} failedRequests=${receipt.failedRequests.length} expectedAssets=${receipt.expectedAssets.filter(a => a.ok).length}/${receipt.expectedAssets.length}`);
  if (receipt.screenshot) console.log(`[verify:browser] screenshot=${receipt.screenshot}`);
  console.log(`[verify:browser] receipt=${receipt.receipt}`);
  if (!receipt.ok) {
    for (const failure of receipt.failures) console.error(`[verify:browser] ${failure}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error('[verify:browser] 未捕获失败', error);
    process.exitCode = 1;
  });
}
