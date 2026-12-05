# 插件侧 lab 方法 → 网页五法映射

> 机器真源：本文末尾的 `json` 代码块。`scripts/release/check.mjs` 直接解析该块，不再维护第二份映射。
> 上游注册表：`plugin/methods.json`。只取方法元数据，不复制插件 bundle、笔记、截图或任何本机绝对路径。

## 映射表

| lab id | layer | 映射 methodId | 关系 | 说明 |
|---|---|---|---|---|
| `memory-gate-lab` | memory | `recall` | 主对应 + 排期 | 三门门控本质是“回忆—反馈—排期”；排期由内核负责，不新增第六法。 |
| `gnn-lab` | memory | `chunk` | 类比 | 邻居消息传播对应知识点连成组块/知识网络。 |
| `dropout-lab` | train | `ablate` | 主对应 | 抽掉条件后判断方法是否仍成立，与变式消融同构。 |
| `training-lab` | train | — | 无单一对应 | 训练/验证/测试划分与监督模式，是编排层不是学习动作。 |
| `skill-loader` | retrieve | — | 无单一对应 | 注册表索引与按需加载，是检索层不是学习动作。 |
| `pretrain-lab` | train | — | 无单一对应 | 打地基/上真题的比例与过拟合控制，是编排策略。 |
| `attention-lab` | diagnose | `contrast` | 类比 | Q/K/V 三层复盘对应多视角对照与瓶颈定位。 |
| `gan-arena` | diagnose | `contrast` | 类比 | 对抗出题/判别对应观点对照与反例检验。 |
| `three-values` | memory | — | 无单一对应 | 掌握/难度/注意三值卡是调度与展示，不是五法动作。 |
| `yolo-lab` | diagnose | — | 无单一对应 | 解题架构与三头输出，是编排/输出结构。 |
| `cloze-space` | retrieve | `recall` | 主对应 | 遮住—揭晓的全局填空就是主动回忆。 |

## 真实差异

- 网页五法中的 **`feynman`（费曼讲授）在插件侧 11 个 lab 方法中没有对应物**。这是插件侧的能力空位，不是网页侧需要删除的功能；网页侧保留 `feynman`，作为可补给插件侧的差异化方法。
- `memory-gate-lab` 与 `three-values` 都涉及“排期”，但排期属于内核调度，不强行映射成第五/第六种学习方法。

## 入库边界

- 上游 `theory.bookPath` 等本机绝对路径字段已剔除；本文只保留 `id/layer/映射关系/说明`。
- 插件 bundle、私人 vault、第三方资料、真实凭证均不入库。
- 若上游新增 lab id，必须先更新本文 JSON 块；`release/check` 会对未覆盖的 lab id 非零退出。

```json
{
  "schemaVersion": 1,
  "source": "plugin/methods.json",
  "mappings": [
    { "labId": "memory-gate-lab", "layer": "memory", "methodIds": ["recall"], "relation": "primary-plus-schedule", "note": "三门门控对应主动回忆；排期由内核负责。" },
    { "labId": "gnn-lab", "layer": "memory", "methodIds": ["chunk"], "relation": "analogy", "note": "邻居消息传播对应组块与知识网络。" },
    { "labId": "dropout-lab", "layer": "train", "methodIds": ["ablate"], "relation": "primary", "note": "抽掉条件后判断方法是否仍成立。" },
    { "labId": "training-lab", "layer": "train", "methodIds": [], "relation": "none", "note": "训练设置与数据划分，属编排层。" },
    { "labId": "skill-loader", "layer": "retrieve", "methodIds": [], "relation": "none", "note": "注册表索引与按需加载，属检索层。" },
    { "labId": "pretrain-lab", "layer": "train", "methodIds": [], "relation": "none", "note": "预训练/微调比例，属编排策略。" },
    { "labId": "attention-lab", "layer": "diagnose", "methodIds": ["contrast"], "relation": "analogy", "note": "Q/K/V 复盘对应多视角对照。" },
    { "labId": "gan-arena", "layer": "diagnose", "methodIds": ["contrast"], "relation": "analogy", "note": "对抗出题与判别对应反例检验。" },
    { "labId": "three-values", "layer": "memory", "methodIds": [], "relation": "none", "note": "三值卡属调度与展示，不是五法动作。" },
    { "labId": "yolo-lab", "layer": "diagnose", "methodIds": [], "relation": "none", "note": "解题架构与三头输出，属编排层。" },
    { "labId": "cloze-space", "layer": "retrieve", "methodIds": ["recall"], "relation": "primary", "note": "全局填空对应主动回忆。" }
  ],
  "unmappedMethods": ["feynman"]
}
```
