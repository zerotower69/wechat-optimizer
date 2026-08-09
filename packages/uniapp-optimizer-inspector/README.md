# @zero/uniapp-optimizer-inspector

> [!TIP]
> 只读检查工具：读取优化插件输出的报告，不参与 Vite 分包决策。

`@zero/uniapp-optimizer-inspector` 是优化报告的只读检查工具，提供摘要、HTML 可视化、本地服务和 MCP Server。它不参与 Vite 构建，也不会修改源码或小程序产物。

## 关联的分包优化插件

真正参与 uni-app / Vite 构建、计算分包归属和搬迁 `node_modules` 的插件是独立的：

```text
@zero/uniapp-optimizer
```

在小程序工程中安装并配置该插件：

```bash
pnpm add -D @zero/uniapp-optimizer
```

```ts
import uni from '@dcloudio/vite-plugin-uni'
import Optimization from '@zero/uniapp-optimizer'

export default {
  plugins: [
    uni(),
    Optimization(),
  ],
}
```

插件构建后会把报告写入 `node_modules/.cache/zero-uniapp-optimizer/`，Inspector 再读取这些报告进行可视化和诊断。Inspector 本身不会替代或内置优化插件。

## 使用前提

在小程序工程根目录执行命令，并确保存在：

```text
node_modules/.cache/zero-uniapp-optimizer/
```

## 🚀 CLI

```bash
npx zero-uni-inspect summary
npx zero-uni-inspect visualize
npx zero-uni-inspect run
npx zero-uni-inspect run --port 4174
npx zero-uni-inspect mcp
```

首次执行时，`npx` 会使用 npm registry 中的 `@zero/uniapp-optimizer-inspector` 包。已经安装到项目中的用户也可以直接执行 `zero-uni-inspect`。

Inspector 自动读取当前工作目录下的固定缓存目录，不再接受 `--report-dir`。如果使用本地构建包测试，请改用项目自身的 bin 链接，不要把工作区绝对路径写入业务工程。

## 可视化内容

- `before / plan / after` 三阶段依赖图。
- 节点所属主包、分包和 npm 包信息。
- 跨分包引用和潜在公共依赖问题。
- 策略命中、策略冲突和公共回退信息。
- `wechat-size.before.json` 与 `wechat-size.after.json` 的包体积对比。

## MCP

MCP Server 通过 stdio 启动，提供依赖图检查、阶段对比、跨分包引用查询和策略决策读取能力。MCP 只读取固定报告，不执行构建，不调用微信上传接口。

### 使用前提

先在小程序工程中完成一次优化构建，并生成：

```text
<mini-program-project>/node_modules/.cache/zero-uniapp-optimizer/
```

MCP Server 的工作目录必须是小程序工程根目录，这样它才能读取上述固定缓存目录。它不会自动触发 `npm run build:mp-weixin`。

### Claude Desktop / Cursor 配置

在 MCP 客户端配置文件的 `mcpServers` 中加入：

```json
{
  "mcpServers": {
    "zero-uniapp-optimizer": {
      "command": "npx",
      "args": [
        "-y",
        "--package",
        "@zero/uniapp-optimizer-inspector",
        "zero-uni-inspect",
        "mcp"
      ],
      "cwd": "/absolute/path/to/psy-sdk-uni"
    }
  }
}
```

将 `cwd` 替换为实际的小程序工程根目录。不要填写 `packages/uniapp-optimizer-inspector` 的源码目录，也不要填写 `dist/build/mp-weixin`；MCP 需要的是**消费者工程根目录**。

### 本地 workspace 测试配置

如果还没有发布 npm 包，可以先在工作区构建并链接 Inspector，然后使用：

```json
{
  "mcpServers": {
    "zero-uniapp-optimizer-local": {
      "command": "pnpm",
      "args": ["exec", "zero-uni-inspect", "mcp"],
      "cwd": "/absolute/path/to/psy-sdk-uni"
    }
  }
}
```

对应准备命令：

```bash
pnpm build
pnpm link:app -- --app-dir /absolute/path/to/psy-sdk-uni \
  --package @zero/uniapp-optimizer-inspector
```

### MCP 能力

| 类型 | 名称 | 作用 |
| --- | --- | --- |
| Tool | `inspect_dependency_graph` | 查看 `before`、`plan` 或 `after` 阶段的依赖图，可按模块 ID 过滤。 |
| Tool | `compare_optimization_stages` | 对比两个阶段的节点、边、包、分包和诊断数量。 |
| Tool | `find_cross_subpackage_references` | 查找跨主包 / 分包边界的静态引用。 |
| Tool | `get_strategy_decisions` | 查询策略命中、冲突和回退结果。 |
| Resource | `optimizer://reports/...` | 读取阶段报告和汇总报告。 |
| Prompt | `diagnose_subpackage_optimization` | 引导模型按报告诊断分包问题。 |

默认端口 `4173` 被占用时，可以使用 `--port 0` 或指定其他端口。

> [!CAUTION]
> Inspector 的结论来自构建报告和静态产物。它可以发现跨分包引用风险，但不能替代微信开发者工具或真机运行验证。

## 🙏 致谢

本工具服务于 `@zero/uniapp-optimizer`，而优化插件的基础能力来源于 [uni-ku/bundle-optimizer](https://github.com/uni-ku/bundle-optimizer)。感谢上游项目及原作者对 uni-app 分包优化的开源贡献。
