# @zero/wechat-optimizer-core

> [!TIP]
> 纯能力层：配置、报告、项目元数据、源码映射和诊断模型。不负责 HTTP、WebSocket 或 MCP Transport。

`@zero/wechat-optimizer-core` 为 `@zero/wechat-optimizer`、`@zero/wechat-optimizer-bridge`、`@zero/wechat-optimizer-inspector` 和 `@zero/wechat-optimizer-mcp` 提供共享能力：

- `loadInspectorConfig()`：发现并加载 `inspector.config.*`，返回最终配置、来源和配置诊断。
- `createOptimizationControl()`：插件级 `enabled` / `configFile` 控制，默认关闭，兼容既有业务 options。
- `readProjectManifest()`：主包、分包、`pages.json`、包管理器和报告阶段解析，全部使用相对路径。
- `loadOptimizerReports()` / `loadProjectReports()` / `summarizeOptimizerReports()` / `createPackageSizeComparison()`：before/plan/after 报告阶段模型与摘要。
- `resolveSourceLocation()` / `readSourceFile()` / `createEditorOpenRequest()`：节点源码映射、白名单路径校验、源码读取和编辑器命令生成。
- `createDiagnostics()` / `filterDiagnostics()`：统一诊断模型，稳定 id、级别和过滤。

## 安全边界

- 源码访问只允许项目根目录内、白名单匹配且扩展名受控的文件。
- 路径越界、白名单不匹配、扩展名不受控、文件过大都会抛出带状态码的 `SourceAccessError`。
- 配置快照在对外暴露前需要脱敏，Core 不返回配置文件源码。

```ts
import { loadInspectorConfig, readProjectManifest } from '@zero/wechat-optimizer-core'

const config = loadInspectorConfig({ root: process.cwd() })
const manifest = readProjectManifest(process.cwd())
```
