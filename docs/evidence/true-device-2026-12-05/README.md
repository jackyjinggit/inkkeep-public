设备：vivo V2339FA / Android 17 / SDK 37 / arm64-v8a / 1260×2800 / 560dpi
WebView：151.0.7922.199
浏览器：vivo 浏览器 31.3.40.0；Chrome 157.0.8103.14
微信：按队长决定本轮跳过，未打开微信内置浏览器，不作为已取证项。

## 公网与字节

- 公网入口件：1,398,607 B，sha256 `9cc3b7c6973be1cb…`，与 `origin/main = f4432cd` 重建件逐字节一致。
- 首屏字节账：入口件 + 两件 eager 模型 = 9,643,735 B = 9.197 MiB。

## vivo 浏览器

- `vivo-browser-landscape-hud.png`：首次加载完整 HUD；首件 1.4s，全部模型 3.8s，DOM 0.3s。
- `vivo-browser-final-landscape.png`：重开页面完整 HUD；首件 3.2s，全部模型 6.7s，DOM 1.5s。
- `vivo-browser-recall-filled.png`：主动回忆已填写。
- `vivo-browser-recall-revealed.png`：原文已揭示。
- `vivo-browser-guide-closed.png`：自评完成，掌握度 65，下次复习 12/6 01:46，练习次数 1。
- `vivo-browser-tour-complete.png`：自动线路已结束，导览控制条退场。

## 手机 Chrome

- `chrome-landscape-hud.png`：首次进入完整 HUD；首件 0.4s，全部模型 1.9s，DOM 0.3s。
- `chrome-route-running.png`：自动线路运行中，第 2/8 站。
- `chrome-tour-complete.png`：自动线路完成，导览控制条退场。
- `chrome-final-landscape.png`：完成页完整 HUD。

## 设备信息

- `device-info-sanitized.txt`：机型、系统、架构、屏幕、浏览器与 WebView 版本；不含设备序列号。

> 所有 fps 仅用于内部取证，不进入对外材料。真机结论只回答“页面能不能跑通”和“首屏约 9.2 MB 多久到”。
