# P1 报告：纯静态单机版（去掉在线对战 / Google 账号 / 成就展示）

日期：2026-12-24　项目目录：`D:\billard`　基线提交：`47472d0 baseline: upstream pepperonas/billard`

## 1. 结论

- `npm run build` 退出码 **0**；`npx tsc --noEmit` 退出码 **0**。
- 首页菜单只保留本地模式：**Gegen Computer / Zu zweit / Training**（`match` / `ai` / `training`），不再出现 Online、房间码、账号/Google 登录、“Erfolge”成就入口；暂停菜单不再出现成就入口；结算对话框不再附带成就卡片。
- 前端入口已断开 `client/src/net/*`、`shared/net/*`、`client/src/achievements/account.ts`、`client/src/ui/achievements.ts`、`client/src/ui/online.ts`、`client/src/app/online-hud.ts`、`client/src/app/native-bridge.ts` 的引用；在线/账号代码不再进入 `dist`。
- `dist` 中**外部连接项 = 0**：没有 `ws://` / `wss://`，没有 `new WebSocket` / `XMLHttpRequest` / `sendBeacon` / `EventSource`，HTML/CSS 不加载任何外部脚本、样式、字体或图片；运行时 `fetch` 只取本地相对资源（`./assets/...`、音频、service worker）。
- `dist` 仍保留**少量非连接性的外部域名字符串**（canonical/OG meta、法务页文字、About 外链、CHANGELOG 文本、i18n 未用词条），原因见第 5 节；它们不会发起网络请求。
- 测试：`Test Files 3 failed | 105 passed (108)`，`Tests 6 failed | 1550 passed | 13 skipped (1569)`，与 P0 基线（6 failed / 1550 passed / 13 skipped）完全一致，**无新增失败**。

## 2. 改动文件与原因

| 文件 | 改动 |
| --- | --- |
| `package.json` | 删除 `postbuild` 钩子（原调用 `tools/og.mjs`，P0 因缺少 Playwright Chromium 导致构建失败；`tools/og.mjs` 文件保留）；补充 `"license": "MIT"`。 |
| `client/src/ui/menu.ts` | 删除开始菜单的在线/房间（创建/加入/房间码/离线提士）与账号栏 UI 及其 import；房间码常量改为本地副本；模式段仅保留 `match / ai / training`；保留 `menuShows`、`rulesShown`、`modeWhenOffline`、`cleanCode`、`finishChoice` 等纯函数以兼容现有测试。 |
| `client/src/params.ts` | 去掉 `shared/net/index.ts` 的 import，房间码常量最小本地化；保留 `readParams` 返回字段（含 `online` / `room`）以兼容现有测试。 |
| `client/src/ui/about.ts` | 去掉 `client/src/net/version.ts` 的 import，`BUILD` 改为直接读取 Vite 注入的 `__BUILD__`；`ABOUT` / `ABOUT_CHIPS` 保持不变。 |
| `client/src/app/session.ts` | 删除 `OnlineGame`、`LivePose`、`AdoptQueue` 的 import 与在线状态同步、远端出杆、服务器决策、断线重同步、`online` 依赖项、`opponentThinking` 等分支；AI/训练/双人本地逻辑不变。 |
| `client/src/main.ts` | 删除 `net/connection`、`net/online`、`net/version`、`native-bridge` 的 import 与所有在线房间生命周期（创建/恢复/离开/URL 参数/持久化在线状态）；`debug.online` 固定返回 `null`；原生 App 桥接初始化整块移除（`native-bridge.ts` 文件保留供现有测试）；构建版本号改为本地 `__BUILD__`。 |
| `client/src/app/flow.ts` | 删除 `OnlineGame`、`ui/online`、`online-hud`、`achievements/account`、`ui/achievements` 的 import；移除 Google 回跳（`?account=`）处理、`Account` 实例、大厅/拒绝/房间失效/版本/更新对话框、在线 HUD、在线终局（认输/重赛/掉线计时）逻辑；成就改为**只保留本地记录追踪**（`ProfileStore` + `Achiever`），不传开始菜单/暂停菜单/结算卡片的展示回调；保存的旧设置若为 `online` 模式自动归一化为 `match`。 |
| `client/index.html` | 三处页面/分享描述文案去掉“oder online”，改为本地训练表述（不改变任何测试断言的 canonical/OG 标签）。 |
| `README.md` | 运行 `node tools/update-badges.mjs` 更新自动生成的代码行数徽章（删除约 650 行在线/账号代码后徽章过期，`tests/tools/readme-badges.test.ts` 会失败）。 |

未改动：`server/`、`shared/sim`、规则/物理模块、音频/视频/截图资源、`tests/` 及任何测试文件、`client/src/net/*`、`shared/net/*`、`client/src/achievements/*`、`client/src/ui/achievements.ts`、`client/src/app/native-bridge.ts`、`client/src/app/online-hud.ts`、`client/src/ui/online.ts`（保留文件是为了不破坏直接引用它们的现有测试，但入口不再引用，因此不进入构建产物）。

### 关于“成就隐藏超过 5 个文件”的说明

开始菜单入口、暂停菜单入口、结算成就卡片、成就弹窗/提示均已在 `flow.ts` 内隐藏；成就定义、统计、解锁模块与对应测试未改动。P1 整体改动文件为 9 个，超过 5 个是因为在线对战与账号断链本身需要同时修改 `main.ts` / `flow.ts` / `session.ts` / `menu.ts` 等入口文件，并非成就隐藏扩散所致。成就入口如需彻底删除代码与文案，建议放到 P2 统一处理。

## 3. 验证结果

### 3.1 类型检查与构建

- `npx tsc --noEmit`：退出码 0（无输出）。
- `npm run build`：退出码 **0**；Vite 8.3.8，`✓ 177 modules transformed`，`built in 1.71s`；`sw-precache: 66 files, 2930722 bytes`。
- 构建警告仅剩 chunk 体积提示（`index` 579 kB、`three` 986 kB），不影响构建与运行。

构建产物（`dist/`）与 P0 对比：

| 项目 | P0 基线构建 | P1 构建 |
| --- | --- | --- |
| 文件数 | 147 | **147** |
| 总大小 | 约 15.3 MB | **15,304,774 字节（约 14.6 MiB / `du -sh` 15M）** |
| 主 JS (`assets/index-*.js`) | 644.76 kB | **579.14 kB（gzip 208.11 kB）** |
| `three` chunk | 986.43 kB | 986.43 kB |
| CSS | 80.13 kB | 80.13 kB |
| worker / ai-worker | 28.02 / 41.10 kB | 28.02 / 41.10 kB |

主 JS 体积减少约 **65.6 kB**，对应被移除的在线连接、房间/账号逻辑及其 UI 代码；`dist` 文件数不变是因为仍有音频、教学视频、图片等静态资源。

### 3.2 `npm run preview` + HTTP 检查

启动 `npm run preview -- --port 4173 --strictPort` 后，用 PowerShell `Invoke-WebRequest` 检查：

| 请求 | 状态码 | 返回字节 |
| --- | --- | --- |
| `http://localhost:4173/` | **200** | 4766 |
| `/assets/index-Bm3L1HUs.js` | **200** | 579149 |
| `/assets/three-DsbOBZV5.js` | **200** | 986431 |
| `/sw.js` | **200** | 7362 |

验证完成后已停止预览进程。

### 3.3 测试对比

`npm run test`（最终代码）：

```
Test Files  3 failed | 105 passed (108)
Tests       6 failed | 1550 passed | 13 skipped (1569)
```

P0 基线：

```
Test Files  3 failed | 105 passed (108)
Tests       6 failed | 1550 passed | 13 skipped (1569)
```

失败项与 P0 完全一致（均未修改、未新增）：

1. `tests/deploy/deploy.test.ts` ×1：Windows 下 `new URL(...).pathname` 生成 `/D:/...`，脚本路径不可执行。
2. `tests/deploy/prune.test.ts` ×4：同一原因，`bash` 退出码 127。
3. `tests/sim/purity.test.ts` ×1：`purity` 反例断言 `expected 0 to be greater than 0`（P0 已知基线问题）。

说明：测试期间曾出现 `tests/tools/readme-badges.test.ts` 因代码行数变化而失败，已通过官方脚本 `node tools/update-badges.mjs` 更新 `README.md` 自动生成的徽章块解决，最终 `node tools/update-badges.mjs --check` 退出 0。

### 3.4 浏览器自动化检查

跳过。本机 `playwright-core` 存在，但 Chromium 二进制缺失：

```
chromium path: C:\Users\lz\AppData\Local\ms-playwright\chromium-1255\chrome-win64\chrome.exe exists: false
```

按“不安装 Playwright 或任何新依赖”的要求，未安装浏览器；需要人工检查的步骤见第 6 节。

## 4. `dist` 中剩余外部字符串与审计

### 4.1 连接类检查结论（外部连接项 = 0）

对 `dist` 下文本文件（`.html` / `.js` / `.css` / `.json` / `.webmanifest` / `.txt` / `.xml`）执行：

- `ws://`：**0 处**；`wss://`：**0 处**；转义形式（`wss:\/\/`、`wss:\u002f` 等）：**0 处**。
- `new WebSocket`：**0 处**；`XMLHttpRequest`：**0 处**；`sendBeacon`：**0 处**；`EventSource`：**0 处**。
- `dist/assets/*.css`：无 `url(...)`、无 `@import`，无外部字体。
- `dist/index.html`：无外部 `<script src>` / `<link rel="stylesheet">` / `<img src>`；仅本地 `./assets/...` 与本地图标/manifest。
- 运行时 JS 中 `fetch(...)` 仅用于：本地相对音频资源、service worker 注册（同源 `sw.js`）。`dist/sw.js` 的预缓存列表全部为本地相对路径（66 个文件）。
- 构建产物中已无 `OnlineGame`、`roomLink`、`onlineHud`、`online.` 运行时代码；`/api/` 字样仅出现在内联的 `CHANGELOG.md` 历史文本中（见下），不是可执行请求。

### 4.2 所有 `https?://` / `wss?://` 字符串清单

| 文件 | 字符串 | 分类 |
| --- | --- | --- |
| `dist/index.html` | `https://billard.celox.io/`、`https://billard.celox.io/og.jpg` | 允许项：canonical / OG / Twitter 元数据（不发起请求；`tests/client/legal.test.ts`、`tests/client/pwa.test.ts` 固定） |
| `dist/datenschutz.html` | `https://billard.celox.io/datenschutz.html`、`https://www.datenschutz-berlin.de` | 允许项：法务页 canonical 与正文外链（点击才打开） |
| `dist/impressum.html` | `https://billard.celox.io/impressum.html`、`https://github.com/pepperonas/billard/blob/main/LICENSE`、`https://polyhaven.com/license` | 允许项：法务页 canonical 与许可证外链（点击才打开） |
| `dist/robots.txt` | `https://billard.celox.io/sitemap.xml` | 允许项：robots 声明 |
| `dist/sitemap.xml` | `http://www.sitemaps.org/schemas/sitemap/0.9`、`https://billard.celox.io/`、`https://billard.celox.io/datenschutz.html`、`https://billard.celox.io/impressum.html` | 允许项：sitemap XML 命名空间 + 站点 URL |
| `dist/assets/index-Bm3L1HUs.js` | `https://billard.celox.io/datenschutz.html`、`https://billard.celox.io/impressum.html`（法务页 raw 内联文本）；`https://celox.io`、`https://www.paypal.com/donate/?business=martin.pfeffer@celox.io&currency_code=EUR&item_name=Billard`、`https://github.com/pepperonas/billard`、`https://github.com/pepperonas/billard/blob/main/LICENSE`、`https://github.com/websockets/ws`、`https://threejs.org`、`https://polyhaven.com`、`https://polyhaven.com/license`（`ABOUT` 常量的外链，仅点击打开）；`https://keepachangelog.com/en/1.1.0/`、`https://semver.org/`（内联 `CHANGELOG.md` 文本）；`https://www.datenschutz-berlin.de`（内联隐私页文本） | 需人工确认但不产生连接：静态文案 / 可点击外链 / 内联法务文本 |
| `dist/assets/three-DsbOBZV5.js` | `http://www.w3.org/1999/xhtml` | 允许项：three.js 内部 XML 命名空间字符串 |
| `dist/assets/*.css`、`dist/sw.js`、`dist/manifest.webmanifest`、`dist/assets/worker-*.js`、`dist/assets/ai-worker-*.js` | 无 | — |

### 4.3 仍出现 `celox.io` / `google` / `oauth` / `accounts` 字样的原因

- `dist/assets/index-*.js`：`celox.io` 来自 `ABOUT` 外链和 `CHANGELOG.md` 原文（`about.ts` 直接 `?raw` 内联）；`google` 来自 `client/src/i18n.ts` 中仍然保留的 `acct.*` 文案（对应 `ui/achievements.ts` 的账户 UI，但该模块已不进入构建）以及内联的 `datenschutz.html` 第 6 节文本。无 `oauth`、无 `accounts` 可执行代码。
- `dist/datenschutz.html`：法务文本仍描述 Google 账号与在线对战（历史隐私政策原文）；`tests/client/legal.test.ts` 固定了隐私页 title、第 1 节、Impressum 链接等内容，且法务文本改写属于产品/合规决策，未在 P1 擅自删改。
- `dist/impressum.html`、`dist/robots.txt`、`dist/sitemap.xml`：运营者信息与站点地址，属于法务/SEO 必需文本，且被 `tests/client/legal.test.ts`、`tests/deploy/deploy.test.ts` 等断言。
- `dist/assets/amb/*.mp3`、`dist/help/*.mp4` 在二进制扫描中命中关键词为字节序列误报，非文本/连接。

因此，**外部连接项为 0**；`dist` 中“出现 celox.io / Google 字样”均为静态文本/元数据/外链，不是网络请求。若验收必须做到“字节级不出现这些词”，需同步修改 `ABOUT`、`CHANGELOG.md`、`datenschutz.html`、`impressum.html`、`index.html`、`i18n.ts` 并调整对应测试，建议作为 P2 合规/文案专项处理。

## 5. 遗留问题

1. **法务文本未更新**：`client/public/datenschutz.html` 仍有“Online-Spiel”“Konto und Anmeldung mit Google”章节，`client/public/impressum.html` 仍含运营者 `celox.io` 信息及 canonical；需由产品/法务确认后改为“纯本地单机版”隐私说明，改动将影响 `tests/client/legal.test.ts`。
2. **About / CHANGELOG 仍含外链与线上域名**：`ABOUT` 固定有 `https://celox.io`、PayPal 捐赠、GitHub、websockets/ws、threejs、polyhaven 链接（测试 `tests/client/about.test.ts` 断言）；`CHANGELOG.md` 被 `about.ts` 以 `?raw` 内联，含历史“Launch on billard.celox.io”等文本。均为点击才打开的外链或纯文本。
3. **成就仅隐藏展示，未删除功能**：本地成就仍在后台记录（`ProfileStore` / `Achiever`），UI 入口与结算卡片已隐藏；`client/src/ui/achievements.ts`、`client/src/achievements/account.ts` 文件仍存在但未被打包。
4. **在线模块文件与测试仍在**：`client/src/net/*`、`shared/net/*`、`client/src/app/online-hud.ts`、`client/src/ui/online.ts`、`client/src/app/native-bridge.ts` 以及 `tests/client/online*.test.ts`、`native-bridge.test.ts` 等保留，未被前端入口引用；后续如删除需同步删改测试。
5. **`settings.ts` 的 `MENU_MODES` 仍含 `'online'`**：为兼容旧 localStorage 与现有测试未改；`flow.ts` 已在启动时把 `online` 归一化为 `match`，但 `settings.mode` 理论上仍可保存旧值，建议 P2 清理类型与校验。
6. **i18n 仍保留在线/账号词条**（`online.*`、`acct.*`）：`tests/client/i18n.test.ts` 只校验 de/en key 一致，但这些 key 仍被未打包的 `ui/achievements.ts`、`ui/menu.ts` 纯函数引用；后续清理需同步调整类型与测试。
7. **P0 基线 6 个失败测试未修**（按任务要求保留）：deploy/prune 的 Windows 路径问题 + purity 反例断言。
8. **`tools/og.mjs` 仍在仓库但不再由 `postbuild` 自动运行**：如需生成/校验 OG 截图，应单独运行并预先安装 Chromium，不纳入 P1 构建。
9. **`vite.config.ts` 仍保留 dev 代理 `/ws`、`/api` 到 `127.0.0.1:4279`**：仅开发服务器使用，不影响生产 `dist`；P2 可移除。
10. **浏览器端到端验证缺失**：环境无 Chromium，未能自动验证点击流程，仅完成类型检查、构建、HTTP 200 与单测回归。

## 6. 需要人工确认的步骤

1. 在 `D:\billard` 运行 `npm run preview`，浏览器打开 `http://localhost:4173/`。
2. 确认首页菜单只见：`Gegen Computer`、`Zu zweit`、`Training` 三种模式；**无** Online / 房间 / 房间码 / Konto / “Mit Google anmelden” / “Erfolge” 入口；设置、Anleitung、Über die App、Datenschutz、Impressum 正常打开。
3. 分别进入三个本地模式并至少完成一次出杆：
   - `Gegen Computer`：选难度 → Spielen → 拖动瞄准/拉杆出杆一次，确认电脑随后正常击球、无网络请求报错。
   - `Zu zweit`：输入两名本地玩家名 → Spielen → 出杆一次，确认回合切换、记分牌正常。
   - `Training`：进入后出杆一次，确认球路/提示正常。
4. 打开开发者工具 Network 面板，过滤 `ws`、`wss`、`google`、`api`、`celox`：确认无 WebSocket 连接、无外部请求；仅本域静态资源与 `sw.js`。
5. 完成一局（或通过调试入口结束），确认结算对话框可“Nochmal / Zum Menü”，且不出现成就卡片。
6. 刷新/关闭标签页后确认开始菜单不再出现 Online 恢复入口；如有旧版 localStorage（`mode: "online"`），确认自动回到 `match`。
7. 检查 About 中外部链接（celox.io、PayPal、GitHub 等）只作为可点击链接存在，页面加载时不自动访问；如产品要求去掉这些外链，转 P2 与法务一起处理。

## 7. 下一步建议（P2）

- 法务文案专项：更新 `datenschutz.html`（删除 Google 账号/在线章节，改为纯本地说明）、评估 `impressum.html` canonical 与 `index.html` OG 域名是否继续保留，并同步更新 `legal.test.ts` / `pwa.test.ts`。
- 彻底清理在线/账号死代码与测试：删除 `client/src/net/*`、`ui/online.ts`、`app/online-hud.ts`、`app/native-bridge.ts`、`achievements/account.ts`、`ui/achievements.ts` 及对应测试，清理 `online.*` / `acct.*` i18n 词条和 `MENU_MODES` 的 `'online'`。
- 若需继续保留成就本地统计但不展示，评估将 `Achiever` / `ProfileStore` 拆成保留模块并更新 `achievements` 测试。
- 修复 P0 的 deploy/prune Windows 路径问题与 purity 反例测试；为 `tools/og.mjs` 提供独立脚本说明。
- 移除 `vite.config.ts` 中不再需要的 `/ws`、`/api` 开发代理。
