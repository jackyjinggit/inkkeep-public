# 接口冻结表 · 笔墨流心 Inkkeep

版本 **1.0** · 2026-11-25 起草 · 2026-11-26 定稿 · 落地人：构建与集成侧
异议截止 **11-26 12:00**：**截止时回复区无人填写异议**（飞书协件 rev 仍为 87，实测），按既定规则默认值生效——降级阶梯取 B、`lab ↔ method` 按学习与路径侧已实现的方向、核对状态取四档含 `pending`、`feat/mia-world-demo` 走收割式合并。
**11-26 18:00 接口冻结。** 此后改动按三级决策：模块内部免确认 / 单模块接口两人确认 / 跨模块或动信号 10 字段与 SM-2 调度公式全队确认。

本表的作用只有一个：**五个模块能各自基于 mock 开工，不互相等。**

---

## 一 · 数据契约（M1 → 全部）

`data/world-data.json`，顶层：

```
schemaVersion: 1
stats: { buildings, items, longText, answers, links }
methods: [ { id, name, action, on, signal } ]        // id ∈ recall|contrast|feynman|chunk|ablate
buildings: [ { id, label, tag, defaultMethod, pos, color, query, items[], sourceNote? } ]
links: [ { word, from, to, kind, evidence, contentId?, strength } ]
source: { channel, channel2, channel3, cliVersion, fetchedAt, honesty, ... }
```

### 1.1 条目通用字段

`id, kind, title, author, excerpt, fullLen, truncated, url, votes, comments, type, rank`
＋ 核对状态（**采纳数据核对侧的对象形状**，取代工程件早前的字符串档位）：

```json
"verification": {
  "status": "pending | verified | partial | unverified",
  "checkedAt": null,
  "checkedBy": null,
  "evidence": [],
  "missingFields": [],
  "reason": null
}
```

**四档合法形状——这就是"checkedAt 能不能为 null"的裁定，不用再猜**：

| status | checkedAt | checkedBy | evidence | missingFields | reason | 进不进 Demo |
|---|---|---|---|---|---|---|
| `pending` | **允许 null** | 允许 null | 允许 `[]` | 可空可非空 | null | 进，页面标"待核对" |
| `verified` | **必须有效 ISO 日期** | 必须非空（**写角色名，不写实名**） | 必须 ≥1 项 | 必须 `[]` | null | 进 |
| `partial` | 必须有效 ISO 日期 | 必须非空 | 必须 ≥1 项 | **必须非空**（列接口未返回的字段） | null | 进，页面明示缺项 |
| `unverified` | 任意 | 必须非空（对不上也要有人签字） | 任意 | 任意 | **必须非空** | **不进** |

为什么必须有 `pending`：人工核对表 11-27 才陆续出来。只有三档的话，冻结当天只剩两条路——把 52 条全标 `verified`（夸大核对率）或全归 `unverified`（世界空掉）。`pending` 是唯一能如期冻结的档位。

**校验器硬规则（新加，来自一次真实空跑）**：任何数据校验都必须断言"逐条读到的条数 == `stats.items` == 四档之和"且条数 > 0。实测把 `validate-data.mjs` 直接跑在工程件数据上时，它读 `records[]` 且要求顶层 `datasetKind`，对我们 `buildings[].items[]` 的形状**一条都没命中、counts 全 0，却返回退出码 0**。这种"全绿但没跑"比报错危险。工程件侧已由 `scripts/smoke.mjs` A13 拦住。

### 1.2 按 kind 的字段差异

| kind | 条数 | 特有字段 | 天然 partial 的缺失项 |
|---|---|---|---|
| `search-answer` / `search-article`（观点层） | 18 | `badge, authority, questionUrl, commentsSample, createdAt` | 无（可全项核对 → 判 verified 或 unverified） |
| `longtext`（教材层） | 10 | `workId, sections[], headings[], apiPath, labels, intro` | `公开短链, 赞数, 评论数, 认证` |
| `answer`（分歧层） | 24 | `qid, questionUrl` | `答主署名, 赞数, 评论数, 认证` |

当前状态：52 条全部 `status: 'pending'`；长文与回答摘要两类已预填 `missingFields`（接口确实不返回那些字段）。`stats.verification` 现为 `{verified:0, partial:0, pending:52, unverified:0}`。

### 1.3 边对象新增 `strength`（C-19e）

```
strength: number   // shared-content=1（同篇被 2 词命中）；term-overlap=命中该词的长文篇数×结果条数的量级；co-occurrence=1
```

只加字段，`kind` 与 `evidence` 文案不动。它是 C-19a 排序的输入之一。

---

## 二 · 内核契约（M5 → 全部）

**SM-2 递推（唯一公式，不许两套并存）**：

```js
// 输入：reps（连续成功次数）、easeFactor（默认 2.5）、interval（上次间隔天数）、quality（0–5）
if (quality <= 1) {
  reps = 0;
  interval = 1;                         // 次日再见
} else {
  reps += 1;
  interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(interval * easeFactor);
}
easeFactor = Math.max(1.3, easeFactor + 0.1 - (5 - quality) * 0.08);
nextReview = now + interval 天;           // 到期判定只认 interval / nextReview
```

- `difficulty` / `attention` 退出调度，仍保留为展示与推荐依据；`memTime` 只作展示量，不作为到期真相源。
- 旧状态无 `reps` 时按 `history.length` 推初值，`easeFactor` 缺省 `2.5`，`interval` 缺省按 `reps` 补为 `0 / 1 / 6`。

> **本条的生效状态（11-27 实测登记，别按"已全队确认"理解）**
>
> - **网页侧已落地**：PR #13 合并后 `src/kernel.js` 为真 SM-2 递推，冒烟 **A7 转绿**（14 项全过），`tests` 82 项全过。
> - **但本表顶部规则写着"动 SM-2 公式需全队确认"，而这次改动是经一人一条 PR 落地的**——所以这条现在是**已落地、待追认**，不是已裁决。终裁点在任务板 §五.1。
> - **OB 插件侧未对齐（实测，非推测）**：队友交付包 `method-world` 的 2,604,669 字节 bundle 里，`easeFactor` / `sm2` / `reps` / `nextSm2State` **全部零命中**，三值线性式的 `× 864` 痕迹仍在（8 处）。也就是说"唯一公式，不许两套并存"目前**只在网页侧成立**。
> - **`difficulty` / `attention` 退出调度这一句尚未生效**：它牵动三处——产品叙事里的"三值"、队友 OB 端的三值卡、以及 M6-4 自评校准（吃 `attention`）。**在终裁之前，这三处一律按"三值仍在用"处理，谁都不许照这句话删字段。**
> - **对外措辞未解锁**：`scripts/replay_check.mjs` 当前**诚实退出码 2**（"缺 `plugin/main.js`，TS 不能作为 Obsidian 运行时重放"）。在它以退出码 0 跑通之前，产品说明里"两端逐字段一致 / 同一套调度公式"这类句子**一律不得提交**。这条闸没有为绿而放宽，是它自己拦住的。

**信号**：append-only，NDJSON 每条**恰好 10 个字段**，顺序固定：

```
id, ts, date, methodId, action, questionId, conceptIds, result, metrics, source
```

- `id` = `sig-YYYYMMDD-NNNN`；`ts` 为唯一时间字段（ISO）；
- **`methodId` 必须能在 `DATA.methods` 的 id 集合里命中**（C-04 的硬判据，冒烟脚本会检查）；
- `metrics` = `{ masteryBefore, masteryAfter, memTime, nextReview, reps, easeFactor }`；
- `source` = `'web-demo'` | `'obsidian-plugin'`；
- 单写者：只有内核写学习状态。

**内核 API**（`src/kernel.js` 对外）：

```js
getUnit(id) -> unit                      // 含学习状态
isDue(unit) -> boolean
emit({ methodId, action, unitId, conceptIds, result, metricsBefore, quality }) -> signal
applyRecall(unit, score0to5) / applyContrast(unit, wrote) / applyFeynman(unit, gapText)
applyChunk(unit, tag) / applyAblate(unit, verdict)
save()                                   // 写 localStorage
```

---

## 三 · 五个模块 API（冻结后各写各的）

### M2 世界（`src/world.js`，世界与界面侧）

```js
buildWorld(data) -> void                 // 8 座殿堂 + 关系边
refreshWorld() -> void                   // 按 state 更新发光/顶灯/金环/三态
worldState() -> [ { building, avgMastery, glow, ring, lamp, dueCount } ]
```

只读 M5 的状态数值，**不写状态**。道路三态渲染读 `pathState()` 的输出。

### M3 相机与导览（`src/camera.js`，内核与导览侧）

```js
// 已有：相机状态 th / ph / rr，sailTo(unitId)
tour.start(mode) -> void      // mode: 'preset' | 'follow'（follow = 跟随 nextStop 链）
tour.stop() / tour.pause() / tour.resume() / tour.interrupt()
tour.onStop(cb)               // 每站结束回调，供对话窗接管
tour.context() -> { building, unitId, mastery, dueCount }   // 给 assistant 当上下文
```

### M6 学习与路径（`src/methods.js` / `src/path.js` / `src/assistant.js`，学习与路径侧）

```js
nextStop(currentUnitId, state, signals, links) -> { unitId, reason, basis }
// basis 必须是字段级依据，如 { rule:'due>mastery', dueCount:3, strength:2, difficulty:78 }
// 排序复用今日路线三级：到期 → 今天没练 → 掌握度低，再加薄弱判据（难度高而掌握低）

pathState() -> { visited: [edgeKey], recommended: edgeKey }   // 三态状态，供 world.js 渲染

dailyPlanAt({ currentUnitId?, state, signals, links, data?, units?, limit?, nowMs?, isDue? })
  -> { date, now, limit, dueCount, candidateDueCount, plannedCount, plannedDueCount, deferredCount, items }
// 今日计划复用 nextStopAt 排序；limit 默认 5，clamp 1–8；nextReview 兼容日期与 ISO 时间戳

calibrationAt(signals, history?)
  -> { sampleSize, eligibleCount, overestimatedCount, rate, percent, label, certain }
// 同单元高自评 4–5 后下次自评 ≤2 记为高估；无配对样本时 rate/percent = null

answer(question, state, signals, data, tourCtx) -> { text, cites: [unitId], certain: boolean }
// 零网络、零大模型；答不出时 certain=false 且 text 指向「数据与出处」面板，不编造
```

### M4 界面（`src/ui.js` + `ui.css`，世界与界面侧）

```js
refreshUI() / openBuilding(bid, unitId, methodId)
renderPlan()            // 今日路线，读 nextStop 结果
renderSources()         // 出处面板：显示 verified/partial/pending 计数与缺失字段
photo(w,h) -> PNG       // 复用 snap()
```

对话窗 UI 只消费 `answer()`，不含业务公式。

### 装配（`src/main.js`，构建与集成侧）

`window.inkkeep = { data, state, signals, units, world, links, due, open, go, snap, selftest }`

---

## 四 · mock（11-26 18:00 随本表一起给）

`scripts/fixtures/` 下七份，与正式数据同一 schema，任何模块拿到就能跑：

| 文件 | 场景 | 用途 |
|---|---|---|
| `empty.json` | 0 条内容 | 空数据降级、诚实空状态 |
| `single-hall.json` | 1 座殿堂 3 条 | 最小可运行 |
| `full-8halls.json` | 8 座 52 条 | 与线上一致 |
| `all-due.json` | 全部到期 | 今日路线排序、金环 |
| `none-due.json` | 全部未到期 | 到期分支的反例 |
| `low-mastery.json` | 掌握度普遍 <20 | 世界偏暗、推荐偏"没练" |
| `high-mastery.json` | 掌握度普遍 >80 | 世界全亮、推荐偏"到期" |

每份都带 `verification` / `strength`，所以 M4 的 partial 标注和 M6 的排序都能离线自测。

---

## 五 · 待确认（11-26 12:00 前）

1. **`pending` 第四档**是否采纳（我的意见：不补这一档，11-26 冻结就只能在"夸大"和"清空"里选一个）。
2. **lab ↔ method 映射表**（C-04，建议由内核与导览侧落到 `docs/contracts/lab-method-map.md`）：
   `recall-lab→recall`、`attention-lab→contrast`、`skill-loader→feynman`、`gnn-lab→chunk`、`dropout-lab→ablate`。
   这套映射是我按 `src/methods.js` 五个 emit 调用点与内核动词反推的，**需要内核与导览侧确认，不是我说了算**。
3. **降级阶梯 A / B**（任务板 §四）。
4. `nextStop` 与 `answer` 的返回结构是否够 M2/M4 用——这两个函数是学习与路径侧写、别人消费，**消费方现在就该提意见**，别等 11-28 集成日才发现字段不够。
