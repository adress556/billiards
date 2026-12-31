# 公网联机部署（Render 免费方案）

目标：前端继续放在 GitHub Pages，房间服务器放到 Render 免费 Web Service。这样两台手机用流量、不同 Wi-Fi 也能联机。

## 一、让 Render 读取仓库里的部署配置

仓库根目录已经有 `render.yaml`，内容已经配好：

- 运行环境：Node 22
- 构建：`npm ci --include=dev && npm run build && npm run build:server`
- 启动：`node dist-server/index.js`
- 健康检查：`/healthz`
- 环境变量：`HOST=0.0.0.0`、`ROOT=dist`、`TRUST_PROXY=1`、`NODE_ENV=production`
- 计划：Free
- 地区：Singapore

Render 会根据服务名生成地址，默认是：

```text
https://adress556-billiards-room.onrender.com
```

对应的 WebSocket 地址是：

```text
wss://adress556-billiards-room.onrender.com/ws
```

如果服务名被占用，Render 会让你改一个名字，后面把域名替换成实际生成的即可。

## 二、在 Render 上部署

1. 手机或电脑浏览器打开 <https://dashboard.render.com>。
2. 用 GitHub 账号登录并授权 Render 读取仓库。
3. 点 **New → Blueprint**。
4. 选择仓库 `adress556/billiards`，分支选 `main`。
5. Render 会识别根目录的 `render.yaml`，点 **Apply**。
6. 等待构建和部署完成，状态变成 **Live**。
7. 打开下面的地址确认服务已经醒来：

   ```text
   https://adress556-billiards-room.onrender.com/healthz
   ```

   页面显示 `ok` 即正常。免费实例休眠后第一次打开可能要等约 1 分钟。

## 三、两台手机测试

两台手机都用流量也可以，不要求同一个 Wi-Fi。

1. 两台手机都打开带 `ws` 参数的 GitHub Pages 地址：

   ```text
   https://adress556.github.io/billiards/?ws=wss://adress556-billiards-room.onrender.com/ws
   ```

2. 第一台手机：进入联机模式，创建房间，记下 6 位房间码。
3. 第二台手机：进入联机模式，输入房间码加入；或者直接打开第一台手机分享的邀请链接。
4. 双方进入同一局后，尝试瞄准、击球，确认两边同步。

注意：

- 邀请链接会自动保留 `?ws=`，第二台手机直接点邀请链接最省事。
- 如果先打开网页再等很久，Render 可能休眠；先访问一次 `/healthz` 或重新刷新页面等待唤醒。
- 如果页面提示版本不一致，刷新两台手机的页面，让它们都使用同一版本。
- 如果 `https://adress556.github.io/billiards/` 不带 `?ws=`，在线入口会被禁用，这是为了避免静态页面误连不存在的同源服务器。

## 四、后续更新

以后每次把新代码推到 GitHub 的 `main`：

- GitHub Actions 自动更新 GitHub Pages；
- Render 自动重新构建房间服务器。

两边都来自同一个提交，客户端和服务器的构建版本校验一致。部署后如果旧页面提示“新版本”，刷新页面即可。
