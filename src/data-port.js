/**
 * 笔墨流心 Inkkeep · 本地学习数据导入导出
 *
 * 纯逻辑模块：只操作调用方注入的 storage，不直接访问浏览器存储、DOM 或网络。
 * 导出格式带 schemaVersion；导入默认 merge，可显式 replace。写回前必须完整校验。
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.InkkeepDataPort = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const HISTORY_LIMIT = 100;
  const METHOD_IDS = Object.freeze(['recall', 'contrast', 'feynman', 'chunk', 'ablate']);
  const SIGNAL_FIELDS = Object.freeze(['id', 'ts', 'date', 'methodId', 'action', 'questionId', 'conceptIds', 'result', 'metrics', 'source']);
  const STORAGE_KEYS = Object.freeze({
    state: 'inkkeep.state.v1',
    signals: 'inkkeep.signals.v1',
    assistantHistory: 'inkkeep.assistant.history.v1',
    pathConfig: 'inkkeep.path-config.v1',
    backup: 'inkkeep.backup.v1',
  });
  const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

  function fail(code, message, details) {
    const error = new Error(`${code}: ${message}`);
    error.code = code;
    if (details !== undefined) error.details = details;
    return error;
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function validDate(value) {
    if (typeof value !== 'string' || !value) return false;
    return Number.isFinite(Date.parse(value));
  }

  function assertSafeRecord(value, label) {
    if (!isRecord(value)) throw fail('ERR_INVALID_DATA', `${label} 必须是对象`);
    for (const key of Object.keys(value)) {
      if (UNSAFE_KEYS.has(key)) throw fail('ERR_UNSAFE_KEY', `${label} 含禁止键: ${key}`);
    }
  }

  function normalizeState(raw) {
    assertSafeRecord(raw, 'state');
    const state = {};
    for (const [unitId, rawEntry] of Object.entries(raw)) {
      if (!unitId || UNSAFE_KEYS.has(unitId)) throw fail('ERR_INVALID_STATE', `非法 unitId: ${unitId}`);
      assertSafeRecord(rawEntry, `state.${unitId}`);
      const entry = clone(rawEntry);
      for (const field of ['mastery', 'difficulty', 'attention']) {
        if (entry[field] !== undefined && (typeof entry[field] !== 'number' || !Number.isFinite(entry[field]) || entry[field] < 0 || entry[field] > 100)) {
          throw fail('ERR_INVALID_STATE', `state.${unitId}.${field} 必须是 0-100 数值`);
        }
      }
      if (entry.memTime !== undefined && (typeof entry.memTime !== 'number' || !Number.isFinite(entry.memTime) || entry.memTime < 0)) {
        throw fail('ERR_INVALID_STATE', `state.${unitId}.memTime 必须是非负数值`);
      }
      if (entry.nextReview != null && entry.nextReview !== '' && !validDate(entry.nextReview)) {
        throw fail('ERR_INVALID_STATE', `state.${unitId}.nextReview 不是合法日期`);
      }
      for (const field of ['tags', 'gaps', 'history']) {
        if (entry[field] !== undefined && !Array.isArray(entry[field])) {
          throw fail('ERR_INVALID_STATE', `state.${unitId}.${field} 必须是数组`);
        }
      }
      state[unitId] = entry;
    }
    return state;
  }

  function normalizeSignals(raw) {
    if (!Array.isArray(raw)) throw fail('ERR_INVALID_SIGNALS', 'signals 必须是数组');
    const ids = new Set();
    return raw.map((signal, index) => {
      assertSafeRecord(signal, `signals[${index}]`);
      const keys = Object.keys(signal);
      const missing = SIGNAL_FIELDS.filter(field => !keys.includes(field));
      const extra = keys.filter(field => !SIGNAL_FIELDS.includes(field));
      if (missing.length || extra.length) {
        throw fail('ERR_INVALID_SIGNAL', `signals[${index}] 字段不匹配`, { missing, extra });
      }
      if (!METHOD_IDS.includes(signal.methodId)) throw fail('ERR_INVALID_SIGNAL', `signals[${index}].methodId 非法`);
      if (!validDate(signal.ts) || signal.date !== signal.ts.slice(0, 10)) {
        throw fail('ERR_INVALID_SIGNAL', `signals[${index}] ts/date 不一致`);
      }
      if (ids.has(signal.id)) throw fail('ERR_DUPLICATE_SIGNAL', `重复信号 ID: ${signal.id}`);
      ids.add(signal.id);
      if (!Array.isArray(signal.conceptIds) || signal.conceptIds.some(id => typeof id !== 'string')) {
        throw fail('ERR_INVALID_SIGNAL', `signals[${index}].conceptIds 必须是字符串数组`);
      }
      if (!isRecord(signal.result) || !isRecord(signal.metrics)) {
        throw fail('ERR_INVALID_SIGNAL', `signals[${index}] result/metrics 必须是对象`);
      }
      return clone(signal);
    });
  }

  function normalizeHistory(raw) {
    if (!Array.isArray(raw)) throw fail('ERR_INVALID_HISTORY', 'assistantHistory 必须是数组');
    return raw.slice(-HISTORY_LIMIT).map((message, index) => {
      assertSafeRecord(message, `assistantHistory[${index}]`);
      if (!['user', 'assistant'].includes(message.role)) throw fail('ERR_INVALID_HISTORY', `assistantHistory[${index}].role 非法`);
      if (typeof message.text !== 'string') throw fail('ERR_INVALID_HISTORY', `assistantHistory[${index}].text 必须是字符串`);
      if (!validDate(message.at)) throw fail('ERR_INVALID_HISTORY', `assistantHistory[${index}].at 不是合法日期`);
      return { role: message.role, text: message.text, at: message.at };
    });
  }

  function normalizePathConfig(raw) {
    if (raw == null) return null;
    assertSafeRecord(raw, 'pathConfig');
    return clone(raw);
  }

  function validateDataSet(raw) {
    assertSafeRecord(raw, 'dataset');
    if (raw.schemaVersion !== SCHEMA_VERSION) throw fail('ERR_UNSUPPORTED_VERSION', `仅支持 schemaVersion=${SCHEMA_VERSION}`);
    if (raw.app !== 'inkkeep') throw fail('ERR_INVALID_APP', 'app 必须是 inkkeep');
    if (raw.exportedAt != null && !validDate(raw.exportedAt)) throw fail('ERR_INVALID_EXPORT_TIME', 'exportedAt 不是合法日期');
    return {
      schemaVersion: SCHEMA_VERSION,
      app: 'inkkeep',
      exportedAt: raw.exportedAt || null,
      state: normalizeState(raw.state || {}),
      signals: normalizeSignals(raw.signals || []),
      assistantHistory: normalizeHistory(raw.assistantHistory || []),
      pathConfig: normalizePathConfig(raw.pathConfig),
    };
  }

  function buildExport({ state = {}, signals = [], assistantHistory = [], pathConfig = null, exportedAt } = {}) {
    return validateDataSet({
      schemaVersion: SCHEMA_VERSION,
      app: 'inkkeep',
      exportedAt: exportedAt || new Date().toISOString(),
      state,
      signals,
      assistantHistory,
      pathConfig,
    });
  }

  function serializeExport(data) {
    return JSON.stringify(validateDataSet(data), null, 2) + '\n';
  }

  function parseImport(text) {
    let raw;
    try { raw = JSON.parse(String(text)); }
    catch (error) { throw fail('ERR_INVALID_JSON', '导入内容不是合法 JSON', error.message); }
    return validateDataSet(raw);
  }

  function mergeRecords(current, incoming) {
    return { ...clone(current || {}), ...clone(incoming || {}) };
  }

  function mergeSignals(current, incoming) {
    const map = new Map();
    for (const signal of [...(current || []), ...(incoming || [])]) map.set(signal.id, clone(signal));
    return Array.from(map.values());
  }

  function mergeHistory(current, incoming) {
    const seen = new Set();
    const merged = [];
    for (const message of [...(current || []), ...(incoming || [])]) {
      const key = `${message.role}\u0000${message.at}\u0000${message.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(clone(message));
    }
    return merged.slice(-HISTORY_LIMIT);
  }

  function planImport(current, incoming, mode = 'merge') {
    const base = validateDataSet(current || buildExport());
    const next = validateDataSet(incoming);
    if (!['merge', 'replace'].includes(mode)) throw fail('ERR_INVALID_MODE', 'mode 只能是 merge 或 replace');
    if (mode === 'replace') {
      return { data: clone(next), summary: { mode, stateUnits: Object.keys(next.state).length, signals: next.signals.length, history: next.assistantHistory.length } };
    }
    const data = {
      schemaVersion: SCHEMA_VERSION,
      app: 'inkkeep',
      exportedAt: new Date().toISOString(),
      state: mergeRecords(base.state, next.state),
      signals: mergeSignals(base.signals, next.signals),
      assistantHistory: mergeHistory(base.assistantHistory, next.assistantHistory),
      pathConfig: next.pathConfig || base.pathConfig,
    };
    return {
      data: validateDataSet(data),
      summary: { mode, stateUnits: Object.keys(data.state).length, signals: data.signals.length, history: data.assistantHistory.length },
    };
  }

  function readStorage(storage, key, fallback) {
    const text = storage.getItem(key);
    if (text == null) return fallback;
    try { return JSON.parse(text); }
    catch (error) { throw fail('ERR_STORAGE_CORRUPT', `本地数据损坏: ${key}`, error.message); }
  }

  function collectLocalData(storage) {
    if (!storage || typeof storage.getItem !== 'function') throw fail('ERR_STORAGE_UNAVAILABLE', 'storage 不可用');
    return buildExport({
      state: readStorage(storage, STORAGE_KEYS.state, {}),
      signals: readStorage(storage, STORAGE_KEYS.signals, []),
      assistantHistory: readStorage(storage, STORAGE_KEYS.assistantHistory, []),
      pathConfig: readStorage(storage, STORAGE_KEYS.pathConfig, null),
    });
  }

  function writeLocalData(storage, data) {
    if (!storage || typeof storage.setItem !== 'function') throw fail('ERR_STORAGE_UNAVAILABLE', 'storage 不可用');
    const normalized = validateDataSet(data);
    storage.setItem(STORAGE_KEYS.state, JSON.stringify(normalized.state));
    storage.setItem(STORAGE_KEYS.signals, JSON.stringify(normalized.signals));
    storage.setItem(STORAGE_KEYS.assistantHistory, JSON.stringify(normalized.assistantHistory));
    storage.setItem(STORAGE_KEYS.pathConfig, JSON.stringify(normalized.pathConfig));
    return normalized;
  }

  function backupLocalData(storage) {
    const data = collectLocalData(storage);
    storage.setItem(STORAGE_KEYS.backup, JSON.stringify(data));
    return data;
  }

  function restoreBackup(storage) {
    const raw = readStorage(storage, STORAGE_KEYS.backup, null);
    if (!raw) throw fail('ERR_NO_BACKUP', '没有可恢复的备份');
    return writeLocalData(storage, validateDataSet(raw));
  }

  return Object.freeze({
    SCHEMA_VERSION,
    HISTORY_LIMIT,
    METHOD_IDS,
    SIGNAL_FIELDS,
    STORAGE_KEYS,
    buildExport,
    serializeExport,
    parseImport,
    validateDataSet,
    planImport,
    collectLocalData,
    writeLocalData,
    backupLocalData,
    restoreBackup,
  });
});
