/**
 * 笔墨流心 Inkkeep · 规则型学习助手
 *
 * 只读取调用方传入的 state / signals / data；零网络、零大模型、零存储读写。
 * 返回冻结契约 { text, cites, certain }。浏览器暴露 window.InkkeepAssistant。
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.InkkeepAssistant = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const INTENTS = Object.freeze({
    REVIEW_TODAY: 'review_today',
    DARKEST_HALL: 'darkest_hall',
    LAST_SELF_ASSESSMENT: 'last_self_assessment',
    VIEWPOINT_CONFLICT: 'viewpoint_conflict',
    CALIBRATION: 'calibration',
    UNKNOWN: 'unknown',
  });
  const HISTORY_LIMIT = 100;
  const UNKNOWN_TEXT = '我暂时答不上来。请查看「数据与出处」面板；我不会编造。';

  function hasAny(text, words) {
    return words.some(word => text.includes(word));
  }

  function detectIntent(question) {
    if (typeof question !== 'string' || !question.trim()) return INTENTS.UNKNOWN;
    const text = question.trim();
    if (hasAny(text, ['观点冲突', '冲突', '分歧', '谁和谁'])) return INTENTS.VIEWPOINT_CONFLICT;
    if (hasAny(text, ['校准', '高估', '自评准', '估得准', '自评可靠', '自评准确'])) return INTENTS.CALIBRATION;
    if (hasAny(text, ['上次', '自评', '怎么评', '评分'])) return INTENTS.LAST_SELF_ASSESSMENT;
    if (hasAny(text, ['最暗', '亮度最低', '哪座殿堂最暗', '哪个殿堂最暗'])) return INTENTS.DARKEST_HALL;
    if (hasAny(text, ['今天复习', '今日路线', '该复习', '复习什么', '到期'])) return INTENTS.REVIEW_TODAY;
    return INTENTS.UNKNOWN;
  }

  function answer(question, state, signals, data, tourCtx, deps) {
    return answerAt(question, state, signals, data, Date.now(), { ...(deps || {}), tourCtx });
  }

  function answerAt(question, state, signals, data, nowMs, deps) {
    const intent = detectIntent(question);
    if (intent === INTENTS.UNKNOWN) return { text: UNKNOWN_TEXT, cites: [], certain: false };

    const options = deps || {};
    const safeState = state && typeof state === 'object' ? state : {};
    const safeSignals = Array.isArray(signals) ? signals : [];
    const safeData = data && typeof data === 'object' ? data : {};
    const units = resolveUnits(safeData, options);

    switch (intent) {
      case INTENTS.REVIEW_TODAY:
        return reviewToday(safeState, safeSignals, safeData, units, nowMs, options);
      case INTENTS.DARKEST_HALL:
        return darkestHall(safeState, safeData, units);
      case INTENTS.LAST_SELF_ASSESSMENT:
        return lastSelfAssessment(safeState, safeSignals, units);
      case INTENTS.VIEWPOINT_CONFLICT:
        return viewpointConflict(safeState, safeSignals, units);
      case INTENTS.CALIBRATION:
        return calibrationAnswer(safeSignals, options.history, options);
      default:
        return { text: UNKNOWN_TEXT, cites: [], certain: false };
    }
  }

  function resolveUnits(data, deps) {
    if (Array.isArray(deps.units)) return deps.units;
    if (typeof UNITS !== 'undefined' && Array.isArray(UNITS)) return UNITS;
    const units = [];
    for (const building of data.buildings || []) {
      for (const item of building.items || []) {
        units.push({ ...item, buildingId: building.id, buildingLabel: building.label, method: building.defaultMethod });
      }
    }
    return units;
  }

  function resolvePath(deps) {
    if (deps.path) return deps.path;
    if (typeof root !== 'undefined' && root.InkkeepPath) return root.InkkeepPath;
    if (typeof require === 'function') return require('./path.js');
    return null;
  }

  function reviewToday(state, signals, data, units, nowMs, deps) {
    const path = resolvePath(deps);
    if (!path || typeof path.nextStopAt !== 'function') {
      return { text: '路径模块暂不可用。', cites: [], certain: false };
    }
    const recommendation = path.nextStopAt(null, state, signals, data.links || [], nowMs, { data, units });
    if (!recommendation || !recommendation.unitId) {
      return { text: '今天暂无需要复习的内容。', cites: [], certain: true };
    }
    const unit = units.find(item => item.id === recommendation.unitId);
    const label = unit?.title || recommendation.unitId;
    const reason = recommendation.reason ? `，原因：${recommendation.reason}` : '';
    return {
      text: `今天建议复习「${label}」${reason}。`,
      cites: [recommendation.unitId],
      certain: true,
    };
  }

  function darkestHall(state, data, units) {
    const buildings = Array.isArray(data.buildings) ? data.buildings : [];
    if (!buildings.length) return { text: '宫殿里暂无殿堂。', cites: [], certain: true };

    const ranked = buildings.map(building => {
      const items = building.items || [];
      const avg = items.length
        ? items.reduce((sum, item) => sum + (state[item.id]?.mastery ?? 0), 0) / items.length
        : 0;
      return { building, avg };
    }).sort((a, b) => (a.avg - b.avg) || String(a.building.id).localeCompare(String(b.building.id)));

    const darkest = ranked[0];
    const firstUnit = darkest.building.items?.[0];
    return {
      text: `最暗的殿堂是「${darkest.building.label}」，平均掌握度 ${Math.round(darkest.avg)}。`,
      cites: firstUnit ? [firstUnit.id] : [],
      certain: true,
    };
  }

  function calibrationAnswer(signals, history, deps) {
    const path = resolvePath(deps);
    if (!path || typeof path.calibrationAt !== 'function') {
      return { text: '校准指标模块暂不可用。', cites: [], certain: false };
    }
    const metric = path.calibrationAt(signals, history);
    if (!metric || !metric.certain) {
      return {
        text: '样本不足：还没有“高自评后下一次自评”的配对记录，暂时无法判断校准程度。',
        cites: [],
        certain: false,
      };
    }
    return {
      text: `目前有 ${metric.eligibleCount} 次高自评可复核，其中 ${metric.overestimatedCount} 次下次自评为低分，高估率 ${metric.percent}%（${metric.label}）。样本量有限，只作校准参考。`,
      cites: [],
      certain: true,
    };
  }

  function lastSelfAssessment(state, signals, units) {
    const signal = latestSignal(signals, 'recall', ['selfScore', 'selfRating']);
    if (!signal) return { text: '暂无自评记录。', cites: [], certain: false };
    const score = signal.result.selfScore ?? signal.result.selfRating;
    const labels = ['完全没想起来', '只想起方向', '想起一半', '大体能对齐', '比原文更全', '能挑出原文毛病'];
    const label = labels[score] || String(score);
    return {
      text: `最近一次自评是 ${score}/5「${label}」。`,
      cites: filterCites([signal.questionId, ...(Array.isArray(signal.conceptIds) ? signal.conceptIds : [])], units),
      certain: true,
    };
  }

  function viewpointConflict(state, signals, units) {
    const signal = latestSignal(signals, 'contrast', ['differenceText']);
    if (!signal) return { text: '暂无观点冲突记录。', cites: [], certain: false };
    return {
      text: `最近一次观点差异：${String(signal.result.differenceText)}`,
      cites: filterCites([signal.questionId, ...(Array.isArray(signal.conceptIds) ? signal.conceptIds : [])], units),
      certain: true,
    };
  }

  function latestSignal(signals, methodId, fields) {
    let latest = null;
    let latestTime = -Infinity;
    for (const signal of signals) {
      if (!signal || typeof signal !== 'object' || !signal.result) continue;
      if (signal.methodId !== methodId && signal.action !== methodId) continue;
      const value = fields.map(field => signal.result[field]).find(item => item !== undefined && item !== null && String(item).trim());
      if (value === undefined) continue;
      const time = Date.parse(signal.ts);
      if (!Number.isFinite(time)) continue;
      if (time > latestTime) {
        latest = signal;
        latestTime = time;
      }
    }
    return latest;
  }

  function filterCites(candidates, units) {
    const known = new Set(units.map(unit => unit.id));
    const seen = new Set();
    const cites = [];
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      if (typeof candidate !== 'string' || !known.has(candidate) || seen.has(candidate)) continue;
      seen.add(candidate);
      cites.push(candidate);
    }
    return cites;
  }

  function appendMessage(history, role, text, atMs) {
    if (role !== 'user' && role !== 'assistant') {
      const error = new Error('消息角色只能是 user 或 assistant');
      error.code = 'ERR_INVALID_ROLE';
      throw error;
    }
    const at = new Date(atMs === undefined ? Date.now() : atMs).toISOString();
    const next = (Array.isArray(history) ? history : []).concat({ role, text, at });
    return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
  }

  return Object.freeze({
    INTENTS,
    HISTORY_LIMIT,
    detectIntent,
    answer,
    answerAt,
    appendMessage,
  });
});
