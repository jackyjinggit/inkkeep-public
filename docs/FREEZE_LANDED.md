# 接口冻结 1.0 · 落地说明与各方下一步

状态：**已冻结**（2026-11-26 18:00 生效）。当前仓库基线 `main = 575bd57`；飞书协件 v0.9 仍写 `a731d84/42ca71e`，落后 PR #6，需下一版同步。
适用范围：本仓五个模块的并行开发。与本文件冲突的旧表述（含团队协件里 11-25 版本的分支现状段）以本文件为准。

---

## 一 · 合并发生了什么

| 序 | 分支 | 内容 | 结果 |
|---|---|---|---|
| PR #1 | `feat/eng-freeze-kit` | 模块拆分、three.js 构建期内联、接口冻结表、七份 fixture、四道闸、端到端 selftest | 已合 → `14bd2f8` |
| PR #2 | `feat/cy-learning-path` | `src/path.js`、`src/assistant.js`、五法 methodId 收口、release 脚本、4 个测试文件 | 已合 → `0524be2` |
| PR #3 | `docs/freeze-1.0-landed` | 全仓 repo-scan、两处本机路径脱敏、冻结落地说明 | 已合 → `0ddb8b3` |
| PR #4 | `it/cy-layer2-on-main` | 数据导入导出、备份恢复、路径配置、助手对话窗、bundle/rollback、共享 `data-schema.mjs`、T12/T13 | 已合 → `a731d84` |
| PR #5 | `docs/deploy-cloudbase` | CloudBase 上线记录、重发流程、Git Bash 路径改写坑、线上验收表 | 已合 → `42ca71e` |
| PR #6 | `it/deploy-gates` | `tools/verify_live.mjs` 线上交付物校验闸、部署环境钉仓 | 已合 → `575bd57` |

**C-04 随之收口**：五个 emit 调用点的 `methodId` 全部命中 `DATA.methods` 注册表，`scripts/smoke.mjs` 的 A5 与页面内 `selftest()` 的 T4 由红转绿。

## 二 · 合并时实测的判据（可自行复现）

```
node build_data.mjs && node build_web.mjs      # 通过，产物 991.2 KB
node scripts/smoke.mjs                         # A1–A13 全绿（A5 已绿）
node --test tests/*.test.js                   # 71 项全过
node scripts/release/check.mjs --json         # 26 文件 / 0 findings / 0 errors
node tools/verify_split.mjs                    # 拆分未改变行为
node tools/repo_scan.mjs                       # 新命中 0；14 类存量债 + legacy 白名单掩盖项，推公开仓库前人工复核
node tools/verify_live.mjs --record            # 线上产物与本地构建内容等价，基线已记录
# 浏览器控制台
window.inkkeep.selftest()                      # 12 pass / 0 fail / 1 skip（T10 导览待交付）
```

两条交叉核对，防"本地绿、线上红"：

- 本地测试用的合并树与 GitHub 上 `origin/main^{tree}` **逐哈希相同**——上面这些绿是主干的真实状态。
- 首次合并时已提交的 `web/index.html` 与当时重构建产物逐字节相同；D5（`generatedAt` 写墙上时钟）已修复，当前数据时间跟随 `data/raw/provenance.json`，fixture 跟随数据 `generatedAt`，跨时间重建可逐字节复现。线上验收仍保留 `tools/verify_live.mjs` 的“内容等价 + sha256 基线”两态判据，见 `docs/DEPLOY.md`。

**一个坑**：`node --test tests`（目录形式）在 Node 24 上会把目录本身当测试文件、必红。用 `node --test "tests/**/*.test.js"`。

## 三 · 冻结后的改动规则

1. **模块内部**：落地人自己改，不用问。
2. **单模块对外接口**：接口双方确认（写方 + 一个主要消费方）。
3. **跨模块接口 / 信号 10 字段 / SM-2 调度公式**：全队确认。

生成物（`web/index.html`、`src/three.bundle.js`）冲突一律重新构建，**不许手工合并**。`prototype/` 已停止新增，交付物唯一出口是 `web/index.html`。

## 四 · 各方下一步（不互相等）

| 侧 | 现在能独立做 | 契约位置 |
|---|---|---|
| 世界与界面 | 建筑发光/顶灯/金环/三态道路渲染；`partial` 与 `pending` 的页面标注；拍照与列表降级 | 冻结表 §3 M2 / M4 |
| 内核与导览 | `tour.start/stop/pause/resume/interrupt/onStop/context`（C-13）——selftest 唯一的 skip 就是它，11-28 端到端要绿必须交付 | §3 M3 |
| 学习与路径 | 在 main 上迭代 `nextStop()` / `answer()`；`pathState()` 已可被世界侧只读消费 | §3 M6 |
| 数据与核对 | 52 条人工核对表可离线审阅；数据侧 GitHub push 权限已开通，M1-2/M1-3 可直接开 PR；`verification` 四档对象形状已在 main，`pending` 档 `checkedAt` 允许 null | §1.1 |
| 构建与集成 | 公网 URL 已上线；按 `docs/DEPLOY.md` 重发并用 `tools/verify_live.mjs` 复核；11-28 端到端闸 | §四 mock / `docs/DEPLOY.md` |

## 五 · mock 已就位

`scripts/fixtures/` 七份场景与线上同 schema：`empty` / `single-hall` / `full-8halls` / `all-due` / `none-due` / `low-mastery` / `high-mastery`，每份带 `verification` 与 `links[].strength`。任何模块拿到 main 就能离线自测，不需要真实学习记录，也不需要等别人的接口就绪。生成器是 `scripts/make_fixtures.mjs`——**改场景改生成器，不要手改生成的 json**。

## 六 · 仍未收口的事（别当成已完成）

1. **公网地址已上线**（2026-11-26 20:35，CloudBase）。提交件是纯静态单文件，无后端、无凭证、不消耗接口额度；重发与线上复核见 `docs/DEPLOY.md`，部署不再列为阻塞。
2. **插件侧同义重放未确认**：`result` 新增字段（`selfScore` 与 `selfRating` 并存等）能否被插件内核读回，需内核侧点头，否则 L1-GY-01"同一信号两端结果一致"这条验收会挂。
3. **导览（C-13）未实现**：selftest T10 目前是预期内的 skip，11-28 端到端必须转绿。
4. **对外材料里"逐字段一致"的措辞暂缓提交**：等第 2 条确认后再放开。
5. **飞书 v0.9 基线落后**：协件仍写 `a731d84/42ca71e`，仓库实际已到 `575bd57`（PR #6）；下一版需同步，避免按旧基线重复排期。
6. **公开仓库前的存量债与扫描器盲区**：repo-scan 新命中为 0，但仍有 14 类实名与内部用语待处置；`docs/TASKS.md` 被整体列入 legacy，新增实名也会被归入存量。推公开仓库前必须人工复核并修扫描器，不能只信“新命中 0”。
