# 数据质量与出处核对规范

状态：接口冻结 1.0（2026-11-26）

正式数据源是 `data/world-data.json`，条目位于 `buildings[].items[]`。fixture 位于 `scripts/fixtures/*.json`，其 `data` 字段使用同一世界数据结构。生产数据和 fixture 都由 `scripts/release/data-schema.mjs` 校验，避免出现多套状态规则。

## 1. 核对状态

每条记录的 `verification` 使用对象形状：

```json
{
  "status": "pending|verified|partial|unverified",
  "checkedAt": null,
  "checkedBy": null,
  "evidence": [],
  "missingFields": [],
  "reason": null
}
```

规则如下：

- `pending`：允许 `checkedAt: null`、`checkedBy: null`、`evidence: []`，页面显示“待核对”，可进入 Demo。
- `verified`：`checkedAt` 必须是有效 ISO 日期，`checkedBy` 使用角色名且非空，`evidence` 至少一项，`missingFields` 必须为空。
- `partial`：同样要求有效日期、核对角色和证据，并且 `missingFields` 必须非空；页面显示缺失字段。
- `unverified`：必须填写非空 `checkedBy` 和 `reason`，不得进入生产 Demo。

未核对数据只能标为 `pending`，不能伪造已核对率，也不能因为尚未核对而删除基线记录。

## 2. 数据覆盖要求

任何校验器都必须真正遍历 `buildings[].items[]`，并拒绝空跑：

```text
实际读取条数 == stats.items == verified + partial + pending + unverified
```

生产数据的实际条数必须大于 0。`empty.json` 是唯一允许 0 条的空状态 fixture。

`methodId` 与方法注册表使用冻结的五法 ID：

```text
recall / contrast / feynman / chunk / ablate
```

不要把旧的 `memory-gate-lab`、`gnn-lab` 等 lab 名称写回新数据。

## 3. Fixture 规则

fixture 顶层结构为：

```text
name / note / data / state / signals / expect
```

生成命令：

```text
node scripts/make_fixtures.mjs
```

场景文件：

```text
empty.json
single-hall.json
full-8halls.json
all-due.json
none-due.json
low-mastery.json
high-mastery.json
```

生成后的 JSON 不手工编辑；修改场景时修改 `scripts/make_fixtures.mjs` 后重新生成。

## 4. 校验命令

```text
node scripts/validate-data.mjs data/world-data.json
node scripts/validate-data.mjs scripts/fixtures/full-8halls.json
node scripts/smoke.mjs
```

`validate-data.mjs` 直接复用 `scripts/release/data-schema.mjs`，并额外检查记录覆盖数、fixture 期望条数和建筑数。

## 5. 证据边界

fixture 的 `pending`、`verified` 等状态只表示结构和场景约束，不代表知乎出处已经人工核对。正式数据的出处、动态字段和核对角色必须保留可追溯证据；当前 52 条基线仍应如实显示 `pending`，不能把 fixture 统计描述成知乎全量核对率。
