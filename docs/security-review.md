# Inkkeep 安全审查

审查日期：2026-11-25
范围：`plugin/`、`prototype/`、`scripts/`

## 结论

未发现凭证硬编码、`eval`、`new Function`、`document.write`、开放重定向或不受校验的 `postMessage`。插件 UI 主要使用 `textContent` 和显式 DOM 创建。仓库仍有两个需要在发布前处理的边界：原型依赖外部 CDN，且仓库没有构建锁定、CI 或可检查的运行时安全头。

## 中等风险

### SEC-001：原型依赖无完整性校验的外部 CDN

- 位置：`prototype/roam.html` 的 Three.js import map。
- 证据：页面从 `https://cdn.jsdelivr.net` 加载 `three.module.js`，仓库没有 SRI 或本地副本。
- 影响：网络不可用时原型无法启动；CDN 资源变化会改变运行代码。
- 当前处理：保留现状并在 `docs/ONBOARDING.md` 明确标记，避免误称为断网 Demo。
- 后续修复：发布前固定 Three.js 版本并自托管，或补充经过核验的 SRI 与联网依赖说明。

## 低风险与验证边界

### SEC-002：仓库没有依赖锁定和 CI

仓库没有 `package.json`、锁文件、`tsconfig.json` 或 CI 工作流，因此无法在本仓库内验证 npm 依赖审计、TypeScript 编译和可复现构建。该问题是工程可复现性风险，不等同于已发现的远程漏洞。

### SEC-003：安全头不在仓库可见范围

`prototype/index.html` 和 `prototype/roam.html` 没有 CSP。由于页面可能部署到静态托管，最终 CSP、`frame-ancestors` 等安全头需要在托管层核验；不能仅凭仓库文件声称已启用。

## 已完成的低风险修复

- 将原型中用于清空卡片的 `innerHTML` 改为逐节点移除，减少危险 DOM sink。
- 增加原型窗口 resize 处理，避免相机比例和渲染尺寸失配。
- 修复学习内核的非法日期回退、数值边界和 `lastKernelWrite` 键名不一致问题。

## 未发现项

未发现 token、密码、Cookie、私钥、动态代码执行、任意 URL 跳转、跨窗口消息处理或明显的外部输入 HTML 注入路径。该结论只覆盖当前仓库静态代码，不能替代部署环境扫描。
