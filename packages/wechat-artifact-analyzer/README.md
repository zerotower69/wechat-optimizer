# @kaitow/wechat-artifact-analyzer

> [!TIP]
> 只读分析微信小程序构建产物，用于生成优化前后的真实包体积快照。

微信小程序构建产物分析工具。它只读取 `dist/build/mp-weixin` 中的文件和 `app.json`，统计主包、分包的文件数与字节数，并生成 Inspector 可消费的 JSON 报告。

## 工具关系

本包只负责分析已经生成的小程序产物。负责实际分包优化的插件是：

```text
@kaitow/wechat-optimizer
```

负责依赖图可视化和线上 UI 的是：

```text
@kaitow/wechat-optimizer-inspector
```

提供 MCP 工具、Resources 和 Prompt 的是独立包：

```text
@kaitow/wechat-optimizer-mcp
```

推荐流程是：先在 Vite 中配置 `@kaitow/wechat-optimizer`，再使用本包生成 `before / after` 包体快照，最后使用 Inspector 对比结果。

## 🚀 CLI

分析关闭优化时的产物：

```bash
npx zero-wechat-analyze analyze \
  --artifact-dir dist/build/mp-weixin \
  --snapshot before
```

分析开启优化时的产物：

```bash
npx zero-wechat-analyze analyze \
  --artifact-dir dist/build/mp-weixin \
  --snapshot after
```

检查微信官方工具是否安装：

```bash
npx zero-wechat-analyze doctor
```

报告固定写入：

```text
node_modules/.cache/zero-wechat-optimizer/wechat-size.before.json
node_modules/.cache/zero-wechat-optimizer/wechat-size.after.json
```

## 分析内容

- 读取 `app.json` 的 `pages`、`subpackages` / `subPackages`。
- 按分包根目录归类文件。
- 统计每个包的文件数和总字节数。
- 输出主包、分包和整体体积。
- 检查 `miniprogram-ci`、`miniprogram-automator` 是否可用。

该工具不会执行微信上传、不会修改构建文件，也不会替代微信开发者工具的真实运行时验证。`officialTools` 字段只表示可选工具是否能被当前 Node.js 环境加载。

> [!CAUTION]
> `doctor` 仅检测 `miniprogram-ci` 与 `miniprogram-automator` 是否可加载；当前版本不会调用它们上传、预览或自动启动小程序。

## 正确的前后对比流程

不要对同一份产物连续生成两次快照。应分别执行一次关闭优化构建和一次开启优化构建：

```bash
npm run build:mp-weixin:before
npm run build:mp-weixin
npx wechat-inspector-legacy run
```
