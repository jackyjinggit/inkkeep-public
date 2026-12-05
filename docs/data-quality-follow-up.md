# 数据质量分支后续收敛事项

更新时间：2026-11-26

## 当前结论

`feat/huanghaichen-data-quality` 已完成数据质量规则、fixture 校验、学习内核边界修复、`plugin/main.ts` 防御性修复和原型页 smoke test，并已在本轮 rebase 到最新 `origin/main` 后继续收敛。

本轮已按冻结后的工程基线完成 validator、fixture 和生成产物迁移；剩余事项以插件 review 和最终浏览器验收为准。

## GitHub 分支现状

截至本次核对：

- `main`：以本轮抓取的 `origin/main` 为准
- `feat/huanghaichen-data-quality`：本轮 rebase 后的当前提交

工程基线已经合入 `origin/main`，本轮直接以该基线完成 rebase。

## 需要收敛的内容

### 1. 支持 `pending` 核对状态（已定稿）

旧 validator 只允许：

```text
verified / partial / unverified
```

冻结后的 validator 已允许工程基线的 52 条 `pending` 数据通过结构校验，例如：

```json
{
  "status": "pending",
  "checkedBy": null,
  "evidence": []
}
```

`checkedAt` 对 `pending` 允许为 `null`，这是冻结 schema 的明确规则。

### 2. 迁移 fixture 形状（本轮执行）

旧分支使用：

```text
scripts/fixtures/data/*.json
records[]
```

工程基线使用：

```text
scripts/fixtures/*.json
data/state/signals/expect
buildings[].items[]
```

本轮已迁移并重新生成 8 座建筑、52 条基线和 7 个场景 fixture，并按最终注册表统一 method ID。不能继续把 `memory-gate-lab` 等旧 lab 名称当作新五法 ID。

最终实现直接复用 `scripts/release/data-schema.mjs` 的对象形状，不再保留字符串形式的中间 schema。

### 3. 对 `plugin/main.ts` 做协作 review

复习边界的 interval、easeFactor、lastReviewed 防御性处理已经存在，但需要广源 review，确认插件侧数值口径没有与新工程内核重复或冲突。

### 4. 停止扩展 `prototype/`

协作反馈要求后续交付入口统一为生成的 `web/index.html`，新功能进入 `src/`。`web/index.html`、`src/three.bundle.js` 和 `scripts/fixtures/*` 属于生成物或受构建流程管理的文件，冲突时应重新生成，不能手工合并产物。

## 建议执行顺序

1. 请广源 review `plugin/main.ts` 的插件侧复习数值口径。
2. 重新生成数据和网页产物：

   ```text
   node build_data.mjs
   node build_web.mjs
   ```

3. 运行完整 smoke：

   ```text
   node scripts/smoke.mjs
   ```

4. 按群内验收口径运行：

   ```js
   window.inkkeep.selftest()
   ```

目标是 0 失败，特别关注 T4（methodId 命中注册表）和 T10（导览）。

## 当前不要做的事

- 不要直接修改 `main`。
- 不要在两个基础分支尚未确认前盲目 rebase。
- 不要手工编辑生成的 `web/index.html` 或 `src/three.bundle.js`。
- 不要继续往 `prototype/` 增加新的 demo。
- 不要创建或合并 PR，除非收到明确授权。

## 来源与证据边界

- 协作要求来源：`群发_分支配合_2026-11-25.md`。
- GitHub 分支和文件形状已通过仓库只读 API 核对。
- 分支是否已经由维护者合并或冻结，不能仅凭分支存在推断。
