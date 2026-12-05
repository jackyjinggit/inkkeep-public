/**
 * 笔墨流心 Inkkeep · 学习路径配置
 *
 * 配置只影响候选过滤与推荐数量，不复制 path.js 的排序公式。
 * 纯逻辑模块：storage 由调用方注入，不直接访问浏览器存储、DOM 或网络。
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.InkkeepPathConfig = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const STORAGE_KEY = 'inkkeep.path-config.v1';
  const METHOD_IDS = Object.freeze(['recall', 'contrast', 'feynman', 'chunk', 'ablate']);
  const DEFAULT_CONFIG = Object.freeze({
    limit: 5,
    focusBuilding: 'all',
    includePracticedToday: true,
    excludeMethods: Object.freeze([]),
  });

  function fail(code, message) {
    const error = new Error(`${code}: ${message}`);
    error.code = code;
    return error;
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function normalizeConfig(raw, data) {
    const input = isRecord(raw) ? raw : {};
    const buildings = Array.isArray(data?.buildings) ? data.buildings : [];
    const buildingIds = new Set(buildings.map(building => building.id));
    const limit = Number(input.limit == null ? DEFAULT_CONFIG.limit : input.limit);
    const focusBuilding = input.focusBuilding == null || input.focusBuilding === '' ? 'all' : String(input.focusBuilding);
    const excludeMethods = Array.isArray(input.excludeMethods)
      ? [...new Set(input.excludeMethods.filter(id => METHOD_IDS.includes(id)))]
      : [];
    if (!Number.isFinite(limit) || limit < 1 || limit > 8) throw fail('ERR_INVALID_CONFIG', 'limit 必须是 1-8 的整数');
    if (focusBuilding !== 'all' && !buildingIds.has(focusBuilding)) throw fail('ERR_INVALID_CONFIG', `focusBuilding 不存在: ${focusBuilding}`);
    return {
      limit: Math.floor(limit),
      focusBuilding,
      includePracticedToday: input.includePracticedToday !== false,
      excludeMethods,
    };
  }

  function practicedToday(entry, nowMs) {
    const history = Array.isArray(entry?.history) ? entry.history : [];
    const today = new Date(nowMs).toISOString().slice(0, 10);
    return history.some(item => item && typeof item.ts === 'string' && item.ts.slice(0, 10) === today);
  }

  function filterUnits(units, config, state, nowMs) {
    const safeConfig = config || DEFAULT_CONFIG;
    return (Array.isArray(units) ? units : []).filter(unit => {
      if (!unit || typeof unit.id !== 'string') return false;
      if (safeConfig.focusBuilding !== 'all' && unit.buildingId !== safeConfig.focusBuilding) return false;
      if ((safeConfig.excludeMethods || []).includes(unit.method)) return false;
      if (!safeConfig.includePracticedToday && practicedToday(state?.[unit.id], nowMs)) return false;
      return true;
    });
  }

  function recommendWithConfig({ currentUnitId = null, state = {}, signals = [], links = [], data = {}, units = [], config = {}, nowMs, path } = {}) {
    const route = path || root.InkkeepPath;
    if (!route || typeof route.recommendChainAt !== 'function') throw fail('ERR_PATH_UNAVAILABLE', 'InkkeepPath 不可用');
    const safeConfig = normalizeConfig(config, data);
    const now = nowMs === undefined ? Date.now() : nowMs;
    const filtered = filterUnits(units, safeConfig, state, now);
    const chain = route.recommendChainAt(currentUnitId, state, signals, links, now, safeConfig.limit, {
      data,
      units: filtered,
      isDue: unit => !unit || !unit.nextReview || now >= Date.parse(unit.nextReview),
    });
    return { chain, config: safeConfig, filteredCount: filtered.length, totalCount: units.length };
  }

  function loadConfig(storage, data) {
    if (!storage || typeof storage.getItem !== 'function') return normalizeConfig(DEFAULT_CONFIG, data);
    const text = storage.getItem(STORAGE_KEY);
    if (!text) return normalizeConfig(DEFAULT_CONFIG, data);
    let raw;
    try { raw = JSON.parse(text); }
    catch (_) { return normalizeConfig(DEFAULT_CONFIG, data); }
    return normalizeConfig(raw, data);
  }

  function saveConfig(storage, config, data) {
    if (!storage || typeof storage.setItem !== 'function') throw fail('ERR_STORAGE_UNAVAILABLE', 'storage 不可用');
    const normalized = normalizeConfig(config, data);
    storage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    return normalized;
  }

  function describeConfig(config, data) {
    const safe = normalizeConfig(config, data);
    const building = (data?.buildings || []).find(item => item.id === safe.focusBuilding);
    const parts = [
      `最多 ${safe.limit} 站`,
      building ? `聚焦「${building.label}」` : '全殿堂',
      safe.includePracticedToday ? '包含今天已练' : '排除今天已练',
    ];
    if (safe.excludeMethods.length) parts.push(`排除方法 ${safe.excludeMethods.join('/')}`);
    return parts.join(' · ');
  }

  return Object.freeze({
    STORAGE_KEY,
    DEFAULT_CONFIG,
    normalizeConfig,
    filterUnits,
    recommendWithConfig,
    loadConfig,
    saveConfig,
    describeConfig,
  });
});
