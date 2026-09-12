# @kaitow/wechat-optimizer-inspector-web

> [!TIP]
> Vue 3 + vue-router + TSX 构建的在线 Inspector 前端。由 `@kaitow/wechat-optimizer-bridge` 同源托管，连接 Bridge 查看报告、策略决策、诊断和源码。

`@kaitow/wechat-optimizer-inspector-web` 是 Inspector 的在线 UI：

- 技术栈：Vue 3.5 + vue-router 4 + TSX（`@vitejs/plugin-vue-jsx`）+ Vite 6，全部页面使用 TSX 编写，便于直接阅读和修改。
- 所有业务逻辑（Bridge 客户端、路由模型、报告/分析数据装配、错误脱敏）来自 `@kaitow/wechat-optimizer-inspector/client` 子入口；本包只负责视图和状态。
- 不参与 Vite 分包决策，不读取本地文件，不修改源码或产物。

## 使用方式

### 方式一：由 Bridge 托管（推荐）

构建后启动 Bridge，浏览器直接访问 Bridge 地址即可：

```bash
pnpm --filter @kaitow/wechat-optimizer-inspector-web build
npx wechat-inspector run --project-root /absolute/path/to/mini-program --host 127.0.0.1 --port 4173
```

打开 `http://127.0.0.1:4173/`，输入终端输出的一次性授权码完成授权。UI 与 API 同源，无跨域配置。

### 方式二：本地开发服务器

```bash
pnpm --filter @kaitow/wechat-optimizer-inspector-web dev
```

默认在 `http://127.0.0.1:5173/` 启动，`/api` 和 `/source`（WebSocket）代理到 `http://127.0.0.1:4173` 的 Bridge。可用环境变量 `INSPECTOR_WEB_BRIDGE` 覆盖目标地址。

生产构建默认将依赖打入本地，保证 Bridge 离线可用。需要降低首屏包体时可显式启用 CDN 模式（当前外置 Vue 和 vue-router）：

```bash
INSPECTOR_WEB_ASSET_MODE=cdn pnpm build
```

CDN 模式依赖外网和 jsDelivr，不适用于内网、离线或需要完全可复现静态资源的部署环境。

## 路由

| 路由 | 页面 | 说明 |
| --- | --- | --- |
| `/` | `HomeView` | 总览：连接状态、报告摘要、策略决策表、包体积对比 |
| `/analysis` | `AnalysisView` | 阶段图分析：`before / plan / after` 切换、跨分包引用、客户端过滤 |
| `/error` | `ErrorView` | Bridge 连接失败的结构化错误页（脱敏诊断 + 复制 + 重试） |

路由使用 history 模式；Bridge 托管时对非 `/api/`、非 `/source` 的 GET 请求做 SPA fallback。

## 目录结构

```text
src/
├── main.tsx                  # 应用入口，挂载 router
├── App.tsx                   # 布局：StatusBar + RouterView + SourceModalHost
├── router.ts                 # vue-router 路由定义
├── styles.css                # 暗色主题全局样式
├── pages/                    # 三个路由页面（TSX）
├── components/               # StatusBar / AuthGate / DecisionTable / DiagnosticsList / SizeComparisonTable / SourceModalHost
├── state/
│   ├── bridge.ts             # 响应式 store：封装 RemoteInspectorApp，管理授权阶段和实时事件
│   ├── token.ts              # Token 的 localStorage 持久化
│   └── source-modal.ts       # 源码弹窗状态
└── lib/format.ts             # 字节/百分比/时间/路径格式化
```

## 授权流程

1. 启动 Bridge 时终端打印一次性授权码（约 5 分钟有效）。
2. UI 首屏显示授权门（AuthGate），输入授权码后调用 `POST /api/authorization/confirm` 换取会话 Token。
3. Token 保存在 `localStorage`（键 `wechat-inspector-token`），后续 HTTP 请求携带 `Authorization: Bearer`，WebSocket `hello` 帧同样使用该 Token。
4. Bridge 重启或授权码刷新后旧 Token 失效，UI 会回到授权门重新取码。

## 开发

```bash
pnpm --filter @kaitow/wechat-optimizer-inspector-web build      # 构建到 dist/
pnpm --filter @kaitow/wechat-optimizer-inspector-web test       # vitest 单元测试
pnpm typecheck:web                                            # tsc 类型检查（不检查 *.test.ts）
```

修改 `@kaitow/wechat-optimizer-inspector` 的 `client` 逻辑后，需要先重新构建 inspector 包再构建本包。

## 安全边界

- UI 只通过 Bridge 的 HTTP / WebSocket API 获取数据，无法直接读取项目文件。
- 错误页会脱敏：不展示 Token、绝对路径和堆栈细节。
- 源码弹窗内容来自 Bridge 白名单校验后的文件片段，仅用于查看，不提供编辑能力。
