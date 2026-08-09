# uniapp-optimizer 工作区

> [!TIP]
> 将构建期优化、报告可视化和微信产物分析拆为独立 npm 包，避免把业务策略耦合到基础插件。

本仓库是一个 `pnpm workspace`，用于维护 uni-app 微信小程序的分包优化、依赖图检查和构建产物分析工具。

## 包职责

| 包 | 职责 |
| --- | --- |
| `@zero/uniapp-optimizer` | Vite / uni-app 分包优化插件，只参与构建过程 |
| `@zero/uniapp-optimizer-inspector` | 读取报告、生成依赖图页面、提供 MCP Server |
| `@zero/wechat-artifact-analyzer` | 分析微信小程序构建产物和各包体积 |

如果只需要 uni-app 分包优化，请安装 `@zero/uniapp-optimizer`；不需要安装 Inspector 或微信产物分析器。后两个包是构建完成后的可视化和分析工具。

三个包相互解耦。小程序工程只需要引入 `@zero/uniapp-optimizer`；可视化和微信产物分析属于独立工具。

## 本地开发

```bash
pnpm install
pnpm test
pnpm build
pnpm test:workspace-tools
```

## 版本管理

三个发布包使用同一个版本号。以下命令只会更新发布包的 `package.json`，不会创建 Git tag、不会提交代码，也不会改动根工作区的私有版本号。

```bash
pnpm version:patch
pnpm version:minor
pnpm version:major
pnpm version:packages 1.2.3
```

执行前会检查三个发布包当前版本是否一致；若不一致，命令会停止并保留所有文件不变，避免误发布不同版本的包。

## 链接到消费者工程

先构建，再将指定包链接到本地小程序工程：

```bash
pnpm build
pnpm link:app -- --app-dir /absolute/path/to/psy-sdk-uni \
  --package @zero/uniapp-optimizer
pnpm link:app -- --app-dir /absolute/path/to/psy-sdk-uni \
  --package @zero/uniapp-optimizer-inspector
pnpm link:app -- --app-dir /absolute/path/to/psy-sdk-uni \
  --package @zero/wechat-artifact-analyzer
```

链接工具只管理本地软链接，不覆盖消费者已有目录，也不会上传 ZIP 或修改 npm registry。

## 固定报告目录

所有报告固定写入消费者工程的：

```text
node_modules/.cache/zero-uniapp-optimizer/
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
