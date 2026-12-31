# Railway 公网联机部署

前端在 GitHub Pages，房间服务器放在 Railway。这样两台手机用流量也可以联机，不需要绑卡。

## 一、代码仓库已经准备好的配置

- `railway.json`：构建命令 `npm ci --include=dev && npm run build && npm run build:server`，启动命令 `node dist-server/index.js`，健康检查 `/healthz`
- `package.json`：`npm start`、Node 22
- 服务端：读取 Railway 注入的 `PORT`，提供 `/healthz`，支持代理头 `X-Forwarded-For`

## 二、Railway 页面设置

项目 `captivating-enchantment` 里的服务 `billiards` 已创建好后，按顺序检查：

1. 打开服务 `billiards` 的 **Settings**。
2. **Build Command** 填：

   ```text
   npm ci --include=dev && npm run build && npm run build:server
   ```

3. **Custom Start Command** 填：

   ```text
   node dist-server/index.js
   ```

4. 打开 **Variables**，添加：

   ```text
   HOST=0.0.0.0
   TRUST_PROXY=1
   ```

   不要手动设置 `PORT`，Railway 会注入。`ROOT` 默认就是 `dist`，无需添加。

5. 打开 **Networking → Generate Domain**。如果它问监听端口，填日志里显示的端口；日志出现：

   ```text
   pool server on http://0.0.0.0:<数字>
   ```

   这个 `<数字>` 就是目标端口。

6. 点 **Redeploy**，等构建完成。

## 三、两台手机测试

拿到 Railway 域名后，例如 `https://billiards-production-xxxx.up.railway.app`，两台手机都打开：

```text
https://billiards-production-xxxx.up.railway.app/
```

第一台创建房间并分享邀请链接，第二台打开邀请链接加入。也可以让前端继续走 GitHub Pages：

```text
https://adress556.github.io/billiards/?ws=wss://billiards-production-xxxx.up.railway.app/ws
```

邀请链接会自动保留 `ws` 参数。

## 四、排查

- 构建失败：看最新 Deployments → View Logs，把最后二三十行发出来。
- 页面 502：先看日志里的 `pool server on http://0.0.0.0:<数字>`，确认 Railway 域名的目标端口和这个数字一致。
- 联机提示版本不一致：刷新两台手机页面，让它们加载同一版本。
- Railway 试用额度到期后如果服务停止，需要再决定后续托管方式。
