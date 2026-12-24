# Billard 项目基线审计报告

- 审计对象：`https://github.com/pepperonas/billard`（main 分支，v1.30.0，包名 `pool`）
- 本地目录：`D:\billard`（tarball 快照，无 `.git`）
- 审计日期：2026-12-24
- 审计性质：只读基线审计，未修改任何业务代码，未推送。

## 0. 环境与获取方式

| 项 | 结果 |
|---|---|
| Node | v22.23.4 |
| npm | 10.9.9 |
| git | 2.55.0.windows.3 |
| npm registry | `https://registry.npmmirror.com/`（默认，可用） |
| 代码获取 | GitHub 直连 clone 失败（`RPC failed; curl 56 schannel: server closed abruptly` / `fatal: early EOF`，代理网络不稳）；改用 `codeload.github.com` 下载 tarball（18,971,182 字节）解压到 `D:\billard` |

> 说明：环境走 HTTP 代理，github.com 的 git 协议与镜像站均不稳定，最终用 codeload 长超时（1800s）下载成功。tarball 不含 `.git`，无法用 `git log` 追溯提交。

## 1. 依赖安装与脚本运行

### 1.1 依赖安装
```
npm ci --no-audit --no-fund
→ added 88 packages in 1m  （成功，无报错；仅一条弃用警告：prebuild-install@7.1.3 不再维护）
```

### 1.2 脚本运行结果

| 脚本 | 命令 | 结果 | 报错原文 / 说明 |
|---|---|---|---|
| `dev` | `npm run dev` | ✅ 成功（HTTP 200，localhost:5173） | VITE v8.3.8 ready in 257 ms。有依赖扫描警告：`Failed to run dependency scan. Skipping dependency pre-bundling. Error: failed to resolve rolldownOptions.input value: "client/index.html"`。根因：`vite.config.ts` 中 `root: 'client'`，而 `rollupOptions.input` 写的是 `'client/index.html'`，相对 root 解析成 `client/client/index.html`（文件实际存在，仅路径拼接问题） |
| `build` | `npm run build` | ⚠️ 部分失败（EXIT=1） | vite 构建本身成功（189 modules，789ms，产物写入 `dist`），但 `postbuild` 钩子 `node tools/og.mjs` 失败，报错原文：`browserType.launch: Executable doesn't exist at C:\Users\lz\AppData\Local\ms-playwright\chromium_headless_shell-1255\chrome-headless-shell-win64\chrome-headless-shell.exe ... Please run the following command to download new browsers: npx playwright install`。未安装 Playwright 浏览器导致 OG 图生成失败 |
| `test` | `npm run test` | ❌ 失败（EXIT=1） | `Test Files 3 failed | 105 passed (108)`；`Tests 6 failed | 1550 passed | 13 skipped (1569)`。详见 1.3 |

### 1.3 测试失败明细（报错原文）

**A. Windows 路径问题（5 个，deploy 相关，根因相同）**
- `tests/deploy/deploy.test.ts`：`is valid bash with set -euo pipefail and refuses a dirty tree...`
- `tests/deploy/prune.test.ts`（4 个）：`first deploy...`、`next deploy...`、`the same release deployed twice...`、`removes empty directories and handles names with spaces`
- 报错原文：`AssertionError: expected 127 to be +0`，stderr：`bash: /D:/billard/deploy/prune-assets.sh: No such file or directory`
- 根因：测试用 `new URL(...).pathname` 生成脚本路径，在 Windows 上得到 `/D:/billard/deploy/prune-assets.sh`（多了前导 `/`），`spawnSync('bash', [SCRIPT,...])` 无法识别。手动验证：直接 `bash deploy/prune-assets.sh /tmp` 正常退出（exit 0）。属于测试代码的 Windows 路径兼容问题，非脚本逻辑缺陷。

**B. 物理引擎纯净性检查（1 个）**
- `tests/sim/purity.test.ts > purity > Gegenprobe: die Regeln schlagen an`
- 报错原文：`AssertionError: expected 0 to be greater than 0`（`violations('const x = Math.sin(1)', 'shared/sim/x.ts')` 返回 0，未检出违规）
- 说明：该"反例"用例本应检出违规但未检出，可能是正则/检测逻辑在当前环境或版本下未命中，需作者确认。

## 2. 构建产物（dist）

```
du -sh dist                     → 16M（147 个文件，实际字节 14.66 MB）
find dist -type f | wc -l       → 147
```

**最大的 10 个文件：**

| # | 大小 | 文件 |
|---|---|---|
| 1 | 0.94 MB | `dist/assets/three-DsbOBZV5.js` |
| 2 | 0.61 MB | `dist/assets/index-Bz9RmuOA.js` |
| 3 | 0.46 MB | `dist/assets/amb/room-8.mp3` |
| 4 | 0.46 MB | `dist/assets/amb/room-7.mp3` |
| 5 | 0.46 MB | `dist/assets/amb/room-6.mp3` |
| 6 | 0.46 MB | `dist/assets/amb/room-5.mp3` |
| 7 | 0.46 MB | `dist/assets/amb/room-4.mp3` |
| 8 | 0.46 MB | `dist/assets/amb/room-3.mp3` |
| 9 | 0.46 MB | `dist/assets/amb/room-2.mp3` |
| 10 | 0.46 MB | `dist/assets/amb/room-1.mp3` |

**dist 结构：** `index.html`、`assets/`、`sw.js`（Service Worker）、`manifest.webmanifest`、`datenschutz.html`、`impressum.html`、`legal.css`、`help/`（3.1M，教学图与 mp4）、favicon/icon 系列、`robots.txt`、`sitemap.xml`。

**是否纯静态站点：** ✅ 是。`index.html` + 哈希化 JS/CSS 资源 + Service Worker 预缓存，可直接被任意静态服务器托管。
**是否依赖 Node 服务才能运行：** ⚠️ 基础游戏**不依赖**（离线可玩，PWA 预缓存）；但**在线对战功能依赖** Node 服务端（`server/`，Node + `ws`，`/ws` 路径）。dist 产物中硬编码了 `wss://billard.celox.io/ws`，纯静态托管时在线功能不可用，仅 AI/本地对战可用。

## 3. 代码定位

### 3.1 在线对战
- **客户端核心：** `client/src/net/online.ts`（在线会话）、`client/src/net/connection.ts`（WebSocket 封装）、`client/src/net/adopt.ts`（状态对齐）、`client/src/net/version.ts`
- **协议：** `shared/net/protocol.ts`（房间码 `CODE_ALPHABET`/`CODE_LENGTH`、create/join/resume 消息、房间类型 club/miami/dive）
- **服务端：** `server/rooms.ts`（房间、回合时钟、限流）、`server/index.ts`（`/ws` WebSocket + 静态托管 + `/api/*` 路由）、`server/send.ts`、`server/address.ts`、`server/version.ts`
- **入口/接线：** `client/src/main.ts`（约 160–161 行拼接 ws URL：Android WebView 本地资源走 `wss://billard.celox.io/ws`，其余走同源 `wss/ws://${location.host}/ws`）；`client/src/app/flow.ts`、`client/src/native-bridge.ts`（房间链接分享）

### 3.2 Google 登录
- **服务端：** `server/accounts.ts`（OAuth 端点 `https://accounts.google.com/o/oauth2/v2/auth`、`https://oauth2.googleapis.com/token`，id_token `sub` 校验，HttpOnly cookie，SQLite 存储）
- **客户端：** `client/src/achievements/account.ts`（调用 `/api/google`、`/api/me`、`/api/profiles`、`/api/logout`、`/api/me/export`）
- **UI：** `client/src/ui/achievements.ts`、`client/src/ui/menu.ts`（登录入口 `./api/google/start`）、`client/src/app/flow.ts`（`?account=signedin|error` 回跳处理）

### 3.3 外部网络请求清单
| 域名/URL | 用途 | 位置 |
|---|---|---|
| `wss://billard.celox.io/ws` | 在线对战 WebSocket（硬编码） | `client/src/main.ts`、`dist/assets/index-*.js` |
| `https://accounts.google.com/o/oauth2/v2/auth` | Google OAuth 授权页 | `server/accounts.ts` |
| `https://oauth2.googleapis.com/token` | Google 令牌端点 | `server/accounts.ts` |
| `https://billard.celox.io/` | index.html 中的 canonical/外链 | `client/index.html` |
| `appassets.androidplatform.net` | Android WebView 本地资源主机分支（条件判断） | `client/src/main.ts` |
| `celox.io`、`github.com/pepperonas/billard`、`paypal.com`、`threejs.org`、`polyhaven.com`、`github.com/websockets/ws` | 仅"关于"页展示文本，非请求 | `client/src/ui/about.ts` |

**无 CDN、无外部字体、无统计/分析/广告**（`client/public/datenschutz.html` 明确声明 no tracking；样式全部用 `system-ui, sans-serif`）。

### 3.4 i18n / 翻译组织方式
- **集中式管理**，单一文件：`client/src/i18n.ts`（927 行，约 878 个字符串条目）
- 结构：`de`、`en` 两个字典对象；`t(key)` / `tf(key, vars)` 取词；`setLang()` / `onLang()` 切换并重渲染；`langFrom(navigator.language)` 推断（以 `de` 开头→德语，否则英语）；`num()` 处理德语小数分隔符。
- 德语字符串**不写死在组件**，全部经 `t()` 引用。测试：`tests/client/i18n.test.ts` 校验两套语言的键一致性。
- 无独立 JSON 翻译文件，新增语言需在 `i18n.ts` 内扩展字典并更新 `Lang` 类型。

## 4. 许可证
- **LICENSE 文件：** MIT License，版权人 Martin Pfeffer（2026），标准 MIT 文本（21 行）。
- **package.json：** **无 `license` 字段**（`private: true`，未声明）。建议补上 `"license": "MIT"` 以明确。

## 5. npm audit
```
npm audit --registry=https://registry.npmjs.org
→ found 0 vulnerabilities   （0 漏洞，高危及以上：0）
```
（npmmirror 的 audit 端点未实现：`[NOT_IMPLEMENTED] /-/npm/v1/security/*`，故改用官方 registry。）

## 6. 风险与建议

1. **构建链脆弱（postbuild）：** `build` 因 `tools/og.mjs` 依赖 Playwright Chromium 而失败。建议：CI 中先 `npx playwright install chromium`，或将 OG 图生成改为可跳过（`npm run build --ignore-scripts` 或加 `--no-og` 开关）。
2. **测试在 Windows 上不可用：** deploy 测试的 `new URL().pathname` 在 Windows 产生非法前导 `/`，5 个用例失败。建议用 `fileURLToPath()` 替代。
3. **purity 反例用例失效：** `tests/sim/purity.test.ts` 的 Gegenprobe 未检出违规，需作者确认是否为检测逻辑回归。
4. **vite.config 路径拼接：** `rollupOptions.input` 相对 `root` 解析不到，dev 依赖扫描被跳过。建议改为 `input: ['index.html']`（相对 root）或绝对路径。
5. **package.json 缺 license 字段：** 与 LICENSE 文件（MIT）不一致，建议补 `"license": "MIT"`。
6. **在线功能强依赖自有域名：** dist 硬编码 `wss://billard.celox.io/ws`，换域名/纯静态托管时在线对战不可用。建议将 ws 地址改为可配置（构建时注入或运行时同源探测为主）。
7. **无外部依赖风险：** 无 CDN/统计/字体外联，供应链面小；npm audit 0 漏洞。

## 7. 最小删减清单（如需瘦身）

| 文件/目录 | 理由 |
|---|---|
| `dist/assets/amb/room-*.mp3`（8 个，3.7 MB） | 环境音占 dist 体积大头，离线时非必需，可按需加载或裁剪 |
| `docs/screenshots/*.png`（约 3.4 MB） | 文档截图，不影响运行，可移出仓库或用压缩图 |
| `client/public/help/*.mp4`（dist/help 3.1 MB） | 教学视频体积大，可改为外链或按需下载 |
| `android/`（Kotlin 原生应用） | 与网页基线无关，若不做 Android 可整体移出 |
| `tools/og.mjs`（及 `postbuild` 钩子） | 依赖 Playwright 浏览器，是构建失败根因，可独立移除 |
| `e2e/*.mjs`（浏览器检查脚本） | 非运行必需，体积与维护成本高，可保留源码但排除在构建外 |
