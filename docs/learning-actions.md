# 学习动作、助手与路径接口说明

> 适用范围：v0.7 单文件网页的五法动作、规则型学习助手、学习路径推荐与静态发布检查。  
> 本文只冻结模块边界和信号契约，不复制共享内核公式，也不新增素材授权结论。资产来源与授权状态以 [docs/ASSETS.md](./ASSETS.md) 为准。

## 1. 五法动作 ID

canonical `methodId` 严格为以下五个，与 `data/world-data.json` 的 `methods` 和 `src/methods.js` 的调用点一致：

| 动作 ID | 页面含义 | kernel 入口 |
|---|---|---|
| `recall` | 主动回忆 | `applyRecall` |
| `contrast` | 观点对照 | `applyContrast` |
| `feynman` | 费曼输出 | `applyFeynman` |
| `chunk` | 组块化 | `applyChunk` |
| `ablate` | 变式消融 | `applyAblate` |

旧插件 lab ID 不进入信号。v0.7 方法卡已直接使用 canonical ID；若未来接入旧插件，必须由调用方提供显式 `labMethodMap`，不得猜测或模糊匹配。

`signal.action` 是这次动作的子行为，不是方法 ID。未传时默认为 `review`；可传 `diagnose`、`plan`、`memory`、`ablate` 等调用方语义。

## 2. 五法输入输出边界

| 方法 | `payload` / UI 输入 | `result` 验收字段 |
|---|---|---|
| `recall` | 0–5 自评、回忆尝试 | `selfScore`、`selfRating`、`correct`、`wroteAttempt` |
| `contrast` | 分歧文本、对照依据 | `differenceText`、`pairEvidence`、`wroteContrast`、`hasDifference`、`perspectives` |
| `feynman` | 解释文本、卡点 | `explanation`、`stuckAt`、`gap`、`gaps`、`hasGap`、`explained` |
| `chunk` | 组块名 | `chunk`、`chunkName`、`itemIds` |
| `ablate` | 前提与判定 | `premise`、`verdict`、`stillValid`、`correct` |

`payload` 与 `result` 的详细字段由共享内核冻结；上表只约束方法卡、助手和验收已经依赖的字段。调用方应在 kernel 成功后提交返回的 `unitState` 和 `signal`。

## 3. 信号 10 字段

字段顺序以 `src/kernel.js` 为准，任何信号都必须恰好包含以下十个字段：

| 字段 | 类型 | 语义 |
|---|---|---|
| `id` | `string` | append-only 信号 ID；序号重启后不得回退 |
| `ts` | `string` | 唯一时间字段，ISO 8601 |
| `date` | `string` | `YYYY-MM-DD`，由 `ts` 派生并保持一致 |
| `methodId` | `string` | 五个 canonical 动作 ID 之一 |
| `action` | `string` | 子行为，默认 `review` |
| `questionId` | `string \| number \| null` | 题目、笔记或学习单元标识 |
| `conceptIds` | `string[]` | 涉及的知识点 ID |
| `result` | `object` | 动作结果；不把临时 UI 状态混入 |
| `metrics` | `object` | 掌握度前后、记忆时间、下次复习等度量 |
| `source` | `string` | 来源；网页为 `web-demo`，插件应显式标注 |

约束：

1. `ts` 是唯一时间字段，不得额外增加第十一个字段。
2. 导出 NDJSON 前逐条校验，不能把包含 `undefined`、函数或循环引用的对象直接序列化。
3. 同一次动作只提交一条信号；状态写回与信号追加的失败都要向调用层显式报告。
4. `methodId` 必须命中 `DATA.methods`，`scripts/smoke.mjs` 的 A5 闸会拒绝越界 ID。

## 4. `path` 接口

浏览器全局名为 `InkkeepPath`，Node/CommonJS 可直接导入 `src/path.js`。

```ts
nextStop(currentUnitId, state, signals, links, deps?) -> recommendation
nextStopAt(currentUnitId, state, signals, links, nowMs, deps?) -> recommendation
recommendChain(currentUnitId, state, signals, links, limit?, deps?) -> string[]
recommendChainAt(currentUnitId, state, signals, links, nowMs, limit?, deps?) -> string[]
dailyPlan(input?) -> { date, now, limit, dueCount, candidateDueCount, plannedCount, plannedDueCount, deferredCount, items }
dailyPlanAt(input) -> 同上（nowMs 由调用方注入）
calibration(signals, history?) -> { sampleSize, eligibleCount, overestimatedCount, rate, percent, label, certain }
calibrationAt(signals, history?) -> 同上
roadStates({ currentUnitId, state, signals, links, data, units?, recommendation? }) -> road[]
pathState(input?) -> { visited: string[], recommended: string|null, roads: road[] }
```

- `state` 是 `Record<unitId, UnitState>`；`signals` 是合法信号数组；`links` 使用 `building:<id>` 作为端点。
- 推荐依据：到期 → 今天没练 → 掌握度低；同档再比较薄弱度、边强度、ID。
- `recommendation` 包含 `unitId`、`reason`、`basis`；无候选时 `unitId` 为 `null`。
- 道路状态只有 `walked`、`unwalked`、`recommended` 三种，分别对应走过亮路、未走灰路、推荐金路。
- `recommended` 优先于 `walked`；`strength` 缺失或非法按 0 处理，并在 `basis.edgeStrengthMissing` 标明。
- `dailyPlanAt` 复用 `nextStopAt` 排序，默认最多 5 站（clamp 1–8），返回到期数、计划数与延后数；`nextReview` 兼容日期与 ISO 时间戳。
- `calibrationAt` 只配对同一单元的下一次自评：高自评 4–5 后下次 ≤2 记为高估；没有配对样本时 `rate/percent = null`，不编造 0%。
- 路径模块不访问网络、DOM 或存储。

## 5. `assistant` 接口

浏览器全局名为 `InkkeepAssistant`，Node/CommonJS 可直接导入 `src/assistant.js`。

```ts
detectIntent(question) -> "review_today" | "darkest_hall" | "last_self_assessment" | "viewpoint_conflict" | "calibration" | "unknown"
answer(question, state, signals, data, tourCtx?, deps?) -> { text, cites, certain }
answerAt(question, state, signals, data, nowMs, deps?) -> { text, cites, certain }
appendMessage(history, role, text, atMs?) -> newHistory
```

- 助手只读传入数据，零网络、零大模型、零存储读写。
- `cites` 只保留真实存在的 unit ID，不能引用不存在的数据单元。
- 未知问题返回固定降级话术，`certain: false`，不编造。
- `appendMessage` 返回新数组，最多保留 100 条；它不负责持久化。
- localStorage 由调用层负责，建议 key 为 `inkkeep.assistant.history.v1`；损坏、配额和隐私模式失败都要显式降级。
- 页面右上角「学习助手」是对话入口，只消费 `answer()`；快捷问题覆盖今日复习、最暗殿堂、最近自评、观点冲突与自评校准。对话历史最多 100 条，存储不可用时保留在内存中并提示。

## 6. 发布 dry-run

发布检查只读，不修改文件，不访问网络。

```bash
node scripts/release/check.mjs
node scripts/release/check.mjs --root . --json
node scripts/release/publish.mjs --target cloudflare
node scripts/release/publish.mjs --target github-pages
node scripts/release/publish.mjs --target gitee-pages
```

默认检查：单文件产物、数据 schema、五法注册表、出处字段、边强度、源码边界、凭证、绝对路径和外部资源。`data:` 与相对路径允许；必需文件路径通过 `path.resolve + path.relative` 限制在根目录内。

真实执行必须同时满足：

```bash
ALLOW_RELEASE=1 node scripts/release/publish.mjs --target cloudflare --execute
```

目标平台凭证只从环境变量读取，不得写进源码或命令行：

| 目标 | 执行门所需环境变量 | 说明 |
|---|---|---|
| `cloudflare` | `CLOUDFLARE_API_TOKEN` | 可用 `CLOUDFLARE_PROJECT_NAME` 覆盖项目名 |
| `github-pages` | `GH_TOKEN` 或 `GITHUB_TOKEN` | 本机仍需具备对应仓库发布权限 |
| `gitee-pages` | `GITEE_TOKEN`、`GITEE_REPOSITORY` | 仓库地址通过环境变量提供 |

CloudBase 公网 Demo 已于 2026-11-26 20:35 上线；发布脚本仍保留 dry-run 与执行门，真实重发与线上复核按 [docs/DEPLOY.md](./DEPLOY.md) 执行。

### 6.1 不可变 bundle 与回滚

```bash
node scripts/release/bundle.mjs --out dist/release/<id> --version <版本> --commit <sha>
node scripts/release/rollback.mjs --bundle dist/release/<id> --target cloudflare
```

- bundle 只复制允许清单内的源码、数据、文档与发布脚本，并生成逐文件 SHA-256 的 `release-manifest.json`。
- 回滚先验证清单与哈希，再走普通发布门；bundle 被篡改、缺件或路径逃逸会直接拒绝。
- 默认均为 dry-run；真实回滚仍需 `--execute`、`ALLOW_RELEASE=1` 和目标平台凭证。

## 7. 第二层：本地数据与路径配置

### 7.1 数据导入导出

浏览器全局 `InkkeepDataPort`，Node/CommonJS 可直接导入 `src/data-port.js`。

```ts
collectLocalData(storage) -> dataset
serializeExport(dataset) -> string
parseImport(text) -> dataset
planImport(current, incoming, mode?) -> { data, summary }
writeLocalData(storage, dataset) -> dataset
backupLocalData(storage) -> dataset
restoreBackup(storage) -> dataset
```

- 导出格式：`{ schemaVersion:1, app:"inkkeep", exportedAt, state, signals, assistantHistory, pathConfig }`。
- 导入模式：`merge` 保留现有并覆盖同 ID；`replace` 完全替换。
- 导入前自动备份；信号必须恰好 10 字段、`methodId` 合法、`ts/date` 一致；危险键与损坏 JSON 会被拒绝。
- 纯逻辑模块只操作注入的 storage，不直接访问浏览器存储、DOM 或网络。

### 7.2 路径配置

浏览器全局 `InkkeepPathConfig`，Node/CommonJS 可直接导入 `src/path-config.js`。

```ts
normalizeConfig(raw, data) -> config
filterUnits(units, config, state, nowMs) -> units
recommendWithConfig({ currentUnitId, state, signals, links, data, units, config, nowMs, path }) -> { chain, config, filteredCount, totalCount }
loadConfig(storage, data) -> config
saveConfig(storage, config, data) -> config
describeConfig(config, data) -> string
```

- 配置项：`limit`（1–8）、`focusBuilding`、`includePracticedToday`、`excludeMethods`。
- 配置只过滤候选与限制站数，排序仍复用 `InkkeepPath`，不复制公式。
- UI 入口为页面右上角「学习数据」；导入导出、备份恢复、路径配置与配置化路线都在同一面板。

## 8. 验收清单

- [x] 五个 canonical ID 与 `DATA.methods` 一致，方法卡无 lab ID 越界。
- [x] 五法调用唯一内核 `apply*`，不复制公式。
- [x] 每次动作产生恰好 10 字段信号，`methodId` 正确。
- [x] 助手只读本机状态，未知问题明确降级，`cites` 不越界。
- [x] 路径推荐来自当前数据，道路三态可由数据核验，无候选不写死。
- [x] `path` / `assistant` 纯逻辑模块无网络、无存储读写。
- [x] `node --test tests/path.test.js tests/assistant.test.js tests/methods.test.js tests/release.test.js` 通过。
- [x] 数据导入导出支持 merge/replace、备份恢复、严格信号与危险键校验。
- [x] 路径配置支持站数、殿堂、今天已练与方法排除，排序仍复用 path 模块。
- [x] `node --test tests/data-port.test.js tests/path-config.test.js tests/release-bundle.test.js` 通过。
- [x] `node build_web.mjs && node scripts/smoke.mjs` 的 13 项闸全绿。
- [x] `scripts/release/check.mjs` 与 smoke 共用 `scripts/release/data-schema.mjs`，统一校验 `verification` 对象四档与 7 份 fixture。
- [x] `window.inkkeep` 暴露 `dataPort/pathConfig/assistant/assistantUI/layer2`；`inkkeep.selftest()` 的 T12/T13 覆盖第二层数据往返、路径配置、助手契约与面板挂载。
- [x] 真实浏览器 GUI 验证五法动作、信号写回、掌握度与亮度更新、第二层配置/路线/导入导出/备份恢复、助手对话；控制台零错误。
- [x] 文件选择导入通过 `DataTransfer + File` 在真实浏览器事件链中验证，导入前备份与恢复均成功。
- [x] M6-1b 方法卡把费曼卡点与对照分歧结构化写入 `result`，供内核侧 M6-1a 消费。
- [x] M6-3a `dailyPlanAt` 支持每日负载上限、今日计划、到期统计与时间戳 `nextReview`。
- [x] M6-4 `calibrationAt` 与助手校准意图可用；样本不足时明确降级。
- [x] K-1 网页侧调度已收敛为真 SM-2 递推；`metrics` 增加 `reps/easeFactor`，T14/T15 与 A7 双端常量对齐闸通过。
- [x] 真实部署 URL 已上线（CloudBase，2026-11-26 20:35）；重发流程与线上复核见 `docs/DEPLOY.md`。

## 9. 非目标

- 不接入后端、大模型或任何运行时网络请求。
- 不在前端复制内核公式，不自行计算掌握度、到期日或亮度。
- 不把浏览器持久化实现塞进纯逻辑模块；`data-port` / `path-config` 只接受注入 storage。
- 不自动发布、不自动回滚、不管理部署凭证；回滚必须经过 bundle 校验与执行门。
- 不新增或扩大素材授权表述，不引入书稿原文、痛点表、他人未授权导出。
