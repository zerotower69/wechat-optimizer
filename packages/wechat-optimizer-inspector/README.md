# @kaitow/wechat-optimizer-inspector

> [!TIP]
> 只读检查工具：读取优化插件输出的报告，提供静态可视化页面和线上 UI 客户端，不参与 Vite 分包决策。

`@kaitow/wechat-optimizer-inspector` 是优化报告的只读检查工具：

- **静态模式**：读取固定缓存目录，输出报告摘要和 HTML 依赖图页面。
- **线上模式**：作为 `@kaitow/wechat-optimizer-bridge` 的客户端，实时查看报告、配置、阶段图、策略决策、诊断和源码弹窗。在线 UI 页面由独立包 `@kaitow/wechat-optimizer-inspector-web`（Vue 3 + vue-router + TSX）实现，本包通过 `@kaitow/wechat-optimizer-inspector/client` 子入口向其导出浏览器安全的客户端逻辑。
- 不参与 Vite 构建，不修改源码或小程序产物。MCP 能力已拆分到独立的 `@kaitow/wechat-optimizer-mcp`。

## 包入口

- `@kaitow/wechat-optimizer-inspector`（主入口）：CLI、静态报告服务和 Node 侧逻辑，会引入 `node:fs` 等运行时依赖。
- `@kaitow/wechat-optimizer-inspector/client`（子入口）：浏览器安全的客户端导出（Bridge 客户端、路由模型、首页/分析数据装配、错误脱敏、源码弹窗状态、`RemoteInspectorApp`），供 web 包等前端构建使用；不要在 Node CLI 之外反向引用主入口。

## 关联的分包优化插件

真正参与 uni-app / Vite 构建、计算分包归属和搬迁 `node_modules` 的插件是独立的：

```text
@kaitow/wechat-optimizer
```

在小程序工程中安装并配置该插件：

```bash
pnpm add -D @kaitow/wechat-optimizer @kaitow/wechat-optimizer-core
```

```ts
import uni from '@dcloudio/vite-plugin-uni'
import Optimization from '@kaitow/wechat-optimizer'
import { defineInspectorConfig } from '@kaitow/wechat-optimizer-core'

export default {
  plugins: [
    uni(),
    Optimization({
      enabled: process.env.ZERO_WECHAT_OPTIMIZER !== 'false',
      configFile: 'inspector.config.ts',
    }),
  ],
}
```

项目根目录的 `inspector.config.ts` 必须配置受支持的 adapter ID；Core 会自动加载对应适配器，缺少配置文件或 adapter 时，启用优化器会直接报错：

```ts
export default defineInspectorConfig({
  adapter: 'uniapp-vite',
  optimizer: {},
})
```

业务选项写在工程根目录的 `inspector.config.ts`（见 `@kaitow/wechat-optimizer` README）。插件构建后会把报告写入 `node_modules/.cache/zero-wechat-optimizer/`，Inspector 再读取这些报告进行可视化和诊断。Inspector 本身不会替代或内置优化插件。

## 使用前提

在小程序工程根目录执行命令，并确保存在：

```text
node_modules/.cache/zero-wechat-optimizer/
```

## 🚀 CLI

```bash
npx wechat-inspector-legacy summary
npx wechat-inspector-legacy visualize
npx wechat-inspector-legacy visualize --output report.html
npx wechat-inspector-legacy run
npx wechat-inspector-legacy run --port 4174
```

首次执行时，`npx` 会使用 npm registry 中的 `@kaitow/wechat-optimizer-inspector` 包。已经安装到项目中的用户也可以直接执行 `wechat-inspector-legacy`。

Inspector 自动读取当前工作目录下的固定缓存目录，不再接受 `--report-dir`。如果使用本地构建包测试，请改用项目自身的 bin 链接，不要把工作区绝对路径写入业务工程。

`mcp` 子命令已废弃：执行时只打印迁移提示并以非零码退出，请改用 `@kaitow/wechat-optimizer-mcp`。

## 线上 UI（Bridge 客户端）

`wechat-inspector-legacy run` 只提供旧版静态报告服务；源码映射、授权和实时更新需要连接 Bridge：

本机开发可使用 `wechat-inspector web --no-auth` 跳过授权码。该选项只应与默认的 `127.0.0.1` 监听地址一起使用；绑定局域网或共享机器时应保留默认授权校验。

1. 在小程序工程启动 Bridge：

   ```bash
   npx wechat-inspector web --project-root /absolute/path/to/mini-program
   ```

2. 打开 Bridge 同源托管的在线 UI（`http://127.0.0.1:4173/`，由 `@kaitow/wechat-optimizer-inspector-web` 构建），输入终端输出的一次性授权码完成授权。
3. 连接成功后，UI 通过 Bridge HTTP API 展示项目清单、优化器配置、报告摘要、阶段图、策略决策和诊断；WebSocket 推送报告和配置变更事件，页面按需刷新。

路由与状态：

- `/`：首页总览，展示连接状态、报告摘要和策略决策统计。
- `/analysis`：图谱分析页，按需加载阶段图和跨分包引用。
- `/error`：Bridge 连接失败时的结构化错误页，提供诊断信息和重试。

未连接 Bridge 时，页面降级为离线静态报告视图；源码查看和编辑器打开仅在连接并授权后可用。

## 可视化内容

- `before / plan / after` 三阶段依赖图。
- 节点所属主包、分包和 npm 包信息。
- 跨分包引用和潜在公共依赖问题。
- 策略命中、策略冲突和公共回退信息。
- `wechat-size.before.json` 与 `wechat-size.after.json` 的包体积对比。

## MCP（已迁移到 @kaitow/wechat-optimizer-mcp）

MCP Server 现在是独立包 `@kaitow/wechat-optimizer-mcp`：默认直接调用 `@kaitow/wechat-optimizer-core` 读取报告和源码映射，不启动 Bridge，也不依赖 Inspector。工具、Resources 和 Prompt 清单见该包 README。

### Claude Desktop / Cursor 配置

在 MCP 客户端配置文件的 `mcpServers` 中加入：

```json
{
  "mcpServers": {
    "zero-wechat-optimizer": {
      "command": "npx",
      "args": [
        "-y",
        "--package",
        "@kaitow/wechat-optimizer-mcp",
        "wechat-inspector-mcp",
        "--project-root",
        "/absolute/path/to/mini-program"
      ]
    }
  }
}
```

`--project-root` 必须指向小程序工程根目录（报告位于其 `node_modules/.cache/zero-wechat-optimizer/`）。不要填写 `packages/wechat-optimizer-mcp` 的源码目录，也不要填写 `dist/build/mp-weixin`。

### 本地 workspace 测试配置

如果还没有发布 npm 包，可以先在工作区构建并链接 MCP 包：

```bash
pnpm build
pnpm link:app -- --app-dir /absolute/path/to/mini-program \
  --package @kaitow/wechat-optimizer-mcp
```

```json
{
  "mcpServers": {
    "zero-wechat-optimizer-local": {
      "command": "pnpm",
      "args": [
        "exec",
        "wechat-inspector-mcp",
        "--project-root",
        "/absolute/path/to/mini-program"
      ]
    }
  }
}
```

默认端口 `4173` 被占用时，Bridge 和静态服务都可以使用 `--port 0` 或指定其他端口。

> [!CAUTION]
> Inspector 的结论来自构建报告和静态产物。它可以发现跨分包引用风险，但不能替代微信开发者工具或真机运行验证。

## 🙏 致谢

本工具服务于 `@kaitow/wechat-optimizer`，而优化插件的基础能力来源于 [uni-ku/bundle-optimizer](https://github.com/uni-ku/bundle-optimizer)。感谢上游项目及原作者对 uni-app 分包优化的开源贡献。
