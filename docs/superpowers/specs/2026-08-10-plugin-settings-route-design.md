# Plugin Settings Route 设计规格

**日期：** 2026-08-10

**状态：** 已完成交互评审，待实现计划

**范围：** Inspector `/settings` 路由、Core 有效配置服务、Bridge 设置 API 与重建协调

> **后续设计修订：** 项目构建设置、重新分析、构建任务和进度展示以 [内置双构建分析流水线设计规格](./2026-08-10-integrated-analysis-pipeline-design.md) 为准。本文件中的 `bridge.rebuildScript`、单次重新构建 API 和相关执行流程不再采用。

## 1. 背景与边界

项目已能通过 `inspector.config.ts/mts/mjs/js` 定义插件配置，Bridge 也已提供受授权保护的 `GET /api/config` 脱敏读取能力。但当前前端没有设置路由，Bridge 没有写入 API，优化插件与 Bridge 也没有共享“基础配置 + 项目覆盖”的统一合并语义。

本设计新增受授权保护的 `/settings` 路由，用白名单表单动态管理插件全局配置。它不直接改写可执行的 `inspector.config.*`，而是写入独立 JSON 覆盖文件。

Graph 页面的节点数、物理动画、流光和颜色等视觉偏好不属于插件全局配置。它们继续由 Graph 页面的居中弹窗管理，并按项目隔离保存在当前浏览器 `localStorage` 中。

## 2. 候选方案

### 2.1 Core 统一有效配置服务（采用）

Core 负责基础配置、JSON 覆盖、白名单校验、来源跟踪和最终合并。Bridge 和优化插件使用同一服务，确保设置页展示值与实际运行值一致。边界最清晰，也最容易测试。

### 2.2 Bridge 自行合并覆盖

Core 仍只加载 `inspector.config.*`，Bridge 在返回页面数据时自行合并 JSON。实现较快，但优化插件不会自然读取同一套最终配置，可能出现“页面显示已生效，实际构建未使用”的偏差。

### 2.3 通用 JSON Patch API

前端可发送任意 JSON Patch，扩展性最高。但它难以稳定限制危险字段，也不能自然提供字段说明、生效方式和类型安全表单。首期不采用。

## 3. 配置文件与合并规则

项目根目录新增：

```text
inspector.overrides.json
```

配置优先级固定为：

```text
包内默认值 < inspector.config.* < inspector.overrides.json
```

Core 新增以下独立能力：

- `loadEffectiveInspectorConfig()`：返回基础配置、覆盖配置、有效配置、字段来源、revision 和诊断。
- `validateInspectorOverrides()`：按 schema 白名单验证类型、范围、枚举、路径与敏感性。
- `writeInspectorOverrides()`：在项目根内创建临时文件，完成 `fsync` 后原子替换目标文件。
- `clearInspectorOverrides()`：删除覆盖文件并返回重新计算的有效配置。

revision 由规范化覆盖内容和基础配置文件元数据生成。任何写入必须携带客户端最后读取的 revision，不匹配时拒绝保存。

合并时对象按 schema 深度合并，数组整体替换。`PUT` 传递完整覆盖对象：字段缺失表示删除该覆盖并回退基础值；`null` 只在 schema 明确声明 nullable 时有效。

## 4. 字段 Schema 与生效等级

字段 schema 由 Core 定义，不由前端硬编码。每个字段提供键路径、类型、默认值、校验规则、说明、Tab、表单控件、是否可编辑与生效等级。

生效等级：

- `immediate`：保存完成后由 Bridge 运行时配置快照立即使用。
- `rebuild`：覆盖文件立即保存，优化插件在下次构建或开发服务重启后使用。
- `restart`：覆盖文件立即保存，新值在 Bridge 重启后使用。

首期可编辑白名单：

- `optimizer.features.*` — `rebuild`
- `optimizer.chunkPriority` — `rebuild`
- `optimizer.mainPackage.modules` / `optimizer.mainPackage.dependencies` — `rebuild`
- `optimizer.dependencies.exclude` / `optimizer.dependencies.shared` — `rebuild`
- `optimizer.experimental.copyToSubpackages` — `rebuild`
- `source.allowRead` / `source.allowOpen` / `source.maxFileSize` — `immediate`
- `bridge.watch` — `immediate`
- `bridge.host` / `bridge.port` / `bridge.allowedOrigins` / `bridge.web` — `restart`
- `analysis.adapter` — `immediate`
- `analysis.build.baseline` / `analysis.build.optimized` — `immediate`
- `analysis.outputDir` — `immediate`
- `analysis.budgets.*` — `immediate`
- `mcp.allowMutations` / `mcp.allowGitMutations` — `restart`

函数策略、未知扩展字段、密钥、token、密码、环境变量和私钥只读且按现有脱敏规则显示。

## 5. Bridge API

所有设置读写和分析 API 都必须通过现有一次性授权会话。

### 5.1 设置 API

- `GET /api/settings`：返回脱敏基础配置、覆盖值、有效值、字段来源、schema、诊断和 revision。
- `PUT /api/settings`：请求体为 `{ revision, overrides }`，校验 revision 和完整白名单覆盖对象，原子写入后返回新的有效配置与需要 `rebuild/restart` 的变更列表。
- `DELETE /api/settings`：请求体为 `{ revision }`，校验 revision 后清空覆盖文件，返回新的有效配置。
- 现有 `GET /api/config` 保留兼容，不承担编辑协议。

保存成功后 Bridge 广播 `config.updated`，携带 revision、变更字段路径和生效等级，不广播完整配置值。

### 5.2 分析 API

- `POST /api/analysis/run`：接受当前设置 revision，按已保存的适配器构建计划启动完整双构建，不接受临时命令、参数或环境变量。
- `GET /api/analysis/status`：返回缓存可信度、门禁状态和当前阶段。
- `POST /api/analysis/cancel`：取消当前任务，不发布任何中间报告。

完整 API、状态机和公开适配器协议以双构建分析流水线规格为准。

## 6. `/settings` 前端路由

路由定义：

```ts
{
  path: '/settings',
  name: 'settings',
  component: SettingsView,
  meta: { title: '全局设置', requiresAuthorization: true },
}
```

未授权时，`/settings` 只渲染现有的一次性授权解锁界面，不请求配置内容。授权完成后在同一路由内加载设置页，无需跳转第二条路由。

顶部全局导航增加“全局设置”，与“总览”和“Graph 分析”并列。页面包含：

- **优化器 Tab：** 功能开关、Chunk 优先级、主包模块与依赖列表、共享/排除依赖。
- **源码与 Bridge Tab：** 源码读取/打开范围、最大文件大小、Bridge 监听和网络。
- **项目构建 Tab：** 适配器、基线构建、优化构建、微信小程序最终输出目录和配置验证。
- **有效配置 Tab：** 只读展示脱敏最终配置，每个字段标记默认、基础文件或覆盖来源。
- **诊断 Tab：** 显示配置缺失、解析、白名单、迁移和重启待生效问题。

每个可编辑字段显示“立即生效 / 下次构建 / 重启后生效”标记。页面右侧解释默认、基础配置和项目覆盖三层来源。底部固定显示未保存数量、“放弃更改”和“保存覆盖配置”。

Graph 页面配置不在该路由出现。

## 7. 保存与重新分析

保存使用页面草稿。只有点击保存才调用 `PUT /api/settings`；离开页面时存在草稿必须确认。

如果保存响应包含 `rebuild` 变更，配置成功写入后弹出二次确认：

- 列出需要重新分析的字段与变更摘要。
- 「稍后重新分析」关闭弹窗，不回滚已保存配置，当前报告标为 `stale`。
- 「立即重新分析」调用 `POST /api/analysis/run`，进入 `/loading` 流水线。

分析任务始终使用已保存并通过 revision 校验的设置。Vite + uni-app 由内置适配器生成零配置双构建计划；微信原生首期要求用户在项目构建 Tab 配置基线、优化两个阶段。页面不再选择单个 `package.json` script，也不尝试重启活动开发服务替代正式构建。

构建进度和结果通过 WebSocket 推送。同一项目同时只允许一个分析任务，重复请求返回已有 task ID。完整报告发布前，结果路由统一由 `/loading` 门禁拦截。

## 8. 授权与安全

- `/settings` 在授权前不请求、缓存或渲染配置内容。
- API 只接受 schema 白名单覆盖，拒绝 prototype pollution 键、未知字段和越界路径。
- 覆盖文件只能写入已解析项目根下的固定文件名。
- 前端不能向分析启动 API 传递临时命令、参数或环境变量。
- 项目构建设置按 schema 保存程序与参数数组；Bridge 校验 revision、适配器和项目根路径后使用 `shell: false` 执行。
- 构建输出在返回前使用现有路径/密钥脱敏逻辑且限制总长度。
- 临时报告和任务状态只能写入当前项目缓存目录。

## 9. 异常与并发处理

- 基础配置无效：页面显示诊断且基础值只读，仍可修复或清空合法覆盖。
- 覆盖校验失败：返回逐字段错误，不写入文件。
- revision 冲突：返回 `409`，要求重新加载，不静默覆盖。
- 原子写入失败：保留旧文件并返回文件系统错误。
- 授权失效：保存与分析启动停止，重新解锁后保留本地页面草稿。
- 外部配置变化：无草稿时自动刷新；有草稿时提示比较与重新加载。
- 构建配置无效：停留在 `/loading` 并提供项目构建设置入口，不启动单阶段任务。
- 任一构建失败：保留已保存配置和旧报告文件，不发布新报告，展示失败阶段、退出码和脱敏限长日志。

## 10. 测试策略

### 10.1 Core

- 三层配置合并、字段来源和 revision 稳定性。
- 白名单、类型、枚举、范围、路径和敏感字段校验。
- 原子写入成功/失败、清空覆盖和旧版覆盖迁移。

### 10.2 Bridge

- 设置 API 授权、脱敏、读取、保存、删除和 revision 冲突。
- `config.updated` 事件仅包含元数据。
- 立即生效运行时快照、Bridge 重启待生效状态。
- 双构建分析启动、取消、单任务互斥、阶段状态和进度推送。

### 10.3 Web

- `/settings` 授权门、顶部导航和刷新恢复。
- Tabs、schema 表单、字段来源、生效等级、诊断和只读有效配置。
- 草稿、字段错误、放弃修改、离开确认和外部更新冲突。
- 保存 rebuild 字段后的二次确认、稍后分析、立即分析和 `/loading` 跳转。
- Graph 页面偏好仅使用按项目隔离的 `localStorage`，不出现在 `/settings` 或覆盖文件中。

### 10.4 安全测试

- 拒绝未授权读写、prototype pollution、路径穿越、任意字段和敏感值泄漏。
- 拒绝分析启动 API 传入临时命令、参数和环境变量。
- 拒绝越界程序、工作目录、产物目录、过期 revision 和伪造任务响应。

## 11. 验收标准

1. 应用顶部导航存在受授权保护的 `/settings` 全局设置路由。
2. 页面可区分默认值、`inspector.config.*` 基础值、`inspector.overrides.json` 覆盖值和最终有效值。
3. 编辑只能写入 Core schema 允许的白名单字段，不改写基础可执行配置文件。
4. 每个字段清晰标记立即、下次构建或 Bridge 重启生效。
5. 保存 rebuild 字段后弹出二次确认，可稍后分析或立即启动完整双构建。
6. 立即分析进入 `/loading`，完整报告发布前不能访问任何结果路由。
7. 任何保存使用 revision 并发控制和原子文件替换。
8. Graph 页面配置弹窗与 `/settings` 字段、持久化和导航完全分离。

## 12. 非目标

- 不在网页中直接改写 `inspector.config.ts/mts/mjs/js`。
- 项目检查页只在不存在任何 `inspector.config.*` 时允许基于结构化模板创建一次 `inspector.config.js`；该能力不得覆盖、重写或追加已有配置。
- 不提供可写的通用 JSON 或 JavaScript 编辑器。
- 不允许从前端提交或执行任意 shell 命令。
- 不将 Graph 页面视觉偏好写入项目覆盖文件。
- 不为 `restart` 字段自动重启 Bridge，避免当前授权会话和页面连接被意外中断。
