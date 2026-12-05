# Inkkeep 维护者接管说明

更新时间：2026-11-25

## 十秒入口

这是一个包含 Obsidian 插件和独立 Web 交付物的仓库。工程基线提供 `build_data.mjs`、`build_web.mjs`、共享 schema、发布检查和 Node 测试；Obsidian 插件本身仍没有本仓库内的 Obsidian 类型声明或独立编译配置。

- 插件入口：`plugin/main.ts`
- 学习内核入口：`plugin/learn-kernel/main.js`
- 方法注册表：`plugin/methods.json`
- Web 交付入口：`web/index.html`（由源码和数据生成）
- 历史独立原型：`prototype/index.html`、`prototype/roam.html`（不再新增功能）
- 数据质量与 fixture：`docs/data-quality.md`、`scripts/fixtures/`

## 运行与验证

插件源码需要在 Obsidian 的插件构建环境中编译；当前仓库没有编译配置。数据 fixture 和学习内核纯函数可以直接验证：

```text
node scripts/validate-data.mjs data/world-data.json
node scripts/validate-data.mjs scripts/fixtures/full-8halls.json
node scripts/test-learn-kernel.mjs
node --check plugin/learn-kernel/main.js
node scripts/smoke.mjs
node scripts/release/check.mjs
node tools/repo_scan.mjs
node --test "tests/**/*.test.js"
```

生成的 Web 交付物可以用静态服务器打开：

```text
python -m http.server 8000 --directory web
```

`web/index.html` 已内联 Three.js 和数据，发布检查会拒绝外部资源；历史 `prototype/roam.html` 仍从 jsDelivr 加载 Three.js。

## 控制流拓扑

```mermaid
graph TD
    subgraph UI[交互层]
        Main[plugin/main.ts]
        Roam[prototype/roam.html]
    end
    subgraph Core[业务层]
        SM2[SM-2 函数 sm2/isDue]
        Kernel[plugin/learn-kernel/main.js]
        Methods[plugin/methods.json]
    end
    subgraph Data[数据层]
        PluginData[Obsidian plugin data]
        Vault[Markdown frontmatter]
        Signals[学习总控台/signals.jsonl]
        Fixtures[scripts/fixtures/*.json]
    end
    Main --> SM2
    Main --> PluginData
    Kernel --> Vault
    Kernel --> Signals
    Methods --> Main
    Methods --> Kernel
    Fixtures --> validate[scripts/validate-data.mjs]
```

## 文件地图与修改边界

| 路径 | 职责 | 危险等级 | 修改建议 |
|---|---|---|---|
| `plugin/main.ts` | Obsidian 视图、命令、节点存取、SM-2 | 高 | 修改前先验证 `loadData/saveData` 数据键和视图行为 |
| `plugin/learn-kernel/main.js` | 信号归一化、调度、frontmatter 写回 | 极高 | 保持单写者原则；先跑 `scripts/test-learn-kernel.mjs` |
| `plugin/methods.json` | 方法注册表单一真相 | 高 | 不在其他文件复制方法 ID |
| `prototype/roam.html` | Three.js 独立原型 | 中 | CDN、内联脚本和窗口尺寸变化要单独验证 |
| `docs/data-quality.md` | 出处核对和 Demo 过滤规则 | 中 | 与正式 Schema 同步，不把 fixture 当生产数据 |
| `scripts/fixtures/` | 场景冒烟数据 | 低 | 必须使用 `data/state/signals/expect` 和正式世界数据 schema |

## 维护者接管交接单

- 模块职责：`plugin/learn-kernel/main.js` 将插件事件归一化为学习信号，更新内存调度状态，并由唯一写者回写题库 frontmatter。
- 核心入口：`LearnKernelPlugin.onload()`、`emit()`、`adapter()`、`rebuildIndex()`、`_flushWrites()`。
- 隐式依赖：Obsidian `app.vault`、`学习总控台/signals.jsonl`、题库路径前缀 `01知识题目`、frontmatter 字段 `掌握程度`、`难度系数`、`注意分数`、`记忆时间`。
- 高风险区域：`_flushWrites()` 维护用户手改和内核写回之间的边界；不要绕过该队列直接修改题库文件。
- 断点插桩：优先查看 `emit()` 生成的 signal、`KernelState.update()` 的 mastery/nextReview，以及 `_flushWrites()` 的 `curFm` 与 `lastKernelWrite`。
- 测试验证：`node scripts/test-learn-kernel.mjs`、`node --check plugin/learn-kernel/main.js`。

## 认知债自检三问

1. 能否说清一个 signal 从插件快照进入 `adapter()` 后，如何到达 `signals.jsonl` 和题库 frontmatter？
2. 如果两个动作同时写同一题目，`_writeQueue` 和 `_flushWrites()` 是否仍只保留最后一组待写字段？
3. 如果日期、掌握度或 fixture 顶层字段非法，验证脚本是否拒绝输入，而不是输出看似成功的统计？

## 尚未完成的事实

- 52 条基线已经生成入仓，但当前核对状态为 `pending`，不能当作人工核对完成。
- Web 构建、发布检查和 Node 测试已在仓库内提供；Obsidian 插件编译仍依赖外部 Obsidian 开发环境。
- 历史原型的 Three.js 依赖仍是外部 CDN；正式入口是内联依赖的 `web/index.html`。
