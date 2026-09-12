# uni-app 分层依赖图完整技术方案

**状态：** 实施基线，待按 P0～P2 分阶段开发

**日期：** 2026-09-11

**适用仓库：** `@kaitow/wechat-optimizer` workspace

**适用平台：** uni-app Vite 编译到微信小程序

**来源：** 基于 2026-09-10 原始 PRD 及其评审结论整理，本文为唯一实施基线。

**修订说明：** 本文吸收上游 PRD 评审意见，收敛首期范围，补齐数据契约、条件编译、fixture、性能预算和可执行验收标准。DSH 不参与 P0～P2 的核心交付，待图数据协议稳定后最后实现。

## 1. 目标与交付边界

### 1.1 核心目标

建立一套可在实际 uni-app 构建上下文中运行的分层依赖分析能力，回答：

1. 页面或组件在源码中依赖哪些文件、组件和 npm 包。
2. easycom 标签最终命中哪个文件，使用了哪条规则。
3. 源码如何映射到 Rollup 模块、chunk 和微信小程序产物。
4. 产物之间是否存在缺失引用或非法跨分包同步引用。
5. 优化前后模块、chunk、产物和分包归属如何变化。

### 1.2 交付分层

| 阶段 | 交付内容 | 是否改变优化 placement |
|---|---|---:|
| P0 | 适配器语义契约、虚拟模块解析、构建上下文、fixture 基础设施 | 否 |
| P1 | Source Graph、SFC 聚合、AST 引用、页面/分包/easycom 关系 | 否 |
| P2 | Artifact Graph、跨包诊断、Provenance、报告和 Inspector 查询 | 否 |
| DSH | 独立 Host/Client 插件、AI 工具和图谱渲染 | 否，默认只读 |

P0～P2 只采集和报告事实，不直接修改业务源码、`pages.json` 或优化策略。任何 placement 行为变更必须另开 RFC，并通过真实项目对比验证。

### 1.3 非目标

首期不包含：

- Vue 运行时 Component Tree。
- `<component :is="runtimeVariable" />` 等运行时动态组件推断。
- 重新实现 `uni-mp-compiler` 或完整 Vite resolver。
- 展开整个 `node_modules` 文件树作为默认 Source Graph。
- 在小程序运行时注入分析代码。
- 让 DSH 直接执行 shell、修改配置或自动接受优化建议。

## 2. 现有代码与边界

### 2.1 复用原则

优先复用当前 workspace 已有能力，禁止平行建设第二套图模型：

- `@kaitow/wechat-optimizer-core`：报告、诊断、fingerprint、adapter contract。
- `@kaitow/wechat-optimizer`：uni-app Vite 构建期模块图、产物扫描和 placement 上下文。
- `@kaitow/wechat-artifact-analyzer`：只读产物解析能力，必要时抽取共享 resolver。
- `@kaitow/wechat-optimizer-bridge`：报告加载、构建编排和 HTTP/WebSocket 服务。
- `@kaitow/wechat-optimizer-inspector`：Node 侧查询与源码定位。
- `@kaitow/wechat-optimizer-inspector-web`：现有图渲染和交互能力。
- `@kaitow/wechat-optimizer-mcp`：复用 Core query service，不在 MCP 内重新扫描工程。

### 2.2 禁止重复的模型

以下对象必须只有一个权威定义：

- `SourceDependencyGraph`
- `ArtifactDependencyGraph`
- `DependencyProvenanceReport`
- `Diagnostic`
- graph node/relation ID 规范
- report schema version 和 fingerprint 算法

Optimizer、Bridge、Inspector、MCP 只允许增加 adapter/view 类型，不得复制核心 schema。

## 3. 总体架构

```mermaid
flowchart LR
  A["uni-app Vite configResolved"] --> B["FrameworkBuildSemantics"]
  C["Rollup ModuleGraph"] --> D["Bundle Graph Builder"]
  B --> E["Source Graph Builder"]
  F["pages.json / SFC / JS / TS"] --> E
  G["generateBundle / 微信产物目录"] --> H["Artifact Graph Builder"]
  E --> I["Provenance Builder"]
  D --> I
  H --> I
  E --> J["Layered Analysis Report"]
  D --> J
  H --> J
  I --> J
  J --> K["Bridge / Inspector / MCP"]
  J -."P2 稳定后".-> L["DSH Host / Client"]
```

### 3.1 构建期与离线期

| 能力 | 构建期 | 离线期 |
|---|---:|---:|
| Rollup 模块 ID 和 alias | 精确 | 不执行用户 Vite 配置 |
| 虚拟模块 payload | 精确 | 可解析报告中的 ID |
| `matchEasycom()` | 优先使用 | 不可用时兼容扫描 |
| SFC/JS/TS AST | 精确 | 内容 hash 缓存 |
| placement | 使用实际构建结果 | 仅读取报告，不重新推断 |
| Artifact Graph | `generateBundle` 后构建 | 扫描既有产物 |

离线分析不得自动执行业务项目的 Vite 配置，避免副作用、网络访问和环境依赖。

## 4. 统一数据契约

### 4.1 版本与分析上下文

```ts
export interface GraphSchemaIdentity {
  schemaVersion: 1
  fingerprint: string
}

export interface UniAppAnalysisContext {
  platform: 'mp-weixin'
  mode?: string
  root: string
  inputDir?: string
  outputDir?: string
  defines?: Readonly<Record<string, string | number | boolean>>
  uniVersion?: string
  adapterVersion?: string
  source: 'build-context' | 'offline-report' | 'offline-project'
}
```

fingerprint 必须由稳定排序后的 schema 数据、分析上下文和内容 hash 计算，不得包含绝对临时目录、时间戳或文件系统遍历顺序。

### 4.2 诊断契约

```ts
export type GraphDiagnosticLevel = 'info' | 'warning' | 'error'

export interface GraphDiagnostic {
  id: string
  kind: string
  level: GraphDiagnosticLevel
  message: string
  sourceId?: string
  targetId?: string
  moduleId?: string
  location?: { line: number, column: number }
  evidence?: Readonly<Record<string, unknown>>
}
```

解析器不得仅返回 `undefined` 丢失原因。所有 malformed、unresolved、unsupported 情况必须返回结果和诊断集合。

### 4.3 FrameworkBuildSemantics

```ts
export interface VirtualModuleDescriptor {
  type: 'page' | 'component'
  filepath: string
  independentRoot?: string
  protocol: 'uniapp-legacy' | 'uniapp-object'
  normalizedId: string
}

export interface ParseVirtualModuleResult {
  descriptor?: VirtualModuleDescriptor
  diagnostics: readonly GraphDiagnostic[]
}

export interface ModuleClassificationInput {
  id: string
  importer?: string
  context: UniAppAnalysisContext
}

export interface ModuleClassification {
  kind: 'virtual-page' | 'virtual-component' | 'independent-wrapper' | 'subpackage-source' | 'node-module' | 'main-source' | 'external' | 'other-virtual'
  sourceFile?: string
  subpackageRoot?: string
  independent?: boolean
  virtualProtocol?: VirtualModuleDescriptor['protocol']
}

export interface ArtifactReferenceInput {
  sourceFile: string
  request: string
  referenceType: ArtifactDependencyReferenceType
  files: ReadonlyMap<string, ArtifactFileDescriptor>
}

export interface ArtifactReferenceResult {
  target?: string
  external?: { scheme: 'plugin' | 'ext', request: string }
  status: 'resolved' | 'external' | 'unresolved' | 'dynamic'
  diagnostics: readonly GraphDiagnostic[]
}

export interface FrameworkBuildSemantics {
  capabilityVersion: 1
  parseVirtualModule: (id: string) => ParseVirtualModuleResult
  classifyModule: (input: ModuleClassificationInput) => ModuleClassification
  resolveArtifactReference: (input: ArtifactReferenceInput) => ArtifactReferenceResult
  artifactExtensions: {
    script: readonly string[]
    config: readonly string[]
    template: readonly string[]
    style: readonly string[]
    filter: readonly string[]
  }
}
```

`ProjectAdapter` 通过可选的 `createSemantics(project)` 提供该能力。旧 adapter 没有 semantics 时保持旧行为，并把 `capability-missing` 写入诊断，不阻断旧报告。

### 4.4 虚拟模块解析规则

同时支持：

```text
uniPage://<base64url(filepath)>
uniComponent://<base64url(filepath)>
uniPage://<base64url(JSON.stringify({ filepath, root }))>
uniComponent://<base64url(JSON.stringify({ filepath, root }))>
```

解析顺序：

1. 去除 Rollup `\0` 前缀和无关 query。
2. 识别 `uniPage://` 或 `uniComponent://`。
3. base64url 解码，失败生成 `uni-virtual-payload-invalid`。
4. 若 payload 是对象，只接受 `filepath: string` 和可选 `root: string`。
5. 对象 payload 使用 `root` 作为独立分包权威信息。
6. 非对象 payload 按旧版纯路径处理。
7. 所有路径统一为 POSIX canonical path；保留原始 ID 只用于证据展示。
8. malformed payload 不抛出构建级异常。

旧 `parseVirtualPath()` 保留 deprecated wrapper，内部委托新 API；wrapper 只负责兼容 tuple，不负责吞掉诊断。

### 4.5 ID 规范

```text
source:pages/home/index.vue
source:npm:lodash@4.17.21:/index.js
bundle:/project/src/pages/home/index.vue?vue&type=script&setup=true
bundle:uniPage://...
artifact:pages/home/index.js
artifact:pages/home/index.wxml
external:plugin://foo/bar
```

ID 生成要求：

- 使用 POSIX 分隔符。
- 项目内文件优先使用相对 project root 的路径。
- npm 节点保留 package name、version、resolved root 和 entry。
- 同一包不同版本必须生成不同 `packageInstanceId`。
- ID 不得使用临时目录、机器用户名或随机值。

## 5. P0：契约、构建上下文与虚拟模块

### 5.1 P0 目标

- 统一 semantics、diagnostic、analysis context 和 ID contract。
- 支持新旧 uni-app virtual payload。
- 修复虚拟页面/组件、独立分包和 node_modules 的 Bundle 分类。
- 建立所有后续阶段共用的 fixture 和 golden snapshot 基础设施。

### 5.2 P0 文件落点

- `packages/wechat-optimizer-core/src/framework-semantics.ts`
- `packages/wechat-optimizer-core/src/analysis-model.ts`
- `packages/wechat-optimizer-core/src/diagnostics.ts`
- `packages/wechat-optimizer/src/utils/uniapp/virtual.ts`
- `packages/wechat-optimizer/src/utils/uniapp/static-dependency-graph.ts`
- `packages/wechat-optimizer/src/adapters/uniapp-vite.ts` 或现有 adapter 对应位置
- `packages/wechat-optimizer-bridge/test/fixtures/uniapp-vite/`

### 5.3 P0 验收

- 旧字符串 payload 和新对象 payload 均能得到同一 canonical source file。
- `\0` 前缀、query、Windows/POSIX 路径可处理。
- malformed base64、JSON、对象结构只产生 warning，不中断构建。
- `root` 存在时独立分包分类优先于路径包含关系。
- 旧 `parseVirtualPath()` 调用方测试全部通过。
- graph node/relation 输出稳定，重复运行 fingerprint 一致。
- P0 不改变现有 `manualChunks` placement 结果。

## 6. P1：Source Graph 与 easycom

### 6.1 Source Graph 模型

```ts
export type UniAppSourceNodeKind
  = | 'app' | 'pages-config' | 'page' | 'component' | 'source-file'
    | 'uni-module' | 'npm-package' | 'external' | 'unresolved'

export interface UniAppSourceGraphNode {
  id: string
  kind: UniAppSourceNodeKind
  path?: string
  name: string
  scope: 'main' | 'subpackage' | 'node-modules' | 'external' | 'unknown'
  subpackageRoot?: string
  independent?: boolean
  packageName?: string
  packageVersion?: string
  packageInstanceId?: string
  entry?: string
  extension?: string
  isEntry?: boolean
  orphan?: boolean
  metadata?: Readonly<Record<string, unknown>>
}

export type UniAppSourceRelationKind
  = | 'app-entry' | 'declares-page' | 'declares-subpackage-page'
    | 'static-import' | 'dynamic-import' | 're-export' | 'require'
    | 'uses-component' | 'using-component' | 'easycom-component'
    | 'style-import' | 'references-package' | 'unresolved-reference'

export interface UniAppSourceGraphRelation {
  id: string
  kind: UniAppSourceRelationKind
  sourceId: string
  targetId: string
  dynamic?: boolean
  crossesPackageBoundary?: boolean
  condition?: { expression: string, active: boolean }
  location?: { line: number, column: number }
  resolution?: string
  confidence: 'exact' | 'derived'
  metadata?: Readonly<Record<string, unknown>>
}
```

### 6.2 数据来源与优先级

1. Rollup 已解析模块 ID 和 importer graph。
2. `pages.json` 的 pages、subPackages、independent、usingComponents。
3. 已初始化的 `matchEasycom(tag)`。
4. Vue SFC AST：script、script setup、template、style。
5. Babel AST：import、export、require、字面量 dynamic import。
6. 离线兼容 resolver，仅在没有构建上下文时使用。

不重新实现 Vite alias。构建期以 `configResolved` 和 Rollup 已解析 ID 为权威；离线期只使用显式传入的 alias 快照，不执行用户配置。

### 6.3 条件编译

Source Graph 必须记录分析上下文：

- `platform: mp-weixin`
- mode
- Vite define
- uni-app 编译模式
- active/inactive 条件表达式

对 `#ifdef MP-WEIXIN`、`#ifndef`、`process.env.UNI_PLATFORM` 等无法精确判定的表达式，不猜测为 active；建立 `unresolved-reference` 诊断并标记 `confidence: derived`。

### 6.4 SFC 聚合与 npm 聚合

Rollup 的 `.vue?vue&type=...` 模块在 Source Graph 聚合为 `.vue` 节点；query 模块只进入 provenance。

npm 包默认在 UI 中显示为包节点，但内部保留：

```text
source file / bundle module
  -> npm package instance
```

包节点至少保留 name、version、resolvedRoot、entry 和 packageInstanceId，支持 pnpm 嵌套依赖及同包多版本分析。

### 6.5 easycom 规则

构建期优先级：

1. script/script setup 显式导入。
2. Options API `components` 注册。
3. 页面/组件 JSON `usingComponents`。
4. `matchEasycom(tag)`。
5. 原生小程序标签过滤。
6. 生成 `easycom-unresolved` 诊断。

离线扫描器只承诺 best-effort：

- 支持 `components/<name>/<name>.*`。
- 支持 `uni_modules/*/components/<name>/<name>.*`。
- 支持 `autoscan: false`。
- 支持 custom 正则替换和规则顺序。
- 同名候选使用稳定排序，不使用文件系统返回顺序。
- 冲突关系保留全部候选，命中关系标记 `resolutionSource` 和 `confidence`。

构建期结果与离线结果不一致时，构建期结果为权威；两者都写入诊断 metadata，便于回归。

### 6.6 P1 验收

- fixture 中所有构建期确定性 easycom 结果与真实 `matchEasycom()` 一致。
- Source Graph 可从页面追踪到直接和传递源码依赖。
- 支持 import/export/re-export/require/字面量 dynamic import。
- 支持 `pages.json`、普通分包、独立分包和 `usingComponents`。
- SFC query 不污染 Source Graph 节点数量，但在 provenance 中可追踪。
- 循环依赖不会生成重复节点或无限遍历。
- npm 包 UI 聚合不丢失模块级 provenance。
- includeOrphans 默认关闭，开启后明确标记 `orphan: true`。

## 7. P2：Artifact Graph、跨包诊断与 Provenance

### 7.1 Artifact Graph 范围

扫描：

- `.js`
- `.json`
- `.wxml`
- `.wxss`
- `.wxs`

解析：

- JS `require()`、字面量 `import()`、`requirePlugin()`。
- JSON `usingComponents`、`componentGenerics`。
- WXML `<import>`、`<include>`、`<wxs src>`。
- WXSS `@import`。
- WXS `require()` 或平台支持的模块引用。
- `plugin://`、`ext://` 外部 scheme。

非字面量请求建立 `dynamic` 或 `unresolved` 诊断，不伪造本地目标。

### 7.2 Artifact 契约

```ts
export type ArtifactDependencyReferenceType
  = | 'require' | 'dynamic-import' | 'using-component'
    | 'template-import' | 'template-include' | 'style-import'
    | 'wxs-import' | 'plugin-reference' | 'external-reference'

export interface ArtifactFileDescriptor {
  id: string
  absolutePath: string
  relativePath: string
  extension: string
  scope: 'main' | 'subpackage' | 'node-modules' | 'external'
  subpackageRoot?: string
}

export interface ArtifactDependencyLink {
  id: string
  source: string
  target: string
  referenceType: ArtifactDependencyReferenceType
  sync: boolean
  request: string
  crossesPackageBoundary?: boolean
  confidence: 'exact' | 'derived'
}
```

### 7.3 引用解析

| 请求 | 处理 |
|---|---|
| `./x`、`../x` | 相对当前文件解析并补全合法后缀/index |
| `/common/x` | 相对产物根目录解析 |
| `plugin://...` | external 节点，不报本地缺失 |
| `ext://...` | external 节点，不报本地缺失 |
| 非字面量请求 | unresolved/dynamic 诊断 |

不同产物类型的候选后缀由 adapter 提供，不能在解析器内散落硬编码。

### 7.4 跨分包规则

诊断必须基于显式的 `sync`、source scope、target scope 和 reference type：

| 来源 | 目标 | 同步结论 |
|---|---|---|
| 主包 | 分包 | 非法 |
| 普通分包 A | 普通分包 B | 非法 |
| 普通分包 | 主包 | 允许 |
| 独立分包 | 主包 | 非法 |
| 独立分包 | 其他分包 | 非法 |
| 同一分包 | 同包产物 | 允许 |

静态 import 是否产生跨包违规，必须以最终产物引用和 placement 结果为准，不能只根据源码语法判断。

### 7.5 Provenance

```ts
export interface DependencyProvenanceRelation {
  id: string
  sourceLayer: 'source' | 'bundle'
  sourceId: string
  targetLayer: 'bundle' | 'artifact'
  targetId: string
  confidence: 'exact' | 'derived'
  reason: 'module-id' | 'sfc-query' | 'virtual-payload'
    | 'chunk-modules' | 'asset-emission' | 'uni-output-convention'
}

export interface ProvenanceCoverage {
  sourceToBundle: { exact: number, derived: number, unresolved: number }
  bundleToArtifact: { exact: number, derived: number, unresolved: number }
  sourceToArtifact: { exact: number, derived: number, unresolved: number }
}
```

映射规则：

- 普通文件、SFC query、virtual payload：优先 exact。
- JS chunk 使用 `OutputChunk.modules`：exact。
- JSON/WXML/WXSS/WXS 按 asset emission 或 uni-app 输出约定：分别标记 exact/derived。
- 一个源码节点可对应多个 bundle/artifact；一个 bundle 也可对应多个 artifact。
- 无法关联时不建边，计入 coverage 和 `provenance-unresolved`。

### 7.6 P2 验收

- 覆盖 JS/JSON/WXML/WXSS/WXS。
- 正确识别相对路径、根路径、`.wxs`、`plugin://`、`ext://`。
- 能区分同步、动态、外部引用。
- 产出跨包非法引用诊断，且不把外部 scheme 误报为缺失。
- `.vue -> bundle -> artifact` 至少在 fixture 中可完成追踪。
- exact、derived、unresolved 统计可复现。
- 运行两次得到相同 fingerprint 和稳定节点/边排序。

## 8. 报告与兼容性

### 8.1 报告文件

保留：

```text
dependency-graph.before.json
dependency-graph.plan.json
dependency-graph.after.json
strategy-decisions.json
```

新增：

```text
dependency-graph.source.json
dependency-graph.artifact.json
dependency-provenance.json
```

`source`、`artifact`、`provenance` 默认不落盘，除非配置开启或 Inspector 主动请求。

### 8.2 Complete Analysis Report

```ts
export interface CompleteAnalysisReport {
  schemaVersion: number
  context: UniAppAnalysisContext
  sourceGraph?: UniAppSourceDependencyGraph
  bundleGraph?: StaticDependencyGraphSnapshot
  artifactGraph?: ArtifactDependencyGraphSnapshot
  provenance?: DependencyProvenanceReport
  diagnostics: readonly GraphDiagnostic[]
}
```

旧 loader 对新增字段保持可选；旧 callback 不删除，新增 callback 也必须是可选能力。

### 8.3 兼容矩阵

| 消费方 | 无 source | 无 artifact | 无 provenance |
|---|---:|---:|---:|
| 旧 Inspector | 继续 Bundle/Artifact | 继续已有能力 | 忽略 |
| 新 Inspector | 降级 Bundle | 降级 Source/Bundle | 不显示全链路 |
| Bridge | 读取旧报告 | 读取旧报告 | 返回 coverage unavailable |
| MCP | 保留旧查询 | 保留旧查询 | 禁止伪造 trace |

### 8.4 持久化与文件布局

采用“项目内构建报告 + 用户级 Bridge 数据”的混合存储，不把所有数据集中到一个目录或一个数据库中。

#### 项目内报告

构建插件继续将构建期报告写入项目根目录：

```text
<project-root>/node_modules/.cache/zero-wechat-optimizer/
```

该目录是插件、Inspector、MCP 之间的兼容协议，保存完整 JSON 报告和本次构建的 `current.json` 指针。它必须支持被清理、被 CI 重新生成，并且不得依赖用户目录中的数据库才能完成一次构建。

#### 用户级 Bridge 数据

Bridge 使用操作系统用户数据目录保存跨项目、跨进程的数据：

| 平台 | 根目录 |
|---|---|
| macOS | `~/Library/Application Support/ZeroWechatOptimizer/` |
| Windows | `%APPDATA%/ZeroWechatOptimizer/` |
| Linux | `${XDG_DATA_HOME:-~/.local/share}/ZeroWechatOptimizer/` |

目录结构固定为：

```text
state.sqlite                 # 项目、任务、状态、索引和诊断摘要
runs/<task-id>/*.json        # 需要跨项目保留的完整报告副本
logs/                         # Bridge 日志
config.json                   # 非敏感用户配置
```

SQLite 只保存可检索的元数据和 JSON 文件引用，不保存完整 Graph 大对象。Graph、provenance、analysis report 等嵌套报告继续使用 JSON，便于导出、调试、版本兼容和前端消费。项目内报告和用户级副本都必须通过临时文件加原子重命名写入。

#### 凭证边界

授权码、Bridge 密码和访问 token 不得写入普通 JSON、日志或 SQLite。运行时优先使用 macOS Keychain、Windows Credential Manager 和 Linux Secret Service；不支持系统凭证管理器时，只允许短生命周期内存态凭证，并在 API 响应中明确降级状态。

#### 分阶段落地

- P0：抽象 `Storage` 接口，统一跨平台用户数据目录解析；项目内 JSON 协议保持不变。
- P1：增加 SQLite 元数据索引和 `runs/<task-id>` 报告副本；Bridge API 从索引读取任务列表和当前任务。
- P2：增加数据库迁移、历史清理、导入导出和容量策略。
- DSH：只消费 Bridge 返回的脱敏 canonical JSON，不直接访问 SQLite、用户目录或业务工程。

首期不引入依赖原生编译的 `better-sqlite3`，避免 Windows 和 `pnpm link` 的安装阻塞。先固定接口和 schema，再选择无需原生编译的 SQLite 实现；在此之前可使用 JSON 索引作为兼容 fallback，但不得改变 API 契约。

#### 卸载与数据清理

卸载程序与删除用户数据必须是两个明确步骤。卸载程序默认只删除 Bridge/Web 运行文件，不删除项目内的 `node_modules/.cache/zero-wechat-optimizer/`，因为该目录属于业务工程构建缓存，可能被 CI、插件或 MCP 继续使用。

Bridge 必须提供“查看占用”和“清理数据”能力：

- 默认清理 `state.sqlite`、`runs/`、`logs/`，保留 `config.json`，避免误删用户偏好。
- 用户显式选择“同时删除配置”后，才删除 `config.json`。
- 系统凭证管理器中的授权凭证必须单独撤销，不能依赖删除文件实现。
- 清理操作要求显式确认，并校验目标目录末级名称为 `ZeroWechatOptimizer`；禁止递归删除其父目录或项目目录。
- 清理前返回文件数量和总大小，清理后返回删除结果；失败项必须可见且不得伪造成功。

## 9. Fixture 与测试方案

### 9.1 最小 fixture

建立 `packages/wechat-optimizer-bridge/test/fixtures/uniapp-layered-graph/`：

```text
App.vue
main.ts
pages.json
pages/home/index.vue
pages/sub/index.vue
pages/independent/index.vue
components/x-button/x-button.vue
components/conflict-a/conflict-a.vue
components/conflict-b/conflict-b.vue
uni_modules/demo/components/demo-card/demo-card.vue
shared/package-entry.ts
node_modules fixture package
static/wxs/format.wxs
expected/source.json
expected/artifact.json
expected/provenance.json
expected/diagnostics.json
```

覆盖：

- 新旧 virtual payload。
- 普通分包和独立分包。
- easycom autoscan、custom、冲突、关闭 autoscan。
- script/script setup/Options API/usingComponents。
- alias、后缀补全、index、循环依赖。
- npm 多版本或 pnpm 嵌套实例。
- WXS、根路径、外部 scheme。
- 条件编译。
- malformed payload 和 unresolved reference。

### 9.2 测试层级

**Unit：** parser、canonical ID、resolver、AST extraction、排序、fingerprint、diagnostic。

**Integration：** 真实 uni-app Vite fixture、真实 `matchEasycom()`、Rollup module graph、`generateBundle`、产物目录扫描。

**Regression：** 旧报告 loader、旧 callback、旧 Inspector、现有 `manualChunks` placement。

**UI：** 只在 P2 完成后增加 source/artifact/provenance 视图；优先复用现有 graph renderer，不引入新图引擎。

### 9.3 验收命令

每个阶段至少提供：

```bash
pnpm --filter @kaitow/wechat-optimizer-core test
pnpm --filter @kaitow/wechat-optimizer test
pnpm --filter @kaitow/wechat-optimizer-bridge test
pnpm --filter @kaitow/wechat-optimizer-inspector test
pnpm --filter @kaitow/wechat-optimizer-mcp test
```

真实构建 fixture 的命令、Node 版本、uni-app 版本和输出目录必须记录在 fixture README 与测试日志中。

## 10. 性能与缓存预算

首期目标：

- fixture 分析额外耗时不超过普通构建的 20%。
- 单个 `.vue` 变更的 watch 增量分析 p95 不超过 500ms（不含业务构建时间）。
- 10,000 个 source nodes 的一跳查询 p95 不超过 200ms。
- 单次工具/HTTP 子图查询最多返回 500 nodes、1,000 relations，超出必须返回 `truncated` 和 continuation token。
- AST 以 canonical path + content hash 缓存。
- easycom matcher 以 platform + config hash + tag 缓存。
- provenance 只在相关 bundle/artifact 变化时失效。
- 输出前统一稳定排序，禁止依赖 `readdir` 顺序。

## 11. 实施与提交顺序

### P0

1. 建立 contract、diagnostic、analysis context。
2. 实现 virtual parser 和旧 wrapper。
3. 接入 Vite `configResolved` 上下文。
4. 修复 Rollup 分类和独立分包归属。
5. 建立 fixture、golden snapshot 和 fingerprint 测试。

建议提交：

```text
feat(core): define layered graph contracts
fix(optimizer): parse uni-app virtual payloads
test(bridge): add uni-app graph fixtures
```

### P1

1. 实现 Source Graph node/relation builder。
2. 接入 pages/subPackages/usingComponents。
3. 实现 SFC 和 JS/TS AST extraction。
4. 接入构建期 `matchEasycom()`。
5. 实现离线 best-effort easycom resolver。
6. 增加条件编译和 npm package instance 语义。

建议提交：

```text
feat(optimizer): build uni-app source graph
feat(optimizer): resolve easycom relations
test(optimizer): cover source graph fixtures
```

### P2

1. 统一 artifact resolver。
2. 增加 WXML/WXSS/WXS/JSON 引用。
3. 增加跨包同步诊断。
4. 建立 source→bundle→artifact provenance。
5. 接入报告、Bridge、Inspector、MCP 查询。
6. 增加 source/artifact/provenance 视图和降级逻辑。

建议提交：

```text
feat(optimizer): analyze layered mini-program artifacts
feat(optimizer): add source provenance reports
feat(inspector): expose layered graph queries
```

P0～P2 每阶段完成后单独测试、审查和提交；不得等待 DSH 完成后才验证核心图协议。

## 12. DSH：最后实现

### 12.1 前置条件

只有以下条件全部满足，才开始 DSH：

- P2 report schema 已冻结至少一个版本。
- graph ID、fingerprint、diagnostic、coverage 已稳定。
- Bridge/Inspector/MCP 使用同一 query service。
- fixture 已覆盖 source/bundle/artifact/provenance/diff。
- 旧报告兼容测试通过。

### 12.2 DSH 范围

DSH 作为独立可选包：

```text
packages/dsh-plugin-wechat-optimizer/
```

Host 提供 local-report 和 Bridge provider；Client 只消费脱敏的 canonical JSON 和 render descriptor。DSH 不重新扫描业务工程、不 import Node-only 构建代码、不改变优化 placement。

首期只读工具：

- experiment summary
- compare runs
- hotspots
- bounded graph query
- source/bundle/artifact trace
- diagnostics
- render graph descriptor

候选构建、接受候选、应用 patch 放在独立 mutation tools 中，默认禁用，必须经过权限和用户确认。

### 12.3 DSH 工具契约

所有查询支持：

- `maxNodes`、`maxRelations`、`depth`。
- layer/run/subpackage/package/relation kind 过滤。
- `truncated`、`totalNodes`、`totalRelations`、continuation token。
- evidence IDs。
- 稳定 graphRef 和 fingerprint。

AI 建议必须包含：假设、证据、单变量 config patch、预期收益区间、风险、验证计划和回滚计划。

### 12.4 DSH DoD

- 旧报告可降级为文本摘要。
- 全量图不进入模型上下文或 Session log。
- Client 缺失时 Tool 仍返回 canonical summary。
- replay 不依赖临时文件路径或当前进程状态。
- mutation tools 默认不可见且不可执行。
- DSH 包不成为 optimizer 生产依赖。

## 13. 风险与决策

| 风险 | 决策 |
|---|---|
| uni-app virtual payload 演进 | capabilityVersion + 宽容解析 + 稳定诊断 |
| easycom 版本差异 | 构建期真实 matcher 优先，离线模式 best-effort |
| alias/配置副作用 | 构建期读取 configResolved，离线不执行 Vite 配置 |
| SFC 产物映射不完全 | exact/derived/unresolved 分层，不伪造边 |
| npm 多实例 | packageInstanceId 保留版本和 resolved root |
| 条件编译 | context + condition metadata，不默认猜测 active |
| 当前工作树临时目录 | 根 `.gitignore` 排除；施工前只提交目标源码 |
| DSH 过早绑定 | P2 schema 冻结后独立实现 |

## 14. Definition of Done

### P0

- [ ] semantics、diagnostic、context、ID 契约落地并有单元测试。
- [ ] 新旧 virtual payload、malformed payload、root 归属均通过 fixture。
- [ ] 旧 API、旧报告和旧 placement 不回归。

### P1

- [ ] 可达页面、组件、源码模块进入 Source Graph。
- [ ] SFC query 聚合且 provenance 可追踪。
- [ ] 构建期 easycom 与真实 matcher 一致。
- [ ] 离线 resolver 有稳定排序和明确降级诊断。
- [ ] 条件编译、usingComponents、npm 多实例和循环依赖有测试。

### P2

- [ ] Artifact Graph 覆盖 JS/JSON/WXML/WXSS/WXS 和外部 scheme。
- [ ] 跨包同步引用诊断可复现。
- [ ] `.vue → bundle → artifact` 可在 fixture 中完整追踪。
- [ ] coverage、confidence、reason 和 fingerprint 已进入报告。
- [ ] Bridge/Inspector/MCP 只消费 Core query service。

### DSH

- [ ] P2 schema 冻结后再开发。
- [ ] Host/Client 边界清晰，Node-only 代码不进入 Client。
- [ ] 只读工具默认可用，mutation tools 默认关闭。
- [ ] 图谱可分页、可 replay、可降级为摘要。

## 15. 单入口收归计划

### 15.1 目标

Inspector 对用户只暴露一个页面入口：

```text
http://127.0.0.1:4173/
```

Bridge 负责同源提供页面、HTTP API、WebSocket、授权和报告数据。`5173` 仅保留为前端开发进程的内部端口，不作为产品入口、验收入口或文档推荐地址。

### 15.2 运行模式

| 模式 | 页面入口 | Bridge | Vite | 使用场景 |
|---|---|---|---|---|
| 验收/日常使用 | `4173` | 必须 | 不启动 | 查看真实报告、授权和实时数据 |
| Web 开发 | `5173` | `4173` | 启动 | 修改 Vue 页面时热更新 |
| 一键开发 | `4173` | 自动启动 | 内部启动并代理 | 开发者只执行一个命令 |
| 构建发布 | `4173` | 托管构建产物 | 不启动 | 交付和人工验收 |

### 15.3 包边界

不删除 `@kaitow/wechat-optimizer-inspector-web`。该包是浏览器构建边界，负责 Vue 页面和前端状态；`@kaitow/wechat-optimizer-inspector` 的 `client` 子入口负责浏览器安全的 Bridge 客户端；Bridge 只负责服务端能力和静态资源托管。

```text
wechat-optimizer-inspector-web  -> 页面与浏览器状态
wechat-optimizer-inspector       -> client 子入口与 CLI/报告读取
wechat-optimizer-bridge          -> API/WebSocket/授权/静态托管
```

删除 Web 包会把 Vue、Vite、ECharts 等前端依赖带入 Bridge，并破坏 Node/Browser 边界，因此不作为本计划目标。

### 15.4 实施 ticket

| Ticket | 优先级 | 内容 | 验收标准 |
|---|---|---|---|
| ENTRY-01 | P0 | 统一产品入口和默认打开地址 | CLI 只推荐并打开 `4173/`，页面可完成授权、报告读取和 WebSocket 连接 |
| ENTRY-02 | P0 | 区分 `dev:web` 与验收启动 | 文档和普通启动命令不再要求用户访问 `5173` |
| ENTRY-03 | P0 | 增加根级一键启动命令 | `pnpm dev` 能启动 Bridge 与 Web 开发服务；子进程退出时全部清理 |
| ENTRY-04 | P0 | 统一端口与 Bridge 地址配置 | 支持 `INSPECTOR_BRIDGE_PORT`、`INSPECTOR_WEB_PORT`，Windows/macOS 行为一致 |
| ENTRY-05 | P1 | 开发页连接状态收归 | `5173` 只显示开发态诊断，授权、数据和最终入口仍指向 `4173` |
| ENTRY-06 | P1 | 旧入口和错误路由清理 | 未启动 Bridge 时不显示伪造业务页面；错误页明确提示启动 Bridge 的命令 |
| ENTRY-07 | P1 | 单入口人工回归 | 验证授权码刷新、构建报告、Graph、分析页、源码访问和 WebSocket 重连 |
| ENTRY-08 | P2 | 发布启动封装 | 提供 `pnpm build:all` 后可直接启动 Bridge 托管页面，避免手工启动 Vite |

### 15.5 命令契约

```bash
# 日常使用和验收
pnpm build:all
pnpm start -- --project-root <miniapp-dir>
# 访问 http://127.0.0.1:4173/

# 页面开发
pnpm dev -- --project-root <miniapp-dir>
# 用户仍以 4173 为主入口，5173 仅为内部热更新服务
```

根级命令必须使用 Node API 管理子进程和路径，不依赖 Unix-only 的 `&`、`kill`、`$!` 或 `/bin/sh`，确保 Windows 可执行。

### 15.6 完成条件

- [ ] 普通用户只需知道并访问 `4173/`。
- [ ] `5173` 不出现在普通使用文档和 CLI 主提示中。
- [ ] Bridge 未启动时，页面明确显示连接失败原因和启动命令。
- [ ] `pnpm dev`、`pnpm build:all` 在 macOS 和 Windows 的命令行参数、退出清理和端口覆盖行为一致。
- [ ] 不新增第三套页面逻辑，不复制授权、报告或 Graph 状态管理。

## 16. 多项目与沙箱计划

### 16.1 结论

全局 `wechat-inspector` 可以服务多个小程序项目，但不能让多个项目共享当前 Bridge 进程中的隐式状态。第一阶段采用项目级应用沙箱，暂不引入 Docker、虚拟机或操作系统级沙箱；当支持自动安装依赖、执行构建或处理不可信项目时，再评估 OS 沙箱。

### 16.2 隔离边界

每个项目都必须拥有独立的：

- `projectId`、规范化绝对路径和项目显示名；
- Bridge 会话、授权码、WebSocket 订阅和当前报告；
- 用户数据目录下的 `runs/<projectId>/`、日志和索引记录；
- 项目内 optimizer cache 的读取范围；
- 构建子进程、超时、退出和取消状态。

路径访问必须通过统一的 `ProjectWorkspace` 校验：所有报告、源码、配置和构建输出都必须位于当前项目根目录或明确允许的依赖目录内；拒绝 `..` 穿越、符号链接逃逸、根目录和同前缀目录误判。前端只接收 `projectId` 和脱敏相对路径，不接收任意绝对路径。

### 16.3 生命周期

```text
全局 CLI
  -> project add <path>
  -> project list
  -> project use <projectId>
  -> project remove <projectId> --confirm
  -> run / inspect / remove
```

默认仍使用单项目快捷模式：`wechat-inspector run --project-root <path>`。多项目模式只在用户显式选择项目后切换，避免把一个项目的授权和 Graph 数据展示到另一个项目。

### 16.4 实施 ticket

| Ticket | 优先级 | 内容 | 验收标准 |
|---|---|---|---|
| PROJECT-01 | P0 | 引入 `ProjectWorkspace` 和 projectId | 所有 Bridge 文件读取均经过根目录校验，越界访问返回明确 reason |
| PROJECT-02 | P0 | 按项目隔离授权和运行数据 | 两个项目同时运行时 Token、报告、日志和 WebSocket 事件不串线 |
| PROJECT-03 | P1 | 项目注册表和切换 API | 可添加、列出、选择和移除项目；注册表不保存凭证 |
| PROJECT-04 | P1 | 每项目独立构建子进程 | 构建超时、取消、退出码和日志归属明确，Windows 可清理进程树 |
| PROJECT-05 | P1 | 全局命令参数收口 | `wechat-inspector run --project <id>` 与 `--project-root <path>` 行为一致 |
| PROJECT-06 | P2 | 依赖安装和构建权限门 | 默认只读；`--allow-package-install`、构建和写入动作必须显式确认 |
| PROJECT-07 | P2 | OS 沙箱评估 | 针对 macOS、Windows、Linux 给出能力矩阵；未满足条件时不宣称已沙箱化 |

### 16.5 存储布局

```text
ZeroWechatOptimizer/
  state.sqlite                 # 项目注册表、运行索引，不存源码和 Token
  config.json                  # 全局非敏感配置
  projects/<projectId>.json    # 脱敏项目元数据
  runs/<projectId>/            # 报告、诊断和运行日志
  logs/<projectId>/            # Bridge 日志
```

项目内 `node_modules/.cache/zero-wechat-optimizer/` 仍是构建插件的权威缓存；用户目录只保存索引、复制的历史报告和诊断快照。卸载时按项目或全局范围显式确认，不能删除用户项目根目录。

### 16.6 项目配置权威性

平台和适配器必须由项目工程根目录的 `inspector.config.ts`（或 `.js`、`.mjs`、`.cjs`）声明，不能只依赖全局命令参数。当前支持范围固定为 UniApp Vite 微信小程序：

```ts
export default {
  adapter: 'uniapp-vite',
  platform: 'mp-weixin',
}
```

项目注册表只保存路径、项目 ID 和检测摘要，不覆盖工程配置。`project add` 和 `run` 的校验顺序固定为：读取项目配置 -> 校验适配器和平台 -> 检测工程证据 -> 比较冲突。非 UniApp Vite 微信小程序工程必须失败并说明原因，不能通过全局参数强行覆盖项目配置。

## 17. 图运行时体积优化（后续）

### 17.1 当前状态

Inspector Web 已通过路由懒加载和 Vite 分块降低首屏负担：入口主 chunk 约 `35 kB`，`AnalysisView` 和图运行时仅在进入 `/analysis` 后加载。当前 `graph-runtime` 约 `530 kB`，主要来自 `vis-network`，该体积问题已记录为后续优化项，不阻断当前功能交付。

### 17.2 优化路线

| 路线 | 方案 | 优点 | 风险 |
|---|---|---|---|
| A | 评估并替换为轻量 Canvas/WebGL 图引擎 | 真正降低分析页体积，减少运行时依赖 | 需要重写 PhysicsGraph 适配层，可能改变布局和交互 |
| B | CDN/ESM 外置 `vis-network` 和 `vis-data` | 改动较小，分析页本地 chunk 可减少约 500 kB | 依赖外网，离线、内网和完全可复现部署不可用 |
| C | 保留本地依赖并继续细分按需能力 | 默认可靠，兼容离线 Bridge | 单个图运行时 chunk 仍然较大 |

### 17.3 后续约束

- 默认构建继续使用本地依赖，不能因体积优化破坏 Bridge 离线页面。
- CDN 必须是显式构建模式，不能默默改变生产资源来源。
- 替换图引擎前必须保持节点筛选、拖拽、缩放、定位、导出和循环依赖展示能力。
- 以首页首屏 gzip 体积、分析页首次进入 gzip 体积和离线可用性作为对比指标。
- 后续 ticket：`WEB-SIZE-01` 评估轻量图引擎；`WEB-SIZE-02` 验证 CDN/ESM 外置；`WEB-SIZE-03` 完成方案选型后的运行时回归。
