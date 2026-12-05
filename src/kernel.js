const DATA = __DATA__;

/* ══════════════ 学习内核（与 plugin/main 同一套 SM-2 公式与信号契约） ══════════════
 * SM-2 递推：首次 1 天、第二次 6 天、之后 round(上次间隔 × EF)
 * EF = max(1.3, EF + 0.1 − (5 − quality) × 0.08)；quality ≤ 1 时连续成功次数归零、次日再见
 * 单写者：只有本内核写状态；状态落在 localStorage（网页形态）而非笔记 frontmatter
 * 信号：append-only，字段与 signals.jsonl 完全一致（ts 唯一时间字段）
 */
const SKEY = 'inkkeep.state.v1', KKEY = 'inkkeep.signals.v1';
const SM2 = Object.freeze({
  minEase: 1.3,
  easeUp: 0.1,
  easeDown: 0.08,
  firstInterval: 1,
  secondInterval: 6,
  defaultEase: 2.5,
});
let state = JSON.parse(localStorage.getItem(SKEY) || '{}');
let signals = JSON.parse(localStorage.getItem(KKEY) || '[]');
let sigSeq = signals.length;

function normalizeUnit(u) {
  if (!Number.isFinite(u.reps)) u.reps = Array.isArray(u.history) ? u.history.length : 0;
  if (!Number.isFinite(u.easeFactor)) u.easeFactor = SM2.defaultEase;
  if (!Number.isFinite(u.interval)) u.interval = u.reps >= 2 ? SM2.secondInterval : u.reps === 1 ? SM2.firstInterval : 0;
  if (!Array.isArray(u.tags)) u.tags = [];
  if (!Array.isArray(u.gaps)) u.gaps = [];
  if (!Array.isArray(u.history)) u.history = [];
  return u;
}
function getUnit(id) {
  return normalizeUnit(state[id] || (state[id] = { mastery: 0, difficulty: 50, attention: 50, memTime: 0, nextReview: null, tags: [], gaps: [], history: [], reps: 0, easeFactor: SM2.defaultEase, interval: 0 }));
}
function isDue(u) { return !u.nextReview || Date.now() >= Date.parse(u.nextReview); }
function save() {
  localStorage.setItem(SKEY, JSON.stringify(state));
  localStorage.setItem(KKEY, JSON.stringify(signals));
}
function qualityFromResult(methodId, result = {}) {
  if (methodId === 'recall') return result.selfScore ?? result.selfRating ?? 3;
  if (methodId === 'contrast') return (result.wroteContrast || result.hasDifference || result.differenceText) ? 4 : 2;
  if (methodId === 'feynman') return result.stuckAt || result.hasGap ? 1 : 4;
  if (methodId === 'chunk') return (result.chunkName || result.chunk) ? 3 : 2;
  if (methodId === 'ablate') return ({ holds: 4, partial: 2, breaks: 1 })[result.verdict] ?? 2;
  return 3;
}
function nextSm2State(unit, quality) {
  const q = Math.max(0, Math.min(5, Math.round(Number(quality) || 0)));
  const reps = Number.isFinite(unit.reps) ? unit.reps : (Array.isArray(unit.history) ? unit.history.length : 0);
  const ease = Number.isFinite(unit.easeFactor) ? unit.easeFactor : SM2.defaultEase;
  const prevInterval = Number.isFinite(unit.interval) ? unit.interval : (reps >= 2 ? SM2.secondInterval : reps === 1 ? SM2.firstInterval : 0);
  let nextReps, interval;
  if (q <= 1) {
    nextReps = 0;
    interval = SM2.firstInterval;
  } else {
    nextReps = reps + 1;
    interval = nextReps === 1 ? SM2.firstInterval : nextReps === 2 ? SM2.secondInterval : Math.round(prevInterval * ease);
  }
  const easeFactor = Math.max(SM2.minEase, ease + SM2.easeUp - (5 - q) * SM2.easeDown);
  return { reps: nextReps, interval, easeFactor };
}
function emit({ methodId, action, unitId, conceptIds = [], result = {}, metricsBefore, quality }) {
  const u = getUnit(unitId);
  const now = new Date();
  sigSeq++;
  const q = Number.isFinite(quality) ? quality : qualityFromResult(methodId, result);
  const next = nextSm2State(u, q);
  u.reps = next.reps;
  u.interval = next.interval;
  u.easeFactor = next.easeFactor;
  // memTime 只作展示量；到期真相源是 interval/nextReview。判崩时保留“记忆清零”的旧语义。
  u.memTime = q <= 1 ? 0 : u.interval * 86400;
  const nr = new Date(now.getTime() + u.interval * 86400000).toISOString();
  u.nextReview = nr;
  const sig = {
    id: `sig-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${String(sigSeq).padStart(4, '0')}`,
    ts: now.toISOString(),
    date: now.toISOString().slice(0, 10),
    methodId, action,
    questionId: unitId, conceptIds,
    result,
    metrics: { masteryBefore: metricsBefore ?? u.mastery, masteryAfter: u.mastery, memTime: u.memTime, nextReview: nr, reps: u.reps, easeFactor: u.easeFactor },
    source: 'web-demo',
  };
  u.history.push({ ts: sig.ts, action, methodId, mastery: u.mastery });
  signals.push(sig);
  save(); refreshUI(); sailTo(unitId);
  return sig;
}

/* 所有可学习单元（打平，供路线与统计用） */
const UNITS = [];
DATA.buildings.forEach(b => b.items.forEach(it => UNITS.push({ ...it, buildingId: b.id, buildingLabel: b.label, method: b.defaultMethod })));
const byId = Object.fromEntries(UNITS.map(u => [u.id, u]));
// 同一条内容被多个检索词命中 → 记为跨殿堂命中（学习状态共享，这是真实数据的性质而非 bug）
const CROSS = {};
UNITS.forEach(u => (CROSS[u.id] = CROSS[u.id] || []).push(u.buildingLabel));

/* ══════════════ 五种学习方法（作用对象＝知乎真实内容） ══════════════ */
const METHODS = Object.fromEntries(DATA.methods.map(m => [m.id, m]));

function applyRecall(unit, score) {           // 0-5 → 掌握度
  const u = getUnit(unit.id);
  u.mastery = Math.max(0, Math.min(100, Math.round(u.mastery * 0.35 + score * 13)));
  // 难度口径：检索条目用社区反馈代理（高赞更易记住）；长文没有赞数口径，用段落量代理
  u.difficulty = unit.votes === null
    ? Math.max(20, Math.min(90, 30 + (unit.sections?.length || 40) * 0.6))
    : 100 - Math.min(90, unit.votes + 10);
}
function applyAblate(unit, verdict) {
  const u = getUnit(unit.id);
  u.mastery = Math.max(0, Math.min(100, u.mastery + ({ holds: 6, partial: 1, breaks: -4 }[verdict] ?? 0)));
  if (verdict !== 'holds') u.attention = Math.min(100, (u.attention ?? 50) + 12);
}
function applyFeynman(unit, gapText) {
  const u = getUnit(unit.id);
  if (gapText) { u.gaps.push({ ts: new Date().toISOString().slice(0, 10), text: gapText }); u.attention = Math.min(100, (u.attention ?? 50) + 15); }
  u.mastery = Math.min(100, u.mastery + (gapText ? 2 : 9));   // 讲不下去时几乎不涨，这才是费曼的作用
}
function applyChunk(unit, tag) {
  const u = getUnit(unit.id);
  const t = (tag || '').trim().slice(0, 12);
  if (t && !u.tags.includes(t)) u.tags.push(t);
  u.mastery = Math.min(100, u.mastery + 4);
}
function applyContrast(unit, wroteSomething) {
  const u = getUnit(unit.id);
  u.mastery = Math.min(100, u.mastery + (wroteSomething ? 8 : 3));
  u.attention = Math.max(0, (u.attention ?? 50) - 5);
}

