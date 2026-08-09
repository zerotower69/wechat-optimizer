# Inspector `run` 命令实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 让已链接到 uni-app 消费工程的 `@uni-ku/bundle-optimizer-inspector` 可通过 `npx --no-install bundle-optimizer-inspector run` 生成并托管本地依赖图页面。

**架构：** 在 Inspector 内部增加一个仅服务单个离线 HTML 报告的 Node `http` 服务器。CLI 的 `run` 命令加载 `raw/core/final` 报告、写入报告 HTML、输出固定本地 URL，并保持进程运行；消费工程通过一个 npm script 调用已链接包的二进制文件。

**技术栈：** TypeScript、Node.js `http`、Vitest、tsdown、npm/npx 本地 bin 解析。

---

### 任务 1：本地报告服务

**文件：**
- 创建：`packages/bundle-optimizer-inspector/src/server.ts`
- 创建：`packages/bundle-optimizer-inspector/src/server.test.ts`
- 修改：`packages/bundle-optimizer-inspector/src/index.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
const server = await startVisualizationServer({ reportDir, port: 0 })
const response = await fetch(server.url)
expect(response.status).toBe(200)
expect(await response.text()).toContain('uni-app Bundle Optimizer Inspector')
await server.close()
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm --filter @uni-ku/bundle-optimizer-inspector test -- server.test.ts`

预期：FAIL，报错 `Cannot find module './server'`。

- [ ] **步骤 3：编写最少实现代码**

```ts
export async function startVisualizationServer(options: StartVisualizationServerOptions) {
  const html = createVisualizationHtml(createVisualizationModel(loadOptimizerReports(options.reportDir)))
  const server = createServer((request, response) => { /* only / and /index.html */ })
  await once(server.listen(options.port ?? 4173, options.host ?? '127.0.0.1'), 'listening')
  return { url, close: () => once(server.close(), 'close') }
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm --filter @uni-ku/bundle-optimizer-inspector test -- server.test.ts`

预期：PASS。

### 任务 2：CLI `run` 子命令

**文件：**
- 修改：`packages/bundle-optimizer-inspector/src/cli.ts`
- 修改：`packages/bundle-optimizer-inspector/README.md`

- [ ] **步骤 1：编写失败的 CLI 测试**

```ts
const server = await startVisualizationServer({ reportDir, port: 0 })
expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
await server.close()
```

- [ ] **步骤 2：实现 CLI 参数与进程生命周期**

```ts
if (command === 'run') {
  const server = await startVisualizationServer({ reportDir, port: Number(getOption('--port') ?? 4173) })
  console.log(`Visualization available at ${server.url}`)
}
```

- [ ] **步骤 3：更新使用说明**

```bash
npx --no-install bundle-optimizer-inspector run \
  --report-dir node_modules/.cache/uni-ku-bundle-optimizer
```

- [ ] **步骤 4：构建并手动启动**

运行：`pnpm --filter @uni-ku/bundle-optimizer-inspector build`，再使用 `node dist/cli.mjs run --report-dir <dir> --port 0` 启动。

预期：终端输出本地 URL，浏览器请求 `/` 返回 HTML，`/invalid` 返回 404。

### 任务 3：消费工程接入

**文件：**
- 修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/package.json`

- [ ] **步骤 1：链接已构建 Inspector**

运行：`pnpm link:app -- --app-dir <psy-sdk-uni> --package @uni-ku/bundle-optimizer-inspector`。

- [ ] **步骤 2：添加不联网的项目命令**

```json
"visualize:bundle": "npx --no-install bundle-optimizer-inspector run --report-dir node_modules/.cache/uni-ku-bundle-optimizer"
```

- [ ] **步骤 3：验证命令解析**

运行：`npx --no-install bundle-optimizer-inspector --help` 与 `npm run visualize:bundle -- --port 0`。

预期：本地链接 bin 被解析，不访问 npm registry，且打印可访问 URL。
