/**
 * 笔墨流心 Inkkeep · 学习路径纯函数
 *
 * 消费 v0.7 内核的 UNITS / state / signals / DATA.links，只读状态，不写存储。
 * 排序规则：到期 → 今天没练 → 掌握度低；同档再比较薄弱度、边强度、ID。
 * 同时提供每日计划与自评校准纯函数，供 HUD / 助手 / 产品说明复用。
 * UMD/CommonJS：浏览器暴露 window.InkkeepPath，Node 使用 module.exports。
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.InkkeepPath = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const ROAD_STATUSES = Object.freeze(['walked', 'unwalked', 'recommended']);
  const DEFAULT_LIMIT = 8;
  const DEFAULT_DAILY_LIMIT = 5;

  function asRecord(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  function finiteOr(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  function validDate(value) {
    if (value == null || value === '') return false;
    try { return Number.isFinite(new Date(value).getTime()); } catch (_) { return false; }
  }

  function validStrength(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  }

  function globalData() {
    return typeof DATA !== 'undefined' ? DATA : {};
  }

  function globalUnits() {
    if (typeof UNITS !== 'undefined' && Array.isArray(UNITS)) return UNITS;
    const data = globalData();
    const units = [];
    for (const building of data.buildings || []) {
      for (const item of building.items || []) {
        units.push({ ...item, buildingId: building.id, buildingLabel: building.label, method: building.defaultMethod });
      }
    }
    return units;
  }

  function resolveUnits(deps) {
    if (Array.isArray(deps.units)) return deps.units;
    const data = deps.data || globalData();
    const units = [];
    for (const building of data.buildings || []) {
      for (const item of building.items || []) {
        units.push({ ...item, buildingId: building.id, buildingLabel: building.label, method: building.defaultMethod });
      }
    }
    return units;
  }

  function resolveData(deps) {
    return deps.data || globalData();
  }

  function resolveIsDue(deps, nowMs) {
    if (typeof deps.isDue === 'function') return deps.isDue;
    const now = nowMs === undefined ? Date.now() : nowMs;
    return (unit) => !unit || !unit.nextReview || now >= Date.parse(unit.nextReview);
  }

  function unitBuilding(unit, data) {
    if (unit && unit.buildingId) return unit.buildingId;
    const id = unit && unit.id;
    for (const building of data.buildings || []) {
      if ((building.items || []).some(item => item.id === id)) return building.id;
    }
    return null;
  }

  function stateOf(state, unitId) {
    return asRecord(asRecord(state)[unitId]);
  }

  function practicedToday(entry, nowMs) {
    const history = Array.isArray(entry.history) ? entry.history : [];
    const today = new Date(nowMs).toISOString().slice(0, 10);
    return history.some(h => h && typeof h.ts === 'string' && h.ts.slice(0, 10) === today);
  }

  function edgeInfo(currentUnit, candidateUnit, links, data) {
    const from = unitBuilding(currentUnit, data);
    const to = unitBuilding(candidateUnit, data);
    if (!from || !to || from === to) return { strength: 0, indexes: [], missing: true };

    const indexes = [];
    let strength = 0;
    let found = false;
    const source = Array.isArray(links) ? links : [];
    for (let index = 0; index < source.length; index += 1) {
      const link = asRecord(source[index]);
      const forward = link.from === `building:${from}` && link.to === `building:${to}`;
      const backward = link.from === `building:${to}` && link.to === `building:${from}`;
      if (!forward && !backward) continue;
      indexes.push(index);
      if (validStrength(link.strength)) {
        found = true;
        strength = Math.max(strength, link.strength);
      }
    }
    return { strength, indexes, missing: !found };
  }

  function reasonFor(item) {
    if (item.isDue && !item.practicedToday) return '已到期，且今天还没有练习';
    if (item.isDue && item.practicedToday) return '已到期，但今天已经练习过，建议轻量复习';
    if (item.mastery < 60) return '掌握度较低，优先巩固';
    if (item.edgeStrength > 0) return '与当前知识点关联较强';
    return '按今日学习路线推荐';
  }

  function emptyBasis(currentUnitId) {
    return {
      currentUnitId: currentUnitId == null ? null : currentUnitId,
      candidateCount: 0,
      routeBucket: null,
      isDue: null,
      practicedToday: null,
      mastery: null,
      difficulty: null,
      weakness: null,
      edgeStrength: 0,
      edgeLinkIndexes: [],
      edgeStrengthMissing: false,
    };
  }

  function nextStopAt(currentUnitId, state, signals, links, nowMs, deps) {
    const options = deps || {};
    const units = resolveUnits(options);
    const data = resolveData(options);
    const now = nowMs === undefined ? Date.now() : nowMs;
    const dueCheck = resolveIsDue(options, now);
    const safeState = asRecord(state);
    const current = units.find(unit => unit.id === currentUnitId) || null;
    const candidates = units.filter(unit => unit.id !== currentUnitId);

    if (!candidates.length) {
      return { unitId: null, reason: '暂无可推荐殿堂', basis: emptyBasis(currentUnitId) };
    }

    const decorated = candidates.map(unit => {
      const entry = stateOf(safeState, unit.id);
      const mastery = finiteOr(entry.mastery, 0);
      const difficulty = finiteOr(entry.difficulty, 50);
      const isDue = !!dueCheck(entry);
      const practiced = practicedToday(entry, now);
      const edge = edgeInfo(current, unit, links, data);
      return {
        unit,
        id: unit.id,
        mastery,
        difficulty,
        weakness: difficulty - mastery,
        isDue,
        practicedToday: practiced,
        bucket: isDue ? (practiced ? 1 : 0) : 2,
        edgeStrength: edge.strength,
        edgeLinkIndexes: edge.indexes,
        edgeStrengthMissing: edge.missing,
      };
    });

    decorated.sort((a, b) => {
      if (a.bucket !== b.bucket) return a.bucket - b.bucket;
      if (a.mastery !== b.mastery) return a.mastery - b.mastery;
      if (a.weakness !== b.weakness) return b.weakness - a.weakness;
      if (a.edgeStrength !== b.edgeStrength) return b.edgeStrength - a.edgeStrength;
      return String(a.id).localeCompare(String(b.id));
    });

    const selected = decorated[0];
    return {
      unitId: selected.id,
      reason: reasonFor(selected),
      basis: {
        currentUnitId: currentUnitId == null ? null : currentUnitId,
        candidateCount: decorated.length,
        routeBucket: selected.bucket,
        isDue: selected.isDue,
        practicedToday: selected.practicedToday,
        mastery: selected.mastery,
        difficulty: selected.difficulty,
        weakness: selected.weakness,
        edgeStrength: selected.edgeStrength,
        edgeLinkIndexes: selected.edgeLinkIndexes.slice(),
        edgeStrengthMissing: selected.edgeStrengthMissing,
      },
    };
  }

  function nextStop(currentUnitId, state, signals, links, deps) {
    return nextStopAt(currentUnitId, state, signals, links, Date.now(), deps);
  }

  function normalizeLimit(limit) {
    if (limit == null || limit === '') return DEFAULT_LIMIT;
    const value = Number(limit);
    if (!Number.isFinite(value)) return DEFAULT_LIMIT;
    return Math.max(0, Math.floor(value));
  }

  function recommendChainAt(currentUnitId, state, signals, links, nowMs, limit, deps) {
    const options = deps || {};
    const max = normalizeLimit(limit);
    if (!max) return [];

    const units = resolveUnits(options);
    const excluded = new Set();
    if (currentUnitId != null) excluded.add(currentUnitId);
    const chain = [];
    let current = currentUnitId;

    while (chain.length < max) {
      const remaining = units.filter(unit => !excluded.has(unit.id));
      if (!remaining.length) break;
      const step = nextStopAt(current, state, signals, links, nowMs, { ...options, units: remaining });
      if (!step || !step.unitId || excluded.has(step.unitId)) break;
      chain.push(step.unitId);
      excluded.add(step.unitId);
      current = step.unitId;
    }
    return chain;
  }

  function recommendChain(currentUnitId, state, signals, links, limit, deps) {
    return recommendChainAt(currentUnitId, state, signals, links, Date.now(), limit, deps);
  }

  function normalizeDailyLimit(limit) {
    if (limit == null || limit === '') return DEFAULT_DAILY_LIMIT;
    const value = Number(limit);
    if (!Number.isFinite(value)) return DEFAULT_DAILY_LIMIT;
    return Math.max(1, Math.min(8, Math.floor(value)));
  }

  function dailyPlanAt(input) {
    const options = asRecord(input);
    const now = options.nowMs === undefined ? Date.now() : options.nowMs;
    const data = resolveData(options);
    const units = resolveUnits({ ...options, data });
    const state = asRecord(options.state);
    const signals = Array.isArray(options.signals) ? options.signals : [];
    const links = Array.isArray(options.links) ? options.links : (Array.isArray(data.links) ? data.links : []);
    const limit = normalizeDailyLimit(options.limit);
    const dueCheck = resolveIsDue(options, now);
    const currentUnitId = options.currentUnitId == null ? null : options.currentUnitId;
    const candidates = units.filter(unit => unit && unit.id !== currentUnitId);
    const dueCount = units.filter(unit => unit && !!dueCheck(stateOf(state, unit.id))).length;
    const candidateDueCount = candidates.filter(unit => !!dueCheck(stateOf(state, unit.id))).length;
    const items = [];
    const excluded = new Set(currentUnitId ? [currentUnitId] : []);
    let current = currentUnitId;

    while (items.length < limit) {
      const remaining = candidates.filter(unit => !excluded.has(unit.id));
      if (!remaining.length) break;
      const currentUnit = units.find(unit => unit.id === current) || null;
      const stepUnits = currentUnit ? [currentUnit, ...remaining] : remaining;
      const step = nextStopAt(current, state, signals, links, now, { ...options, data, units: stepUnits });
      if (!step || !step.unitId || excluded.has(step.unitId)) break;
      items.push({
        position: items.length + 1,
        unitId: step.unitId,
        reason: step.reason,
        basis: step.basis,
      });
      excluded.add(step.unitId);
      current = step.unitId;
    }

    const plannedDueCount = items.filter(item => item.basis && item.basis.isDue).length;
    return {
      date: new Date(now).toISOString().slice(0, 10),
      now: new Date(now).toISOString(),
      limit,
      dueCount,
      candidateDueCount,
      plannedCount: items.length,
      plannedDueCount,
      deferredCount: Math.max(0, candidateDueCount - plannedDueCount),
      items,
    };
  }

  function dailyPlan(input) {
    return dailyPlanAt({ ...asRecord(input), nowMs: Date.now() });
  }

  function assessmentScore(result) {
    const raw = result && typeof result === 'object' ? (result.selfScore ?? result.selfRating) : null;
    if (raw == null || raw === '') return null;
    if (typeof raw === 'string' && raw.trim() === '') return null;
    if (typeof raw !== 'number' && typeof raw !== 'string') return null;
    const score = Number(raw);
    return Number.isFinite(score) && score >= 0 && score <= 5 ? score : null;
  }

  function calibrationAt(signals, history) {
    const entries = [];
    const seen = new Set();
    const add = (item, index) => {
      if (!item || typeof item !== 'object') return;
      if (item.methodId !== 'recall' && item.action !== 'review') return;
      const result = item.result && typeof item.result === 'object' ? item.result : item;
      const score = assessmentScore(result);
      const time = Date.parse(item.ts);
      const unitId = item.questionId ?? item.unitId ?? null;
      if (score === null || !Number.isFinite(time) || unitId == null) return;
      const key = `${unitId}|${time}|${score}`;
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({ unitId, score, time, index });
    };
    (Array.isArray(signals) ? signals : []).forEach(add);
    (Array.isArray(history) ? history : []).forEach((item, index) => add(item, index));

    entries.sort((a, b) => (a.time - b.time) || (a.index - b.index));
    const byUnit = new Map();
    for (const entry of entries) {
      if (!byUnit.has(entry.unitId)) byUnit.set(entry.unitId, []);
      byUnit.get(entry.unitId).push(entry);
    }

    let eligibleCount = 0;
    let overestimatedCount = 0;
    for (const assessments of byUnit.values()) {
      for (let index = 0; index < assessments.length - 1; index += 1) {
        if (assessments[index].score < 4) continue;
        eligibleCount += 1;
        if (assessments[index + 1].score <= 2) overestimatedCount += 1;
      }
    }

    const rate = eligibleCount ? overestimatedCount / eligibleCount : null;
    const label = rate === null
      ? '样本不足'
      : rate <= 0.2 ? '自评较校准' : rate <= 0.4 ? '轻度高估' : '高估明显';
    return {
      sampleSize: entries.length,
      eligibleCount,
      overestimatedCount,
      rate,
      percent: rate === null ? null : Math.round(rate * 100),
      label,
      certain: eligibleCount > 0,
    };
  }

  function calibration(signals, history) {
    return calibrationAt(signals, history);
  }

  function visitedUnit(unitId, state, signals) {
    if (!unitId) return false;
    const entry = stateOf(state, unitId);
    if (validDate(entry.lastPracticedAt)) return true;
    if (finiteOr(entry.memTime, 0) > 0) return true;
    if (Array.isArray(entry.history) && entry.history.length) return true;
    return (Array.isArray(signals) ? signals : []).some(signal => {
      const item = asRecord(signal);
      return item.questionId === unitId || (Array.isArray(item.conceptIds) && item.conceptIds.includes(unitId));
    });
  }

  function visitedBuilding(buildingId, state, signals, data) {
    const building = (data.buildings || []).find(item => item.id === buildingId);
    return (building?.items || []).some(unit => visitedUnit(unit.id, state, signals));
  }

  function edgeKey(from, to) {
    return `${from}->${to}`;
  }

  function roadStates(input) {
    const options = asRecord(input);
    const currentUnitId = options.currentUnitId;
    const state = asRecord(options.state);
    const signals = Array.isArray(options.signals) ? options.signals : [];
    const links = Array.isArray(options.links) ? options.links : [];
    const data = options.data || globalData();
    const units = resolveUnits({ data, units: options.units });
    const recommendation = asRecord(options.recommendation);
    const recommendedUnitId = recommendation.unitId || null;
    const current = units.find(unit => unit.id === currentUnitId) || null;
    const recommended = units.find(unit => unit.id === recommendedUnitId) || null;
    const currentBuilding = unitBuilding(current, data);
    const recommendedBuilding = unitBuilding(recommended, data);

    return links.map((rawLink, index) => {
      const link = asRecord(rawLink);
      const from = link.from == null ? null : link.from;
      const to = link.to == null ? null : link.to;
      let status = 'unwalked';
      const isRecommended = recommendedBuilding && (
        currentBuilding
          ? (from === `building:${currentBuilding}` && to === `building:${recommendedBuilding}`)
            || (to === `building:${currentBuilding}` && from === `building:${recommendedBuilding}`)
          : from === `building:${recommendedBuilding}` || to === `building:${recommendedBuilding}`
      );
      if (isRecommended) status = 'recommended';
      else {
        const fromId = typeof from === 'string' ? from.replace(/^building:/, '') : null;
        const toId = typeof to === 'string' ? to.replace(/^building:/, '') : null;
        if (visitedBuilding(fromId, state, signals, data) && visitedBuilding(toId, state, signals, data)) status = 'walked';
      }
      return {
        index,
        from,
        to,
        word: link.word == null ? null : link.word,
        kind: link.kind == null ? null : link.kind,
        evidence: link.evidence == null ? null : link.evidence,
        strength: validStrength(link.strength) ? link.strength : 0,
        status,
      };
    });
  }

  function pathState(input) {
    const options = input || {};
    const safeState = options.state || (typeof state !== 'undefined' ? state : {});
    const safeSignals = options.signals || (typeof signals !== 'undefined' ? signals : []);
    const data = options.data || globalData();
    const links = options.links || data.links || [];
    const currentUnitId = options.currentUnitId !== undefined
      ? options.currentUnitId
      : (typeof curUnit !== 'undefined' ? curUnit : null);
    const recommendation = options.recommendation || nextStopAt(currentUnitId, safeState, safeSignals, links, Date.now(), { data });
    const roads = roadStates({ currentUnitId, state: safeState, signals: safeSignals, links, data, recommendation });
    return {
      visited: roads.filter(road => road.status === 'walked').map(road => edgeKey(road.from, road.to)),
      recommended: roads.find(road => road.status === 'recommended')
        ? edgeKey(roads.find(road => road.status === 'recommended').from, roads.find(road => road.status === 'recommended').to)
        : null,
      roads,
    };
  }

  return Object.freeze({
    ROAD_STATUSES,
    nextStop,
    nextStopAt,
    recommendChain,
    recommendChainAt,
    dailyPlan,
    dailyPlanAt,
    calibration,
    calibrationAt,
    roadStates,
    pathState,
  });
});
