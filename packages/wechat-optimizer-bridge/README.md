# @kaitow/wechat-optimizer-bridge

> [!TIP]
> 本地 Bridge：HTTP + WebSocket 服务，负责项目授权、源码读取、实时报告事件和本地编辑器打开。只监听本地地址。

## 启动

```bash
npm install --global @kaitow/wechat-optimizer-bridge
wechat-inspector web --project-root /path/to/mini-program
```

项目根目录必须包含 `inspector.config.ts`（或 `.js`、`.mjs`、`.cjs`）：

```ts
export default {
  optimizer: {},
  adapter: 'uniapp-vite',
  platform: 'mp-weixin',
}
```

默认只监听 `127.0.0.1:4173`，浏览器访问 `http://127.0.0.1:4173/`。只有远程调试时才显式使用 `--host`。

注册多个项目后，可通过用户级项目注册表复用全局命令：

```bash
wechat-inspector project add /path/to/project-a
wechat-inspector project list
wechat-inspector project use <projectId>
wechat-inspector web --project <projectId>
# 仅移除用户目录中的项目注册记录，不删除工程文件
wechat-inspector project remove <projectId> --confirm
```

启动后终端会显示一次性授权码（默认 5 分钟有效）。在线 Inspector UI 输入授权码后获得会话 Token（默认 30 分钟，仅保存在内存）。

## 数据与卸载

构建报告仍保存在小程序工程根目录的 `node_modules/.cache/zero-wechat-optimizer/`，这是插件和 MCP 共用的项目缓存协议。Bridge 的跨项目数据位于操作系统用户数据目录：macOS 为 `~/Library/Application Support/ZeroWechatOptimizer/`，Windows 为 `%APPDATA%/ZeroWechatOptimizer/`，Linux 为 `${XDG_DATA_HOME:-~/.local/share}/ZeroWechatOptimizer/`。

卸载 Bridge 默认不删除项目缓存，也不删除用户配置。完整清理必须由用户显式确认，范围为用户目录下的 `state.sqlite`、`runs/` 和 `logs/`；删除 `config.json` 需要额外确认。授权凭证由系统凭证管理器单独撤销，不依赖删除上述文件。

## 托管 Inspector UI

Bridge 默认同源托管 `@kaitow/wechat-optimizer-inspector-web` 的构建产物（Vue 3 + vue-router + TSX 前端）：

- 启动后直接访问 `http://127.0.0.1:4173/` 即可打开在线 Inspector UI；未构建 web 包时终端会提示构建命令。
- 非 `/api/`、非 `/source` 的 GET 请求走静态资源服务，未知路径回退到 `index.html`（SPA history 路由）。
- `assets/` 下的带哈希资源返回一年 immutable 缓存；路径穿越请求返回 400/404。
- `--no-web` 关闭 UI 托管，Bridge 只保留 API；编程方式启动时可用 `web: { distDir }` 指定其它产物目录，`web: false` 关闭。

## HTTP API

- `GET /api/health`：服务、协议版本、授权状态和能力（`sourceRead` / `sourceOpen`）。
- `GET /api/project/manifest` / `GET /api/project/package`：脱敏项目元数据，路径均为相对路径。
- `GET /api/report/stage/:stage` / `GET /api/report/summary` / `GET /api/report/decisions`：报告阶段、摘要和策略决策（支持过滤）。
- `GET /api/diagnostics` / `GET /api/config`：统一诊断和脱敏配置快照（配置需授权）。
- `GET /api/source/resolve` / `GET /api/source/read` / `POST /api/source/open`：源码映射、读取和编辑器打开（需授权，`allowOpen: false` 时返回 403）。
- `GET|POST /api/authorization/status|request|confirm|revoke`：授权生命周期。

Bridge 暴露的 `storage` 信息只用于桌面端卸载和数据管理；客户端不得直接读取 SQLite 或用户目录，应通过 Bridge API 获取脱敏数据。

HTTP 使用 `Authorization: Bearer <token>`；`allowedOrigins` 未命中时返回 403 且不下发 CORS 头。默认只允许 localhost / 127.0.0.1 来源。

## WebSocket API

连接 `ws://127.0.0.1:4173/source`，首帧发送 `hello` 携带 Token，认证成功后返回 `ready`。

- 请求响应：`source.resolve` / `source.read` / `source.open`，响应携带 `requestId`。
- 应用层心跳：客户端 `ping`，服务端 `pong`；超时（默认 45 秒）以 `4001` 关闭。
- 事件：`authorization.changed` / `report.updated` / `config.updated` / `source.changed`，事件只包含变更摘要，UI 收到后按需用 HTTP API 拉取数据。

## 安全边界

- 源码只允许项目根目录内、白名单匹配且扩展名受控的文件；越界返回结构化错误。
- 不返回绝对路径、配置源码、凭证或环境变量值。
- `source.open` 只调用 `code --goto` 或系统默认打开命令，不接受任意 shell 命令。
