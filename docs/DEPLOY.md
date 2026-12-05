# 部署与公网地址（CloudBase 静态托管）

首次上线：2026-11-26 20:35 · 执行人：仓库所有者（控制台与环境）+ 构建与集成侧（CLI 与校验）

**公网地址（必交项第一条）**：

```
https://naughty-chicken-d3ftih1x13c58251-1459612981.tcloudbaseapp.com/
```

评委点开就是页面本身：无后端、无数据库、无登录墙、不消耗任何知乎接口额度。学习状态写访问者自己的浏览器 localStorage，因此**每个人的操作互不影响**，也不需要评委配置任何东西。

---

## 一 · 为什么是 CloudBase

官方 FAQ 原文对「我需要自己部署服务吗？」的回答是**「需要」**，并给出推荐：架构复杂走云主机；**常规项目推荐 CloudBase 等一站式部署平台**。我们提交件是纯静态站点（页面及同源 GLB），属于最轻的一档，因此选 CloudBase 静态托管（国内站，体验版环境，2027-05-26 到期）。

知乎 AiWorks 那条按原文只覆盖「前端 + Node 后端全栈、不含数据库写入」的项目，且入口偏展示性质，未验证能否上传自有静态产物——不作为本项目的部署通道。

## 二 · 重新部署（改完代码后照这六步）

```bash
# 1) 在 main 上重新构建（生成物不手工改）
node build_data.mjs && node build_web.mjs
node scripts/smoke.mjs          # 必须 A1–A22 全绿再发

# 2) 浏览器真机验收：无头 Chrome 跑 19 项 selftest、截图并落 JSON 回执
node tools/verify_browser.mjs   # 必须 19 pass / 0 fail / 0 skip / restored=true，退出码 0

# 3) 上传到静态托管根目录（环境用 -e 钉死，别依赖个人机器的全局默认环境）
MSYS_NO_PATHCONV=1 tcb hosting deploy web / \
  -e naughty-chicken-d3ftih1x13c58251 --verify

# 4) 发布脚本的等价 dry-run（默认 target 已是 cloudbase）
node scripts/release/publish.mjs --target cloudbase --dry-run

# 5) 线上校验闸：入口件与全部同源子资源都必须逐字节对齐（这一步不能省，见 §三）
node tools/verify_assets.mjs --record
node tools/verify_live.mjs --record

# 6) 只有第 5 步两条命令都退出码 0 才算发完：板子打勾 + 群里报「卡号 + 判据 + 数值」
```

`tools/verify_browser.mjs` 是唯一允许引用“本地构建产物 selftest N pass”的通道：它自己启动本地 HTTP 服务与无头 Chrome、打开 `web/index.html`、执行 `window.inkkeep.selftest()`、核对 `total=19 / pass=19 / fail=0 / skip=0 / restored=true`，并检查控制台错误、页面异常、第三方请求、失败请求以及清单内同源子资源是否全部成功加载。截图和 JSON 回执落在 `screenshots/selftest-*.png|json`；脚本退出码可信，不再由人肉看控制台后转述。线上件仍由 `tools/verify_live.mjs` 与 `tools/verify_assets.mjs` 验证。

`tools/verify_live.mjs` 给两态结论：**语义态**（线上与本地重新构建件在抹掉 `generatedAt` 后逐字节相同 → 内容等价）与**精确态**（线上 sha256 与 `data/live.sha256` 记录相同 → 线上就是我们上次发布的那件，没被回退、没传错环境）。`--record` 在每次成功发布后更新基线，**这个文件要随 PR 一起提交**。

首次使用需要 `npm i -g @cloudbase/cli` 与一次 `tcb login`（设备码流，浏览器扫码，凭证落在 `~/.config/.cloudbase/auth.json`，**不进仓**）。环境 ID 已钉进仓内 `cloudbaserc.json`（ID 不是机密——它本来就写在公网 URL 里）。

**不要用 `--prune`**：它会清掉远端不在本次上传集里的文件，而云端根下有 `__auth/`、`cloud-admin/` 这些 CloudBase 自己的系统件，删了就是事故。

## 三 · 踩过的坑（写死在这，别重复踩）

**Git Bash 会把 `/index.html` 改写成 `C:/Program Files/Git/index.html`**，于是文件传到云端一个带盘符的怪路径，站点根目录仍是空的，而 CLI 还报 `✔ Deployment completed` 并把这个怪 URL 打给你看。

- 判据：`tcb hosting list` 里出现 `C:/Program Files/Git/...` 这种 Key 就是中招了。
- 规避：给 `tcb hosting deploy/delete` 传云端路径时加 `MSYS_NO_PATHCONV=1`，或直接不带前导斜杠写 `index.html`。
- 教训同源于本仓一贯纪律：**"命令返回成功"不等于"目标状态达成"，必须去线上读实际状态**（本次靠 `cmp` 逐字节对比 + 浏览器实跑 selftest 才确认）。误传文件已删除，对应 URL 现为 404。

## 四 · 首次上线的验收记录（线上实测，非本地）

| 判据 | 结果 |
|---|---|
| HTTP 状态与类型 | `200` / `text/html` |
| 线上字节 vs main 构建产物 | 1,008,461 = 1,008,461，`cmp` 逐字节相同 |
| `window.inkkeep.selftest()`（线上） | **12 pass / 0 fail / 1 skip**，`restored: true` |
| 唯一 skip | T10 导览（C-13 未交付，预期内） |
| 世界规模 | 8 座殿堂 / 52 条内容 / 18 条数据边 |
| 拍照通道 | `snap()` 出 9 KB dataURL |
| 控制台 | 0 条消息（无报错） |
| 子资源请求（script/stylesheet/xhr/fetch/font/image/media） | **0 条**，运行时零外部依赖 |

T12 / T13 为第二层新增判据，线上同样通过：数据契约往返 `schema=1 · state=51 · signals=4`，路线与助手 `路线 3/52` 且助手返回 `{text, cites, certain}`。

## 五 · 已修复 D5：产物不可复现（`generatedAt` 写墙上时钟）

旧版 `build_data.mjs` 把 `generatedAt: new Date().toISOString()` 写进 `data/world-data.json`，`scripts/make_fixtures.mjs` 又用 `Date.now()` 生成 `nextReview`，导致同一 commit 每次重建都得到不同字节。后果有三个，都是本周实测到的：

1. 任何"逐字节相同"的断言只在"刚构建完立刻比"时成立，换个人、换台机就不成立；
2. `scripts/fixtures/*.json` 内嵌 data，导致重跑生成器产生 221 KB 的**纯时间戳假 diff**（今天有人据此误判为"手改产物"）；
3. 线上校验没法用纯 `cmp` 做——所以 `tools/verify_live.mjs` 采用"抹掉 `generatedAt` 后比内容 + sha256 记录基线"两态判定。

现已收口：`build_data.mjs` 的 `generatedAt` 默认取 `data/raw/provenance.json` 的 `fetchedAt`，`scripts/make_fixtures.mjs` 默认跟随 `data/world-data.json` 的 `generatedAt`（不再取墙上日期）；前者支持 `--now=<ISO>` 或 `INKKEEP_BUILD_TIME`，后者支持 `--now=<ISO>`、`INKKEEP_FIXTURE_TIME`（优先）或 `INKKEEP_BUILD_TIME`。CI 从 provenance 钉死 `INKKEEP_BUILD_TIME`，fixture 沿用它重建，再执行 `git diff --exit-code -- data scripts/fixtures web/index.html`。可用下面两条命令复核：

```bash
export INKKEEP_BUILD_TIME="$(node -p "require('./data/raw/provenance.json').fetchedAt")"
node build_data.mjs && node scripts/make_fixtures.mjs && node build_web.mjs
git diff --exit-code -- data scripts/fixtures web/index.html
```

## 六 · 提交时怎么填

产品说明与提交表单里填上面那个 URL 即可。注意两件事：

1. **体验版有流量额度**（静态托管按 GB 计），评委访问量级不会碰线，但 12-05 提交前建议再跑一次 `cmp` 确认没被人误传覆盖。
2. 域名里带环境 ID（`naughty-chicken-...`），观感一般。CloudBase 支持绑自定义域名但**需要 ICP 备案**，为初赛专门备案不划算——初赛用默认域名，若进决赛要体面链接再议。

## 五 · 多文件形态的两条后果（11-28，随 PR #14）

产物从「单文件内联」变成 **`index.html` + 同源子资源**（12-02 实数 **11 件、33.0 MB**：模型 `.glb` 之外还有图集与 `landmarks.json`，件数随 `web/` 内容变，以 `tools/verify_assets.mjs` 自报为准）。两条必须知道的后果：

1. **`file://` 断网双击不再成立**。浏览器对 `file://` 下的相对 `fetch()` 按跨域拦截，模型会全部加载失败——**页面本身仍可打开并走通学习闭环**（three.js 与数据仍内联，程序化形体是兜底路径），但看不到 3D 模型。
   **对外口径已改**：不再写「单文件、断网 `file://` 可跑、运行时零请求」；写「**零第三方依赖**——three.js 与数据构建期内联，模型走我们自己的托管域名下的同源子资源；线上链接可开即试」。
2. **发布判据必须覆盖子资源**，两道闸各管一段、各写一份基线（12-02 更正归因，此前本节把两件事都写成 `verify_live.mjs`）：
   - `tools/verify_live.mjs [--record]` → 只管**入口件** `index.html`，`--record` 写 `data/live.sha256`；
   - `tools/verify_assets.mjs [--record]` → 逐个 fetch `web/` 下每个子资源比 sha256，`--record` 写 `data/live.manifest.json`；
   - `scripts/smoke.mjs` 的 **A15** 断言每座殿堂的模型在位且非空。
   **两道 `--record` 都要跑才算发完。** 教训（12-02 实证）：因归因写错，`live.manifest.json` 在子资源已增到 11 件后仍停在 11-28 的 8 件基线，而闸的运行时校验用的是 11 件——「基线已覆盖子资源」这句话当时是假的，靠读 manifest 的 `at`/`files` 计数才暴露。**部署后除看 RC，还要复核基线文件的件数与时间戳。**
