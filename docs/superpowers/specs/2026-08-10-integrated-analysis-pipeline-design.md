# 内置双构建分析流水线设计规格

**日期：** 2026-08-10

**状态：** 已完成交互评审，待实现计划

**范围：** Bridge 分析编排器、项目适配器、微信包体积统计、报告缓存与 Inspector Loading 路由

## 1. 背景与目标

当前 Inspector 依赖消费者项目预先执行多条 `package.json` script，分别完成关闭优化构建、开启优化构建、微信包体积统计和报告生成。Inspector 本身只读取已有文件，无法保证报告对应当前源码与配置，也无法在页面内表达构建进度和失败原因。

本设计将完整分析流程内收到 Bridge：自动识别项目类型，依次执行基线构建和优化构建，对两个阶段分别统计微信小程序包体积，再结合优化器知识图谱、策略决策和配置来源发布完整报告。消费者在 Vite + uni-app 默认场景下不需要增加专用 scripts。

核心目标：

- 完整报告必须来自同一次受控的双构建任务。
- 分析流程不依赖消费者预先编排外部命令。
- 项目差异通过公开适配器协议隔离，支持持续增加微信原生、Taro 和 uni-app Vue 2 + Webpack。
- 双构建前使用 `/inspect` 检查当前产物和项目配置；正式构建期间使用 `/loading` 展示流水线。完整报告发布前禁止进入任何结果路由。
- 微信官方 CLI 不可用时明确降级为内部估算，不伪装成官方数据。
- 使用输入指纹和运行期 watch 判断缓存可信度。

## 2. 候选架构

### 2.1 Bridge 内置分析编排器（采用）

Bridge 负责分析任务状态机、互斥、日志、缓存、WebSocket 进度和报告发布。项目检测与构建计划由适配器提供。页面可以在构建完成前展示进度和诊断，失败时仍有可交互入口。

### 2.2 Inspector CLI 启动前构建

CLI 先完成双构建，再启动 Bridge。实现较简单，但构建失败时没有页面承载进度和检查引导，且无法从页面触发重新分析，因此不采用。

### 2.3 Vite 插件自触发双构建

优化器在 Vite 生命周期内再次发起构建，容易造成递归、环境变量污染和输出目录竞争，也会混淆单次优化与任务编排职责，因此不采用。

## 3. 架构与职责

### 3.1 `AnalysisOrchestrator`

Bridge 内新增独立编排器，仅负责：

- 分析任务状态机和同项目单任务互斥。
- 子进程生命周期、超时、取消和脱敏日志。
- 两阶段体积统计与报告合并。
- 输入指纹、缓存状态和 watch 失效。
- 临时运行目录与完整报告原子发布。
- HTTP 查询、控制接口和 WebSocket 进度事件。

编排器不直接判断 Vite、uni-app、微信原生或具体构建命令。

### 3.2 项目适配器

适配器只回答以下问题：

- 这是什么项目，匹配依据和置信度是什么？
- 基线阶段和优化阶段分别如何构建？
- 微信小程序最终产物目录在哪里？
- 哪些输入参与缓存指纹和 watch？
- 当前项目缺少哪些配置？

微信官方 CLI、内部体积估算、报告合并、日志和授权不由适配器重复实现。

### 3.3 产物分析层

`@zero/wechat-artifact-analyzer` 对每个阶段独立统计包体积，输出统一 JSON。它优先使用微信官方 CLI，失败时使用内部主包和分包计算器，并返回结构化降级诊断。

### 3.4 报告合并层

报告层合并：

- `wechat-size.before.json` 和 `wechat-size.after.json`；
- 优化前、计划、优化后的依赖知识图谱；
- 策略决策和有效配置来源；
- 适配器、构建环境和输入指纹；
- 数据口径、降级原因、图谱覆盖率和诊断。

只有合并完成的报告可以成为当前报告。

### 3.5 首期本地部署模型

首期固定采用“一个项目、一个 Bridge、一个 Web 页面”：

- 用户在目标项目根目录启动 Inspector；
- Bridge 的 `projectRoot` 在启动时确定，运行期不切换项目；
- 页面左上角固定显示项目名、适配器和 Bridge 状态；
- 单个 Bridge 同时只允许一个分析任务；
- watch、缓存、日志、授权和报告全部归属当前项目；
- 其他项目在各自根目录启动独立 Bridge，并使用独立端口和页面。

首期不提供项目选择首页、最近项目、多 Bridge 聚合页面、全局构建队列或多窗口管理。构建采用独立子进程环境、项目内任务目录、路径校验、`shell: false` 和子进程树取消，但不依赖 Docker、Podman 或 microVM。

未来提供线上通用分析页面时，需要新增独立控制面、项目上传或仓库接入、租户鉴权、任务队列、资源配额、网络策略和容器或 microVM 强隔离。线上执行不可信项目时，进程与目录隔离不能作为安全边界。

## 4. 公开适配器协议

Core 导出公开、版本化的协议：

```ts
export interface ProjectAdapter {
  id: string
  version: string
  detect(context: DetectionContext): Promise<DetectionResult>
  createPlan(context: AdapterContext): Promise<AnalysisPlan>
  fingerprint(context: AdapterContext): Promise<FingerprintInput[]>
  watch(context: AdapterContext): Promise<WatchInput[]>
  validate(context: AdapterContext, plan: AnalysisPlan): Promise<Diagnostic[]>
}

export function defineProjectAdapter(adapter: ProjectAdapter): ProjectAdapter
```

`AnalysisPlan` 必须提供 `baseline` 和 `optimized` 两个 `BuildStage`。任何单阶段数据只能用于配置诊断，不能发布为正式分析报告。

每个 `BuildStage` 包含：

- 可执行程序和参数数组；
- 工作目录；
- 仅注入该子进程的环境变量；
- 最终产物目录；
- 超时和可取消能力；
- 用于页面展示的安全命令摘要。

构建使用 `shell: false`。输出目录必须解析在项目根目录内。

项目可在 `inspector.config.ts` 注册 CustomAdapter：

```ts
export default defineInspectorConfig({
  adapters: [myCustomAdapter],
})
```

适配器选择优先级：

1. 项目显式指定的适配器；
2. 项目注册的 CustomAdapter；
3. 内置适配器按检测置信度选择；
4. 同置信度冲突时停止，要求用户在页面选择。

CustomAdapter 不能绕过任务互斥、授权、路径限制、日志脱敏和报告发布规则。

## 5. 首期内置适配器

### 5.1 `UniAppViteAdapter`

检测依据包括 `vite.config.*`、`@dcloudio/vite-plugin-uni` 和 uni-app 项目标识。适配器自动解析包管理器与项目本地 `uni` 可执行文件。

默认构建等价于：

```text
uni build -p mp-weixin
```

默认产物目录为 `dist/build/mp-weixin`。消费者不需要定义 before、after 或 analyze scripts。

两个阶段使用独立的子进程环境：

- baseline：`ZERO_UNIAPP_OPTIMIZER=false`；
- optimized：`ZERO_UNIAPP_OPTIMIZER=true`。

不得修改 Bridge 父进程的 `process.env`。

### 5.2 `WechatNativeAdapter`

首期提供部分支持，用于验证适配器没有泄漏 uni-app 假设：

- 自动检测 `project.config.json`、`app.json` 和 `miniprogramRoot`；
- 自动解析 appid 和默认产物目录；
- 提供原生页面、组件、`usingComponents` 和分包关系的依赖图提取；
- 要求用户在页面分别配置基线构建和优化构建。

原生适配器缺少任一阶段配置时，只显示诊断和设置入口，不运行单阶段分析，也不发布正式报告。未来原生优化器可以为两个阶段提供零配置默认计划，而不修改编排器。

### 5.3 后续适配器

后续可独立增加：

- `TaroAdapter`；
- `UniAppWebpackVue2Adapter`；
- 其他通过公开协议实现的 CustomAdapter。

## 6. 双构建状态机

### 6.1 项目预检查

启动 Inspector 不立即执行双构建，而是先进入 `/inspect`：

```text
detect project
→ locate current artifact
→ preview current artifact
→ confirm adapter and output
→ validate or generate inspector.config.js
→ wait for explicit analysis action
```

预检查自动识别项目类型、候选适配器、检测依据、置信度、默认构建计划和最终输出目录。如果输出目录已有 `app.json`，使用内部产物分析器生成当前产物摘要，包括总体积、主包、分包和包分布。该摘要固定标记为 `preview` 和 `estimated`，只用于判断识别与路径是否正确，不写入正式 before/after 报告，也不解锁结果路由。

用户可以修正适配器和输出目录。修正结果先进入页面草稿，验证通过后写入项目设置。存在多个高置信度候选或无法识别时，必须由用户选择，不自动启动构建。

项目根目录不存在任何 `inspector.config.ts/mts/mjs/js` 时，页面可以预览并生成 `inspector.config.js`。生成内容来自 Core 的结构化模板，至少固定适配器、两个构建阶段、输出目录和优化器配置入口。生成 API 不接受任意 JavaScript 源码。

已有任意 `inspector.config.*` 时绝不覆盖或另建同名配置。页面改为显示配置来源、解析诊断和建议修改，并允许通过受控源码入口查看或打开文件。

配置文件使用排他创建和原子落盘；创建前后都重新检查所有候选文件，发现并发创建时返回 `409`。

### 6.2 正式双构建

正式任务按以下顺序执行：

```text
detect
→ validate
→ build:baseline
→ measure:baseline
→ build:optimized
→ measure:optimized
→ merge:graph
→ publish
```

执行规则：

1. 用户在 `/inspect` 明确点击「确认配置并分析」。
2. Bridge 重新校验设置 revision、适配器和构建计划。
3. 在本次任务的临时目录准备报告文件，并导航到 `/loading`。
4. 使用 baseline 阶段的全新子进程环境构建。
5. 构建成功后立即统计产物并保存 before JSON，避免下一次构建覆盖。
6. 使用 optimized 阶段的全新子进程环境重新构建。
7. 保存 after JSON、依赖图和策略决策。
8. 合并完整报告并校验 schema。
9. 原子切换当前报告指针。
10. 广播发布完成事件，解锁结果路由。

项目检测、配置校验或任一构建失败时，任务立即失败，不更新当前报告。图谱只能部分生成时允许发布，但必须提供覆盖率和诊断，不得声称完整。

## 7. 微信包体积统计

每个阶段分别执行相同的统计策略：

1. 从项目根目录寻找固定文件 `privatekey`。
2. 从 `project.config.json` 读取 appid 和小程序根目录。
3. 私钥存在时优先调用 `miniprogram-ci` 获取微信官方口径。
4. 官方调用失败时，在页面和控制台展示失败原因与检查引导，然后回退内部计算。
5. 私钥缺失时直接使用内部计算，并提示如何配置 `privatekey`。

官方失败检查引导至少包含：

- 私钥文件是否存在、有效且匹配 appid；
- 微信后台 IP 白名单；
- 网络连接与代理；
- `project.config.json` 中的 appid 和项目目录；
- `miniprogram-ci` 版本与原始脱敏错误。

体积 JSON 明确记录：

```ts
type Measurement = 'official' | 'estimated'
```

使用内部计算时还需记录官方失败原因或私钥缺失原因。页面所有体积卡片和比较图必须显示数据口径。

## 8. 缓存可信度与 watch

报告目录：

```text
node_modules/.cache/zero-wechat-optimizer/
├── runs/<task-id>/
│   ├── analysis-manifest.json
│   ├── wechat-size.before.json
│   ├── wechat-size.after.json
│   ├── dependency-graph.*.json
│   ├── strategy-decisions.json
│   └── analysis-report.json
└── current.json
```

`analysis-manifest.json` 的指纹至少包含：

- 适配器 ID 和版本；
- 两个阶段的程序、参数、工作目录、环境摘要和产物目录；
- 源码、构建配置、`inspector.config.*` 和覆盖配置；
- `package.json`、锁文件和本地软链接依赖；
- Node、包管理器、优化器版本和有效配置；
- 微信统计方式和 appid。

私钥只记录不可逆摘要，不保存内容。

缓存状态：

- `fresh`：启动时输入指纹完全一致，且运行期 watch 未检测到变化；
- `stale`：明确检测到相关输入变化；
- `unknown`：环境或外部依赖无法完整验证；
- `running`：正在生成新版本；
- `failed`：最近一次分析失败。

watch 只负责让已有报告失效，不用于证明报告可信，也不自动触发双构建。发现变化后页面提示用户手动重新分析。watch 排除 `dist`、缓存、日志和临时报告，避免构建触发循环。

Bridge 重启时重新计算完整指纹。无法证明一致时按 `unknown` 处理并要求重新分析。

## 9. 项目检查、Loading 与结果门禁

### 9.1 路由分类

路由分为三类：

- 启动与配置路由：授权入口、`/inspect` 和项目构建设置；
- 任务路由：`/loading`，只展示正式分析任务状态；
- 结果路由：总览、Graph 分析、包体积、包浏览器和其他依赖正式报告的数据页。

没有成功发布当前完整报告时，所有结果路由守卫统一重定向：存在运行中任务时进入 `/loading`，否则进入 `/inspect`。守卫保存用户原始目标；导航中的结果入口保持禁用，不允许通过地址栏绕过。

授权、`/inspect` 和项目构建设置必须继续可访问，否则用户无法修正识别或补充两个构建阶段。首次报告发布成功后，路由守卫自动解锁，并跳转到原始目标；没有原始目标时进入总览。

门禁在应用运行期间持续生效，不只检查首次启动。报告变为 `stale` 或最近任务变为 `failed` 且没有活动任务时，当前结果路由立即重定向 `/inspect`；新任务进入 `running` 时重定向 `/loading`。旧报告文件可以保留用于恢复和诊断，但不能通过结果路由展示。只有当前指纹对应的完整报告为 `fresh` 时，结果路由才可进入。

### 9.2 Loading 流水线

Loading 页面固定展示 7 个节点：

1. 检测项目；
2. 基线构建；
3. 基线体积；
4. 优化构建；
5. 优化体积；
6. 合并图谱；
7. 发布报告。

每个节点展示等待、执行中、成功、警告、失败或取消状态，并显示阶段耗时、当前适配器、产物目录、统计口径和脱敏日志。

7 个阶段使用圆形序号节点和连续水平轨道，不使用彼此分离的大块阶段卡片。节点下方展示阶段名称、状态和耗时；序号固定表达执行顺序，颜色与流光只表达运行状态。

失败时停留在 Loading 页面，定位失败节点，展示退出码、检查引导、重试和进入项目构建设置的入口。微信 CLI 降级不阻断流水线，但体积节点显示警告状态和 `estimated` 标记。

项目页右上角导航使用单个分段胶囊按钮组：所有入口共享外轮廓，内部无按钮间距并以细分隔线区分。被门禁锁定的结果路由降权且不可点击，当前路由使用轻量底色和描边高亮，不使用独立的大块亮色按钮。项目名、适配器和 Bridge 状态保留在顶栏左侧。

### 9.3 项目检查页

`/inspect` 同时展示：

- 当前产物路径、更新时间、总体积、主包、分包和包分布；
- 「非正式报告」和 `estimated` 口径；
- 候选适配器、置信度和检测依据；
- 手动切换适配器和输出目录；
- `inspector.config.*` 的存在、来源和诊断；
- 缺少配置时的 `inspector.config.js` 预览与生成入口；
- 「重新扫描」和「确认配置并分析」。

当前产物不存在时，页面仍允许完成适配器与配置校准，只是不显示预分析体积。预分析失败只显示诊断，不阻断用户修复路径或配置。

### 9.4 流光与动效

动效必须表达真实进度，而不是装饰性全屏动画：

- 已完成路径使用低速绿色定向流光；
- 通向当前节点的路径使用独立蓝色光点；
- 当前节点使用呼吸光晕；
- 总进度条保持单向流动；
- 当前构建日志卡片可以使用轻量扫描光；
- 等待节点和未开始路径保持静止；
- 系统启用 `prefers-reduced-motion` 时关闭流光、扫描和呼吸动画。

视觉伴侣确认的项目检查原型保存在 `.superpowers/brainstorm/65992-1786294378/content/project-inspection-preflight-v5.html`；正式任务原型保存在 `.superpowers/brainstorm/65992-1786294378/content/project-page-capsule-nav-v4.html`。两者仅作为设计参考，不作为运行时资源。

## 10. 项目构建设置

项目设置页增加“项目构建”区域：

- 自动检测到的适配器、置信度和依据；
- 基线构建方式；
- 优化构建方式；
- 微信小程序最终输出目录；
- 安全命令预览；
- 验证配置；
- 恢复适配器默认值。

项目设置同时提供 `analysis.budgets`：主包目标、单分包目标、总包目标、警告阈值和硬限制。预算用于页面与 MCP 判断优化是否达到预期，不替代微信平台的实际限制。

Core 的配置 schema 除类型和校验规则外，还必须为每个可编辑选项提供：作用、适用项目、默认值、生效阶段、依赖与冲突、潜在副作用、风险等级和示例。Web 与 MCP 使用同一份 schema，不分别维护配置说明。

Vite + uni-app 默认不要求用户填写构建命令。微信原生首期必须配置两个阶段。页面配置只保存可序列化覆盖；CustomAdapter 的函数实现必须来自受信任的 `inspector.config.ts`。

配置验证只校验适配器、程序、参数、路径和必要文件，不执行完整构建。页面不自动修改消费者的 `package.json`。

## 11. API 与事件

### 11.1 Bridge HTTP API

Bridge 提供受授权保护的分析 API：

- `GET /api/project/inspect`：返回检测候选、配置状态、当前产物预分析和诊断；
- `POST /api/project/config/generate`：按 revision 和已验证的结构化选择排他创建 `inspector.config.js`；
- `GET /api/analysis/status`：当前任务、缓存状态、门禁状态和阶段进度；
- `POST /api/analysis/run`：按当前 revision 启动完整双构建；
- `POST /api/analysis/cancel`：取消当前任务；
- `GET /api/analysis/report`：仅返回已原子发布的完整报告；
- `GET /api/analysis/logs`：返回限长、脱敏的当前任务日志；
- `GET /api/analysis/adapters`：返回检测结果、能力和诊断。

前端不能在启动任务时提交任意命令或环境变量。任务只读取已保存并通过 revision 校验的项目构建设置。

### 11.2 WebSocket 事件

WebSocket 事件至少包括：

- `analysis.started`；
- `analysis.stage.changed`；
- `analysis.log.appended`；
- `analysis.warning`；
- `analysis.failed`；
- `analysis.published`；
- `analysis.cache.stale`。

配置生成成功后广播 `project.config.generated`，只包含相对文件名、新 revision 和重新检测结果，不广播配置源码。

### 11.3 MCP Bridge 能力

`@zero/wechat-optimizer-mcp` 作为项目 Bridge 的协议适配层，不直接检测项目、执行构建、修改配置或读取另一套报告。Web 与 MCP 必须共享相同的 project revision、配置 schema、任务状态、缓存门禁和正式报告。

MCP 默认只读。只有有效配置显式开启 `mcp.allowMutations` 时才暴露配置写入、分析启动和任务取消工具；Git 提交还需要单独开启 `mcp.allowGitMutations`。

MCP Resources 至少包括：

- `optimizer://project/inspection`：项目识别、当前产物预分析和诊断；
- `optimizer://config/schema`：配置选项的完整语义、约束、风险和示例；
- `optimizer://config/effective`：脱敏后的基础配置、覆盖配置、字段来源和最终值；
- `optimizer://analysis/budgets`：项目体积预算及当前满足情况；
- `optimizer://analysis/status`：任务和 7 个阶段状态；
- `optimizer://analysis/report`：仅指向 fresh 的完整报告；
- `optimizer://decisions/history`：已确认的优化决策提交索引。

只读 MCP tools 至少包括：

- `inspect_project`；
- `get_config_schema`；
- `inspect_package_budget`；
- `evaluate_config_candidate`；
- `preview_config_patch`；
- `get_analysis_status`；
- `get_analysis_report`；
- `compare_against_budgets`；
- `list_optimizer_decisions`；
- `get_optimizer_decision`；
- `compare_optimizer_decisions`。

开启 mutation 后增加：

- `generate_inspector_config`：缺少基础配置时排他创建 `inspector.config.js`；
- `apply_config_patch`：按白名单 schema、revision 和预览 diff 更新 `inspector.overrides.json`；
- `run_analysis`：启动正式双构建并立即返回 task ID；
- `cancel_analysis`；
- `preview_decision_commit`；
- `commit_optimizer_decision`。

AI 建议流程固定为：读取预检查与预算，读取配置选项语义，生成候选配置，调用 `evaluate_config_candidate` 检查冲突与风险，展示 `preview_config_patch`，获得用户确认后才调用 `apply_config_patch`，再由用户决定是否启动真实双构建。AI 不得把静态评估描述成实际体积收益。

MCP Prompts 至少提供项目检查、配置修复、按预算优化和分析决策历史 4 种工作流。Prompt 必须要求 AI 解释每个建议选项的作用、风险和验证方式。

### 11.4 Git 决策提交

更新 `inspector.overrides.json` 后不立即自动提交。只有正式双构建成功并生成 fresh 报告后，系统才生成决策提交预览；用户必须再次主动确认，MCP 或 Web 才能创建 commit。达到预算不能代替用户确认。

提交预览包含：

- 规范化 commit 标题和正文；
- 将被暂存的精确文件列表；
- 配置 diff、AI 理由、预期影响和风险；
- baseline、optimized、差值和预算结论；
- 官方或估算口径；
- 配置 revision、报告 ID、适配器和决策 ID。

默认标题范式：

```text
chore(optimizer): tune package split for main package budget
```

提交正文使用稳定 trailers：

```text
Optimizer-Decision-ID: opt-20260810-a8f2
Optimizer-Config-Revision: sha256:...
Optimizer-Report-ID: a8f2
Optimizer-Adapter: uniapp-vite
Optimizer-Measurement: official
Optimizer-Budget-Main: 1887436
Optimizer-Baseline-Main: 2243952
Optimizer-Optimized-Main: 1814621
Optimizer-Delta-Main: -429331
```

Git 提交只暂存本次工具创建或更新的 `inspector.overrides.json`；首次决策确实创建了 `inspector.config.js` 时可以同时包含该文件。不得暂存用户的其他修改。目标文件在工具操作前已有未暂存修改、当前为 detached HEAD、目录不是 Git 仓库或 commit hooks 失败时，不执行或不宣称提交成功。

`commit_optimizer_decision` 必须标记为 destructive tool。MCP Host 必须在实际调用前展示提交标题、正文、文件列表和 diff，并获得用户的原生工具审批；无法提供逐次审批的 Host 不得调用该工具。预览产生的一次性 token 与 report ID、revision 和文件摘要绑定，任一内容变化后必须重新预览和确认。

用户拒绝提交时，已验证配置保留为未提交状态，并提供恢复旧 revision 的操作。构建失败时不生成决策提交预览。commit 正文不得包含源码、私钥、token、完整环境变量或项目外绝对路径。

后续 AI 通过固定 trailers、配置 diff 和仍可用的报告摘要还原决策过程；即使详细缓存已清理，commit 中的体积、预算、口径和理由仍应足以解释当时选择。

## 12. 失败与安全

- 同一项目同时只允许一个分析任务，重复请求返回现有任务 ID。
- 构建程序与参数使用 `shell: false`，不接受未保存的页面临时命令。
- 工作目录与产物目录必须位于项目根目录。
- 日志隐藏私钥、token、密码、环境变量值和项目外敏感路径。
- 取消任务时终止完整子进程树，不发布部分报告。
- 配置生成 API 拒绝任意源码、未知字段、项目外路径和覆盖已有配置。
- MCP mutation 默认关闭，Git mutation 使用独立开关并要求用户确认。
- 决策 commit 只暂存预览列出的、由工具本次创建或更新的配置文件，不触碰工作区其他修改。
- 构建失败保留旧报告文件，但旧报告不解除分析门禁，也不允许继续停留在结果路由。
- 微信 CLI 失败只降级数据口径，不掩盖错误，也不阻断其他报告阶段。
- 报告与 `current.json` 使用临时文件、`fsync` 和原子替换。

## 13. 测试策略

### 13.1 适配器契约测试

同一套 contract tests 应用于所有内置适配器和测试 CustomAdapter：

- 检测结果、置信度和依据；
- baseline 与 optimized 完整性；
- `shell: false` 的程序和参数数组；
- 项目根目录路径约束；
- 指纹和 watch 输入完整性；
- 缺少能力时返回结构化诊断。

### 13.2 编排器集成测试

- 严格阶段顺序和状态转换；
- 两阶段环境隔离和父进程环境不变；
- 任一构建失败不更新当前报告；
- 微信 CLI 失败后的估算回退；
- 任务互斥、取消、超时和子进程清理；
- 原子报告发布；
- 启动指纹验证和 watch 失效；
- 失败后旧报告保留但门禁仍正确；
- 启动时只执行预检查，不自动启动双构建；
- 当前产物预分析不写入正式报告或解除门禁；
- 用户确认后才进入严格的双构建顺序。

### 13.3 MCP 与 Git 测试

- Web 与 MCP 返回相同 revision、配置 schema、任务状态和报告 ID；
- 默认只读、mutation 开关和 Git mutation 独立开关；
- 配置语义、预算、候选评估、diff 预览和 revision 冲突；
- `apply_config_patch` 只更新 `inspector.overrides.json`；
- 长任务立即返回 task ID，不阻塞 MCP 调用；
- 构建成功后只生成 commit 预览，不自动提交；
- 没有用户确认、构建失败或报告非 fresh 时拒绝提交；
- 精确暂存、脏目标文件、detached HEAD、非 Git 仓库和 hook 失败；
- trailers 解析、决策历史列举和跨提交比较；
- 敏感值与项目外路径不进入 MCP 响应或 commit message。

### 13.4 项目 fixture

- Vite + uni-app fixture：验证零配置检测、默认双构建、环境变量启停和默认输出目录；
- 微信原生 fixture：验证自动检测，并要求配置两个构建阶段；
- 测试 CustomAdapter：证明增加项目类型无需修改编排器。

常规测试使用假构建进程和临时项目，避免依赖真实微信网络。另提供可选的真实项目端到端验证。

### 13.5 页面测试

- 无 fresh 报告且无运行任务时，所有结果路由重定向 `/inspect`；
- 有运行任务时，所有结果路由重定向 `/loading`；
- 地址栏、导航和浏览器后退不能绕过门禁；
- 项目检查、设置和授权路由始终可达；
- 当前产物预分析、适配器修正、配置预览和排他生成；
- 7 个节点状态、耗时、警告和失败定位；
- 圆形序号节点、连续轨道和右上角分段胶囊导航；
- 流光只覆盖已完成与当前路径；
- `prefers-reduced-motion` 关闭动画；
- 发布成功后解锁并恢复原始目标；
- 微信官方统计失败时展示检查引导和估算口径。

## 14. 验收标准

1. Vite + uni-app 项目无需新增专用 scripts 即可完成完整双构建分析。
2. Inspector 启动后先展示当前产物预分析和识别结果，不自动执行双构建。
3. 用户可以修正适配器与输出目录；缺少配置时可以预览并生成根目录 `inspector.config.js`，已有配置绝不覆盖。
4. 两个阶段分别通过子进程环境关闭和开启优化器，不污染父进程。
5. 两份体积 JSON 在产物被覆盖前独立保存，并与知识图谱合并后原子发布。
6. 有根目录 `privatekey` 时优先使用微信官方统计；失败时告警、引导检查并回退估算。
7. 只有输入指纹一致且 watch 未发现变化的完整报告才是 `fresh`。
8. 完整报告发布前，任何结果路由都不能进入；无任务时显示项目检查，运行时显示 Loading 流水线。
9. Loading 页面准确展示 7 个阶段、日志、失败节点和定向流光，并支持减少动态效果。
10. 微信原生项目可被自动识别，并通过页面配置两个构建阶段完成真实对比。
11. 外部项目可通过公开 CustomAdapter 接入，无需修改 Bridge 编排器。
12. 构建失败不发布半份报告；微信 CLI 失败不会被静默吞掉或伪装成官方口径。
13. MCP 与 Web 共享 Bridge 能力和配置语义；MCP 默认只读，写配置和 Git 提交分别显式开启。
14. AI 可以按项目预算解释并预览配置建议，但只有用户确认后才能更新 overrides、启动分析或提交决策 commit。
15. 决策 commit 只包含工具本次创建或更新的配置文件，并通过稳定 trailers 支持后续 AI 还原和比较决策过程。

## 15. 非目标

- 首期不实现原生微信项目的零配置优化器。
- 不自动为消费者创建 before、after 或 analyze scripts。
- 不在源码变化时自动连续触发双构建。
- 不允许通过分析 API 临时提交任意 shell 命令、参数或环境变量。
- 不展示单阶段结果或尚未原子发布的中间报告。
- 首期不提供多项目选择首页或一个页面连接多个 Bridge。
- 首期不实现线上多租户执行，也不要求安装 Docker、Podman 或 microVM 运行时。
- 不允许 AI 因静态评估或预算达标而自动写配置、启动构建或创建 Git commit。
