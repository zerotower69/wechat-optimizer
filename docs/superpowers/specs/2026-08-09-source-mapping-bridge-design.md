# Source Mapping and Local Bridge Design

## 1. Goal

为 uni-app Optimizer Inspector 增加节点到原始项目文件的映射能力，并支持在线 UI 通过本地 Bridge 查看源码、读取项目元数据、展示生效配置和打开本地编辑器。

目标能力：

- 依赖图节点映射到主包、分包或 `node_modules` 中的原始文件。
- 首次使用时授权整个项目根目录。
- 通过 WebSocket 获取源码内容，并支持心跳、重连和实时变更通知。
- 源码弹窗支持文件信息、包版本、行列定位和代码展示。
- 优先使用 VS Code 打开文件，失败后回退系统默认编辑器。
- 在线 UI 与 MCP 独立发布，底层复用同一套 Core 能力。

## 2. Package Boundaries

```text
@zero/wechat-optimizer-core
        ├── @zero/wechat-optimizer
        ├── @zero/wechat-optimizer-bridge
        ├── @zero/wechat-optimizer-inspector
        └── @zero/wechat-optimizer-mcp
```

### `@zero/wechat-optimizer-core`

提供配置加载、配置校验、报告模型、节点映射、项目元数据、路径白名单、源码读取和编辑器命令生成等纯能力。Core 不负责 HTTP、WebSocket 或 MCP Transport。

### `@zero/wechat-optimizer`

仅提供 Vite/uni-app 构建期优化插件。`vite.config.*` 只注册插件和传入插件级控制参数，不再传入优化业务策略。

### `@zero/wechat-optimizer-bridge`

本地运行的 HTTP + WebSocket 服务，负责项目根目录授权、Origin 校验、Token 会话、源码读取、实时报告通知和本地编辑器打开。

### `@zero/wechat-optimizer-inspector`

可线上部署的 UI。用户输入本地 Bridge 地址后连接服务，不直接访问文件系统，不直接执行 MCP。

### `@zero/wechat-optimizer-mcp`

独立 MCP 适配器。默认直接调用 Core，不强制启动 Bridge；需要和在线 UI 共用会话时可增加 Bridge Client 模式。

## 3. Configuration

项目根目录约定一个配置文件：

```text
inspector.config.ts
inspector.config.mts
inspector.config.mjs
inspector.config.js
```

同一项目同时存在多个候选文件时直接报错。`configFile` 使用相对项目根目录的路径解析。

### Vite plugin control options

```ts
Optimization({
  enabled: true,
  configFile: 'inspector.config.ts',
})
```

- `enabled: false`：完全关闭插件，不读取配置、不生成报告、不修改分包。
- `enabled` 省略或为 `true`：加载并执行配置文件。
- `configFile`：仅覆盖配置文件位置。
- `features`、`mainPackage`、`dependencies`、`experimental`、`chunkPriority`、`report`、`logger`、`logToFile` 等既有优化字段可以继续从 `Optimization({...})` 传入，作为兼容回退。
- 当 `inspector.config.*` 存在时，配置文件中的 `optimizer` 字段优先；直接传入的业务字段只补齐未配置字段，并输出迁移提示。
- 不存在配置文件但传入既有业务字段时，插件继续执行原有分包能力，避免阻塞正在施工的小程序项目。
- 找不到配置文件时不执行优化策略，并输出明确提示。

### Config shape

优化字段复用现有 Optimizer options 名称，不重新命名：

```ts
export default defineInspectorConfig({
  optimizer: {
    features: {
      packageSplit: true,
      asyncImport: true,
      asyncComponent: true,
    },
    chunkPriority: 'user',
    mainPackage: {
      modules: [],
      dependencies: [],
    },
    experimental: {
      copyToSubpackages: [],
    },
    dependencies: {
      strategy: [],
      exclude: [],
      shared: [],
    },
    report: {
      graph: { before: true, plan: true, after: true },
      decisions: true,
    },
    logger: {
      debug: [],
      summary: true,
    },
    logToFile: false,
  },
  source: {
    allowRead: ['src/**', 'package.json', 'pages.json'],
    allowOpen: true,
  },
  bridge: {
    port: 4173,
    allowedOrigins: [],
    heartbeat: {
      interval: 15_000,
      timeout: 45_000,
      reconnect: true,
      reconnectDelays: [1_000, 2_000, 5_000, 10_000, 30_000],
    },
  },
})
```

配置文件允许本地动态代码、`defineInspectorConfig()` 和导入。配置只在本地 CLI/插件进程中执行；线上 UI 只能读取脱敏后的最终配置快照。配置非法时使用默认值并输出配置诊断，不能静默改变策略。

## 4. HTTP API

### Existing page endpoint

`GET /` 和 `GET /index.html` 保留为 UI 入口。现有静态报告服务作为兼容能力保留，但新在线 UI 使用 Bridge API。

### `GET /api/health`

新增。返回服务、协议版本、项目授权状态和能力列表，不返回绝对路径。未授权仍返回 `200`，服务不可用返回 `503`。

### `GET /api/project/manifest`

新增。返回项目名称、包管理器、主包、分包、版本、配置文件来源、报告阶段和授权状态。路径均使用相对项目根目录的形式。

### `GET /api/report/stage/:stage`

新增。`:stage` 只允许 `before`、`plan`、`after`。返回标准化 `VisualizationStage`，包括 `nodes`、`links`、`diagnostics` 和 `summary`。报告不存在返回 `404`。

### `GET /api/report/summary`

新增。返回阶段统计、包体积前后对比、策略决策汇总和微信分析可用性。字节数使用整数，由 UI 负责格式化。

### `GET /api/report/decisions`

新增。返回策略命中、冲突、fallback、排除和主包保留结果。支持 `packageName`、`strategyName`、`status`、`subpackage` 过滤。

### `GET /api/diagnostics`

新增。统一返回配置、授权、源码映射、虚拟模块、分包规范、策略、报告和微信分析诊断。诊断拥有稳定 `id`，支持 `level`、`kind`、`stage`、`package` 过滤。`undefined` 和无法回溯虚拟模块只能作为可解释 warning。

### `GET /api/config`

新增。返回最终生效的 Inspector/Optimizer 配置快照，包含配置来源；自动脱敏 Token、密码、私钥和环境变量值，不返回配置文件完整源码。

### `GET /api/project/package`

新增。按相对 `path` 或 `packageName` 读取单个 `package.json` 的脱敏详情，并返回包的使用分包、模块数和关系数。

### `GET /api/source/resolve?nodeId=...`

新增。将图节点映射到原始文件位置，返回相对路径、行列、作用域、分包、npm 包和版本。无法回溯时返回 `resolved: false` 及原因，不把 `undefined` 当作错误。

### `GET /api/source/read`

新增。优先使用 `nodeId`，兼容使用相对 `path`。返回源码内容、语言、行数、大小和焦点行列。支持按行读取，超出大小限制返回 `413`。

### `POST /api/source/open`

新增。接收 `nodeId` 或 `path`、行列和 `mode`。`preferred` 优先 VS Code，失败回退系统默认编辑器；`vscode` 和 `system` 可强制指定。禁止传入任意 shell 命令。

### Authorization API

新增：

```text
GET  /api/authorization/status
POST /api/authorization/request
POST /api/authorization/confirm
POST /api/authorization/revoke
```

首次使用由 Bridge 终端显示一次性授权码，UI 提交授权码后获得当前 Bridge 会话 Token。授权范围为项目根目录，默认有效期 5 分钟用于授权码，Bridge 重启或撤销后 Token 失效。

## 5. WebSocket API

连接：

```text
ws://127.0.0.1:4173/source
```

Token 不放在 URL Query。连接建立后首帧发送 `hello` 和 Token，认证成功后服务端返回 `ready`。

支持请求响应：

```text
source.read
source.resolve
source.open
```

支持事件：

```text
authorization.changed
report.updated
config.updated
source.changed
```

### Heartbeat

默认值：

```ts
heartbeat: {
  interval: 15_000,
  timeout: 45_000,
  reconnect: true,
  reconnectDelays: [1_000, 2_000, 5_000, 10_000, 30_000],
}
```

客户端发送应用层 `ping`，Bridge 返回 `pong`；45 秒未收到有效响应则关闭连接。UI 按配置进行递增重连。参数可由 `inspector.config.*` 调整，UI 只使用 Bridge 返回的最终值。

### Live updates

Bridge 只监听报告缓存、配置文件、`package.json`、`pages.json` 和分包 package manifest。收到变化后推送事件，UI 再主动请求相关 HTTP API，不在事件中推送完整大报告。

## 6. Authorization and Security

- HTTP 使用 `Authorization: Bearer <session-token>`。
- WebSocket 首帧 `hello` 携带 Token。
- Token 只保存在 UI 内存，默认有效期 30 分钟。
- `allowedOrigins` 控制线上 UI 来源；默认只允许 localhost 和 127.0.0.1。
- HTTP CORS 和 WebSocket `Origin` 都必须校验。
- 目录授权只允许项目根目录及白名单路径。
- 默认允许源码扩展名：`.vue`、`.ts`、`.js`、`.json`、`.scss`、`.css`。
- 不返回绝对路径、配置源码、凭证和任意环境变量。
- `source.allowOpen` 控制是否允许打开本地编辑器。

## 7. MCP Tools

### Existing tools retained and extended

- `inspect_dependency_graph`：增加包、分包、作用域、关系类型过滤和可选源码映射。
- `compare_optimization_stages`：增加体积对比和源码映射计数。
- `find_cross_subpackage_references`：增加过滤和源码位置。
- `get_strategy_decisions`：增加状态、分包、版本、命中规则和冲突解释。

### New tools

- `inspect_project_manifest`
- `resolve_source_location`
- `read_source_file`
- `open_source_file`
- `inspect_package_manifest`
- `inspect_optimizer_config`
- `inspect_diagnostics`

所有读取工具只读；`open_source_file` 是本机 UI 副作用能力，受 `source.allowOpen` 控制。

### MCP Resources

保留：

```text
optimizer://reports/<project>/<before|plan|after>
optimizer://reports/<project>/summary
```

新增：

```text
optimizer://project/<project>/manifest
optimizer://project/<project>/config
optimizer://project/<project>/diagnostics
optimizer://project/<project>/package/<encoded-package-path>
```

源码内容不作为 Resource 暴露，使用 `read_source_file` 工具按需读取。

### MCP Prompt

扩展现有 `diagnose_subpackage_optimization`，按以下顺序执行：

```text
inspect_project_manifest
inspect_optimizer_config
inspect_dependency_graph
compare_optimization_stages
find_cross_subpackage_references
get_strategy_decisions
inspect_diagnostics
resolve_source_location
read_source_file
```

该 Prompt 只读分析，不执行构建、不修改配置、不修改源码。

## 8. CLI

新增 Bridge 命令：

```bash
npx wechat-inspector run \
  --project-root /path/to/project \
  --host 127.0.0.1 \
  --port 4173
```

保留独立 MCP CLI，默认直接调用 Core。旧 `wechat-inspector-legacy run` 保留兼容，并提示迁移到 Bridge + 在线 UI。

## 9. Validation

- Core 单测：配置、路径、安全、节点映射、包版本、Token、编辑器命令。
- Bridge 集成测试：HTTP 状态码、CORS、Origin、授权码、Token、WebSocket 心跳和事件。
- MCP 测试：现有工具兼容、新工具、Resource、Prompt 和只读/副作用标记。
- UI E2E：地址连接、授权码、源码弹窗、编辑器打开、自动刷新、断线重连。
- 使用 `psy-sdk-uni` 真实报告验证。

## 10. Explicit Non-goals

- 不提供构建触发接口。
- 不提供任意目录浏览或任意文件读取。
- 不允许 UI/MCP 修改配置和源码。
- 不把完整源码写入优化报告。
- 不把在线 UI 与 MCP Transport 强耦合。

## 11. Online Inspector Routes

线上 Inspector 使用三个稳定路由：

```text
/          Home Dashboard
/analysis  Dependency Analysis
/error     Connection Error
```

### `/` Home Dashboard

主页只展示统计总览，不展示完整依赖图：

- 项目名称、包管理器、配置文件状态。
- 主包/分包数量。
- 优化前后总体积、减少体积和变化百分比。
- 各包体积柱状图和包体积占比环形图。
- 策略命中、冲突和 fallback 数量。
- Bridge、WebSocket 和项目授权状态。
- `Open Analysis` 进入 `/analysis`。

### `/analysis` Dependency Analysis

分析页承载详细分析能力：

- 依赖图和全屏/截图导出。
- Package Explorer、Modules、Relations。
- 节点源码映射、源码弹窗和 `Open in local editor`。
- 策略决策、跨分包引用和统一诊断。
- 返回入口回到 `/`，不在主页重复完整依赖图。

### `/error` Connection Error

Bridge 连接、授权、协议协商或 WebSocket 失败时跳转到 `/error`，页面展示：

- 错误类型、HTTP 状态码或 WS 错误码。
- Bridge 地址和可读错误信息。
- 自动重连尝试状态。
- `Retry` 和 `Back to Home`。
- `Copy diagnostic`，但不得包含 Token、绝对路径、堆栈和敏感配置。

连接状态流程：

```text
输入 Bridge 地址
  → health / protocol check
  → 成功：进入 /
  → 失败：进入 /error
  → Retry 成功：回到 /
  → Open Analysis：进入 /analysis
```

路由状态类型固定为：

```ts
type AppRoute = '/' | '/analysis' | '/error'
```

### Route loading rules

- Home 首次加载 `manifest`、`summary`、`config` 和 `health`。
- Analysis 按需加载当前 stage、decisions、diagnostics 和节点详情。
- Error 页面只保存结构化 `ConnectionError`，不保存完整响应体。
- 连接成功后刷新页面不得要求用户重新输入 Bridge 地址，地址可以保存在当前会话内存中；Token 不写入 `localStorage`。
- Bridge 不可用时，Home 不显示伪造统计；直接进入 Error 页面。

## 12. Non-blocking Rollout for the Mini Program

插件改造不得阻塞 `psy-sdk-uni` 的持续施工。新能力默认关闭，稳定构建链路优先。

### Default behavior

- 小程序默认继续使用当前稳定的 `@zero/wechat-optimizer` 配置和本地包。
- 新的源码映射、Bridge、在线 Inspector 和 MCP 能力不自动加入 `build:mp-weixin` 主链路。
- 新插件能力通过显式环境变量或 `Optimization({ enabled: true })` 开启。
- 未开启时不读取 `inspector.config.*`，不启动 Bridge，不生成源码映射数据。

### Failure isolation

- Inspector、Bridge、MCP 启动失败不影响 uni-app 构建。
- 报告读取、源码映射或可视化加载失败只影响对应诊断能力，不修改构建产物。
- 配置解析失败时新能力保持关闭，并输出迁移/配置错误；不自动执行未知默认策略。
- 小程序构建失败仍按 uni-app、Vite 或微信构建错误处理，不由 Inspector 吞掉。

### Release and rollback

- 每次切换前先构建版本化 `.tgz` 备份，保存到小程序项目的本地备份目录。
- 通过显式包版本或本地 tarball 切换，不覆盖现有软链接和业务配置。
- 新版本至少完成类型检查、包构建、Inspector 测试和真实小程序构建后，才允许作为候选版本。
- 任何阶段发现问题，都可以恢复上一份 tarball 或重新执行项目的本地链接命令。
- 不在小程序业务目录中复制插件源码；业务项目只保留可回退的 npm 包备份和必要配置。

### Validation gates

候选版本必须分别验证：

1. `psy-sdk-uni` 原有构建命令仍可执行。
2. 新插件关闭时构建结果与当前稳定基线一致。
3. 新插件开启时完成报告、Inspector 和微信产物分析。
4. 关闭新插件后无需修改业务代码即可恢复稳定路径。
