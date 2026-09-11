# wechat-optimizer 工作区

> [!TIP]
> 将构建期优化、报告可视化和微信产物分析拆为独立 npm 包，避免把业务策略耦合到基础插件。

本仓库是一个 `pnpm workspace`，用于维护 uni-app 微信小程序的分包优化、依赖图检查和构建产物分析工具。

## 包职责

| 包 | 职责 |
| --- | --- |
| `@kaitow/wechat-optimizer-core` | 纯能力层：配置加载与脱敏、报告模型、源码映射、项目元数据、编辑器命令 |
| `@kaitow/wechat-optimizer` | Vite / uni-app 分包优化插件，只参与构建过程 |
| `@kaitow/wechat-optimizer-bridge` | 本地 HTTP + WebSocket 桥接：授权、报告/配置/源码 API、实时事件 |
| `@kaitow/wechat-optimizer-inspector` | 报告检查工具：静态报告 CLI、线上 UI 客户端逻辑（`/client` 入口）；离线时降级为静态报告页 |
| `@kaitow/wechat-optimizer-inspector-web` | Vue 3 + vue-router + TSX 在线 Inspector 前端，由 Bridge 同源托管 |
| `@kaitow/wechat-optimizer-mcp` | 独立 MCP 适配器：优化器工具、Resources 和 Prompts |
| `@kaitow/wechat-artifact-analyzer` | 分析微信小程序构建产物和各包体积 |

如果只需要 uni-app 分包优化，请安装 `@kaitow/wechat-optimizer`；使用 `inspector.config.ts` 时还需要链接 `@kaitow/wechat-optimizer-core`。Bridge、Inspector、MCP 和微信产物分析器是构建之外的本地/线上工具，按需使用。

八个包使用统一版本号：包间依赖在 workspace 内写作 `workspace:*`，`pnpm pack` / 发布时会自动替换为真实版本，因此版本升级不需要同步修改依赖范围。

## 消费者接入（vite.config + inspector.config）

小程序工程的 `vite.config.mts` 只保留启停开关和运行时选项：

```ts
import Optimization from '@kaitow/wechat-optimizer'

Optimization({
  enabled: process.env.ZERO_WECHAT_OPTIMIZER !== 'false',
  configFile: 'inspector.config.ts',
  // debug 模式下的 report/logger 可以继续内联；业务选项迁入 inspector.config.ts
})
```

`features`、`mainPackage`、`dependencies`、`chunkPriority` 和评分权重等业务选项写在项目根目录的 `inspector.config.ts`：

```ts
import { createStrategy } from '@kaitow/wechat-optimizer'
import { defineInspectorConfig } from '@kaitow/wechat-optimizer-core'

export default defineInspectorConfig({
  adapter: 'uniapp-vite',
  optimizer: {
    scoring: {
      weights: {
        main: 45, // 主包体积
        largest: 20, // 最大分包体积
        total: 20, // 所有包总体积
        risk: 15, // 跨包同步依赖风险
      },
    },
    // 其余 features、mainPackage、dependencies、chunkPriority 等策略继续写在这里
  },
})
```

四项权重会在每次 Runtime 构建时从 `inspector.config.*` 重新读取，并按比例归一化为 100 分。修改权重后需要重新执行一次 `package.json` 中选定的构建脚本，新的权重才会写入该 Runtime 的配置快照并参与评分；历史 Runtime 保留原来的权重，便于比较不同策略。

`ZERO_WECHAT_OPTIMIZER=false` 是停止开关：优化器直接返回空插件列表，不加载配置、不影响业务产物。

`enabled` 省略时默认启用。除非显式设置 `enabled: false`，否则项目根目录必须存在 `inspector.config.ts/js/mjs/cjs` 等配置文件，并配置受支持的 `adapter` ID；Core 会自动加载对应适配器，未知 ID 或缺少配置文件时启动直接报错。

## 本地开发

```bash
pnpm install
pnpm test
pnpm build
pnpm test:workspace-tools
```

## 版本管理

八个发布包使用同一个版本号：`@kaitow/wechat-optimizer-core`、`@kaitow/wechat-optimizer`、`@kaitow/wechat-optimizer-webpack`、`@kaitow/wechat-optimizer-bridge`、`@kaitow/wechat-optimizer-inspector`、`@kaitow/wechat-optimizer-inspector-web`、`@kaitow/wechat-optimizer-mcp` 和 `@kaitow/wechat-artifact-analyzer`。以下命令只会更新发布包的 `package.json`，不会创建 Git tag、不会提交代码，也不会改动根工作区的私有版本号。

```bash
pnpm version:patch
pnpm version:minor
pnpm version:major
pnpm version:packages 1.2.3
```

执行前会检查八个发布包当前版本是否一致；若不一致，命令会停止并保留所有文件不变，避免误发布不同版本的包。

## 链接到消费者工程

先构建，再将指定包链接到本地小程序工程：

```bash
pnpm build
pnpm link:app -- --app-dir /absolute/path/to/psy-sdk-uni \
  --package @kaitow/wechat-optimizer
pnpm link:app -- --app-dir /absolute/path/to/psy-sdk-uni \
  --package @kaitow/wechat-optimizer-core
pnpm link:app -- --app-dir /absolute/path/to/psy-sdk-uni \
  --package @kaitow/wechat-optimizer-inspector
pnpm link:app -- --app-dir /absolute/path/to/psy-sdk-uni \
  --package @kaitow/wechat-artifact-analyzer
```

也可以使用 `--all` 一次性链接全部 workspace 包（未构建的包会被跳过）。

链接工具只管理本地软链接，不覆盖消费者已有目录，也不会上传 ZIP 或修改 npm registry。

## 本地 tarball 备份与回退

```bash
node scripts/pack-local-backup.mjs --app-dir /absolute/path/to/psy-sdk-uni
```

脚本会构建并打包 workspace 包，写入消费者工程的 `vendor/zero-wechat-local-packages/<timestamp>/`，生成 `backup.manifest.json` 和包含安装/回退命令的 README；不修改消费者工程的软链接或 `package.json`。配合 `pnpm add --save-dev <tarball>` 可以把候选版本切换为 tarball 来源，出问题时删除依赖即可回到软链接开发流。

## 固定报告目录

所有报告固定写入消费者工程的：

```text
node_modules/.cache/zero-wechat-optimizer/
```

报告包括：

- `dependency-graph.before.json`：优化前的静态依赖图。
- `dependency-graph.plan.json`：策略和分包归属计算后的计划图。
- `dependency-graph.after.json`：构建产物搬迁后的最终依赖图。
- `strategy-decisions.json`：策略命中、冲突和回退信息。
- `wechat-size.before.json`：关闭优化时的包体积快照。
- `wechat-size.after.json`：开启优化时的包体积快照。

目录名和文件名是协议的一部分，不支持通过 CLI 或插件配置修改。

> [!CAUTION]
> `dist/build/mp-weixin` 是每次构建的覆盖产物。请先构建关闭优化的基线并生成 `before`，再构建开启优化的版本并生成 `after`。

## 致谢与上游来源

本项目的分包优化能力基于 [uni-ku/bundle-optimizer](https://github.com/uni-ku/bundle-optimizer) 的开源实现和设计思路发展而来，感谢 `uni-ku` 团队及原作者对 uni-app 分包优化生态的贡献。

原插件的详细发展过程和历史提交记录可参考 [Vanisper/uniapp-bundle-optimizer](https://github.com/Vanisper/uniapp-bundle-optimizer)。本仓库在此基础上进行了包拆分、API 重命名、静态依赖图、策略系统、产物分析和 Inspector / MCP 能力扩展。

当前仓库与上游项目是独立发布的项目，具体代码许可和版权信息请以仓库中的 [LICENSE](./LICENSE) 以及相关上游仓库许可文件为准。

## 作者与维护

- 作者与当前维护者：`zerotower <zerotower@163.com>`。
- 许可证：MIT，详见 [LICENSE](./LICENSE)。
- 上游作者和项目贡献已在“致谢与上游来源”中保留说明。
