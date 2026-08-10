# Flexible Dependency Graph 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 将 `@zero/wechat-optimizer-inspector-web` 的 Graph 分析页从固定三列 SVG 升级为基于 `vis-network` 的柔性力导向依赖图，含流光方向动画、结构化 Tooltip、右侧完整详情、关系定位/聚焦和 Graph 页面配置弹窗。

**架构：** 纯逻辑层（适配器、索引、焦点状态、可见性、配置、物理、导出、弹窗草稿）全部放在 `src/lib/`，可独立单元测试；组件层（`PhysicsGraph`、`GraphTooltip`、`GraphSettingsModal`、扩展后的 `GraphSelectionPanel`）通过 props/emits 与纯逻辑层连接；`AnalysisView` 负责编排。`PhysicsGraph` 通过可注入的 `NetworkFactory` 隔离 vis-network，使组件测试无需真实 Canvas。

**技术栈：** Vue 3 TSX（@vitejs/plugin-vue-jsx）、vis-network 9.x + vis-data、Vitest（组件测试用 happy-dom + @vue/test-utils）、pnpm workspace、antfu ESLint 风格（无分号、单引号、2 空格缩进）。

**规格：** `docs/superpowers/specs/2026-08-10-flexible-dependency-graph-design.md`

---

## 文件结构

### 新建（纯逻辑，`packages/wechat-optimizer-inspector-web/src/lib/`）

| 文件 | 职责 |
| --- | --- |
| `graph-adapter.ts` | GraphDataAdapter：阶段报告 → 语义节点/边；来源分类、文件类型、Tag、MOVED、节点半径 |
| `graph-index.ts` | 完整关系索引（入边/出边/邻居），不受可见集合影响 |
| `graph-focus.ts` | GraphFocusController：pinned/located/focused/hovered 状态机 |
| `graph-visibility.ts` | 可见性策略：分组、查询、聚焦邻域、强制节点、节点上限截断 |
| `graph-preferences.ts` | GraphPreferences 模型、默认值、校验、按字段合并解析、localStorage 仓库、项目 Key 派生 |
| `graph-physics.ts` | 物理预设（vue-devtools/soft/compact）与动画降级解析 |
| `graph-export.ts` | PNG（Canvas）与 SVG（语义数据 + 稳定坐标）导出 |
| `graph-settings-draft.ts` | 配置弹窗草稿纯逻辑：创建/脏检测/Tab 恢复/全部恢复/提交钳制 |
| `vis-network-factory.ts` | 真实 vis-network NetworkFactory（DataSet 增量同步），仅浏览器使用 |

每个新 lib 文件都有同名 `.test.ts`。

### 新建（组件，`src/components/`）

| 文件 | 职责 |
| --- | --- |
| `PhysicsGraph.tsx` | vis-network 生命周期、数据同步、事件、流光 overlay、脉冲、销毁 |
| `GraphTooltip.tsx` | 单一 DOM 浮层，展示关键摘要与 Tag |
| `GraphSettingsModal.tsx` | 居中配置弹窗（≤640px）、三 Tabs、草稿、分裂恢复按钮、二次确认 |
| `PhysicsGraph.test.tsx` / `GraphTooltip.test.tsx` / `GraphSettingsModal.test.tsx` | happy-dom 组件测试 |

### 修改

| 文件 | 变更 |
| --- | --- |
| `src/components/GraphSelectionPanel.tsx` | 改为语义节点输入；Tag 展示；每行“定位”；“聚焦此节点”独立按钮；完整关系列表 |
| `src/pages/AnalysisView.tsx` | 接线新数据流：适配器、焦点、可见性、配置、工具栏（页面配置/导出/全屏）、Tooltip 编排、降级提示 |
| `src/lib/graph-model.ts` | 导出 `createExplorerGroups`（仅加 export，不改逻辑） |
| `src/styles.css` | 追加物理图、Tooltip、弹窗、Tag、按钮、脉冲样式（不改已有规则） |
| `package.json` | 依赖新增 `vis-network`、`vis-data`；devDeps 新增 `happy-dom`、`@vue/test-utils` |

### 删除

| 文件 | 说明 |
| --- | --- |
| `src/components/DependencyGraph.tsx` | 旧固定三列 SVG，被 `PhysicsGraph` 取代（任务 13 完成后删除） |

---

## 并行执行策略

任务 1–8 是互不依赖的纯逻辑模块（文件集完全不相交），可并行执行；任务 9–12 是组件层，依赖任务 1–8 的类型与函数，但四个任务文件集互不相交，可并行执行；任务 13（接线）与任务 14（验证）必须串行在最后。

- **波次 A（并行）：** 任务 1、2、3、4、5、6、7、8
- **波次 B（并行）：** 任务 9、10、11、12
- **波次 C（串行）：** 任务 13 → 任务 14

并行执行时由编排者统一 commit，子任务工作者**不要执行任何 git 命令**，只写文件、跑测试并汇报。

**通用命令（所有任务在包目录执行）：**

```bash
cd packages/wechat-optimizer-inspector-web
pnpm vitest run src/lib/<file>.test.ts   # 定向测试
pnpm vitest run                           # 全量测试
pnpm build                                # vite build
cd ../.. && pnpm typecheck:web            # 类型检查
```

**代码风格：** antfu（无分号、单引号、2 空格）。提交前可运行 `pnpm lint`（仓库根）。

---

### 任务 0：基线准备（编排者执行，已完成）

- [x] **步骤 1：创建工作分支**

```bash
git checkout -b codex/flexible-dependency-graph
```

- [x] **步骤 2：安装 workspace 依赖**

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/packages/opmization-graph
pnpm install
```

- [x] **步骤 3：添加新依赖**

在 `packages/wechat-optimizer-inspector-web` 中：dependencies 增加 `vis-network`、`vis-data`；devDependencies 增加 `happy-dom`、`@vue/test-utils`。

```bash
cd packages/wechat-optimizer-inspector-web
pnpm add vis-network vis-data
pnpm add -D happy-dom @vue/test-utils
```

- [x] **步骤 4：提交基线**

```bash
git add docs package.json pnpm-lock.yaml packages/wechat-optimizer-inspector-web/package.json
git commit -m "chore: prepare flexible dependency graph baseline"
```

---

### 任务 1：GraphDataAdapter（来源分类 / 文件类型 / Tag / MOVED）

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/lib/graph-adapter.ts`
- 测试：`packages/wechat-optimizer-inspector-web/src/lib/graph-adapter.test.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
// src/lib/graph-adapter.test.ts
import type { GraphStageNode, GraphStageReport } from './graph-model'
import type { StrategyDecisionInput } from './node-decisions'
import { describe, expect, it } from 'vitest'
import {
  applyMovedVerification,
  classifyFileType,
  classifySource,
  createSemanticGraph,
  detectMovedIds,
  extensionOf,
  nodeRadius,
  primaryStatusTag,
} from './graph-adapter'

function makeNode(overrides: Partial<GraphStageNode> & { id: string }): GraphStageNode {
  return { ...overrides }
}

function makeReport(
  nodes: GraphStageNode[],
  links: Array<{ source: string, target: string }> = [],
  stage: GraphStageReport['stage'] = 'after',
): GraphStageReport {
  return { stage, nodes, links, diagnostics: [] }
}

describe('extensionOf', () => {
  it('prefers the explicit extension field and strips dots', () => {
    expect(extensionOf(makeNode({ id: 'a', extension: '.VUE' }))).toBe('vue')
  })

  it('parses the extension from the id and strips query strings', () => {
    expect(extensionOf(makeNode({ id: 'pages/index.vue?inline' }))).toBe('vue')
  })

  it('returns empty for extensionless ids', () => {
    expect(extensionOf(makeNode({ id: 'vendors~main' }))).toBe('')
  })
})

describe('classifySource', () => {
  it('classifies virtual modules', () => {
    expect(classifySource(makeNode({ id: '\0virtual:vue' }))).toBe('virtual')
    expect(classifySource(makeNode({ id: 'virtual:psy-sdk' }))).toBe('virtual')
  })

  it('classifies assets by extension', () => {
    expect(classifySource(makeNode({ id: 'static/logo.png' }))).toBe('asset')
    expect(classifySource(makeNode({ id: 'fonts/icon.ttf' }))).toBe('asset')
  })

  it('classifies npm modules by package name', () => {
    expect(classifySource(makeNode({ id: 'node_modules/vue/index.js', packageName: 'vue' }))).toBe('npm')
  })

  it('classifies extensionless chunk nodes', () => {
    expect(classifySource(makeNode({ id: 'vendors~main', chunk: 'vendors' }))).toBe('chunk')
  })

  it('classifies regular source files', () => {
    expect(classifySource(makeNode({ id: 'pages/index/index.vue' }))).toBe('source')
  })

  it('falls back to unresolved when nothing matches', () => {
    expect(classifySource(makeNode({ id: 'unknown' }))).toBe('unresolved')
  })
})

describe('classifyFileType', () => {
  it.each([
    ['pages/index.vue', 'vue'],
    ['src/store.ts', 'ts'],
    ['src/util.tsx', 'ts'],
    ['src/main.js', 'js'],
    ['src/helper.mjs', 'js'],
    ['manifest.json', 'json'],
    ['app.wxss', 'wxss'],
    ['theme.css', 'css'],
    ['pages/index.wxml', 'wxml'],
    ['static/logo.png', 'image'],
    ['static/font.woff2', 'font'],
    ['README', 'other'],
  ])('maps %s to %s', (id, expected) => {
    expect(classifyFileType(makeNode({ id }))).toBe(expected)
  })
})

describe('primaryStatusTag', () => {
  it('prefers CONFLICT over other tags', () => {
    expect(primaryStatusTag(['ENTRY', 'CONFLICT', 'MOVED'])).toBe('CONFLICT')
  })

  it('returns undefined without tags', () => {
    expect(primaryStatusTag([])).toBeUndefined()
  })
})

describe('nodeRadius', () => {
  it('grows with degree and caps at 26', () => {
    expect(nodeRadius(0, 0)).toBe(15)
    expect(nodeRadius(3, 2)).toBe(20)
    expect(nodeRadius(10, 10)).toBe(26)
  })
})

describe('detectMovedIds', () => {
  it('marks nodes whose ownership changed between before and current', () => {
    const before = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })], [], 'before')
    const after = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesB' })])
    expect(detectMovedIds(before, after)).toEqual(new Set(['pages/a.vue']))
  })

  it('ignores nodes with identical ownership', () => {
    const before = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })], [], 'before')
    const after = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })])
    expect(detectMovedIds(before, after)).toEqual(new Set())
  })

  it('ignores nodes missing from the before report and tolerates query suffixes', () => {
    const before = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })], [], 'before')
    const after = makeReport([
      makeNode({ id: 'pages/a.vue?inline', subpackage: 'pagesB' }),
      makeNode({ id: 'pages/new.vue', subpackage: 'pagesB' }),
    ])
    expect(detectMovedIds(before, after)).toEqual(new Set(['pages/a.vue?inline']))
  })

  it('returns empty without a before report', () => {
    expect(detectMovedIds(undefined, makeReport([makeNode({ id: 'a.vue' })]))).toEqual(new Set())
  })
})

describe('createSemanticGraph', () => {
  const decisions: StrategyDecisionInput[] = [
    { id: 'pages/conflict.vue', status: 'conflict', strategyName: 'move' },
    { id: 'pages/kept.vue', status: 'retained', strategyName: 'keep' },
    { id: 'pages/skip.vue', status: 'skipped', strategyName: 'skip' },
  ]

  it('builds nodes with degrees, source tags and deduplicated edges', () => {
    const report = makeReport(
      [
        makeNode({ id: 'app.vue', isEntry: true }),
        makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' }),
        makeNode({ id: 'node_modules/vue/index.js', packageName: 'vue' }),
      ],
      [
        { source: 'app.vue', target: 'pages/a.vue' },
        { source: 'app.vue', target: 'pages/a.vue' },
        { source: 'pages/a.vue', target: 'node_modules/vue/index.js' },
        { source: 'ghost.vue', target: 'app.vue' },
      ],
    )
    const graph = createSemanticGraph({ report, decisions })
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges).toHaveLength(2)
    const entry = graph.nodeIndex.get('app.vue')!
    expect(entry.outDegree).toBe(2)
    expect(entry.inDegree).toBe(0)
    expect(entry.sourceTags).toEqual(['SOURCE'])
    expect(entry.statusTags).toContain('ENTRY')
    expect(graph.nodeIndex.get('node_modules/vue/index.js')!.sourceTags).toEqual(['NPM'])
  })

  it('marks DUPLICATE when one package spans multiple scopes', () => {
    const report = makeReport([
      makeNode({ id: 'node_modules/dayjs/a.js', packageName: 'dayjs', subpackage: 'pagesA' }),
      makeNode({ id: 'node_modules/dayjs/b.js', packageName: 'dayjs', subpackage: 'pagesB' }),
    ])
    const graph = createSemanticGraph({ report })
    expect(graph.nodes.every(node => node.statusTags.includes('DUPLICATE'))).toBe(true)
  })

  it('maps decision statuses to CONFLICT / RETAINED / SKIPPED tags', () => {
    const report = makeReport([
      makeNode({ id: 'pages/conflict.vue' }),
      makeNode({ id: 'pages/kept.vue' }),
      makeNode({ id: 'pages/skip.vue' }),
    ])
    const graph = createSemanticGraph({ report, decisions })
    expect(graph.nodeIndex.get('pages/conflict.vue')!.statusTags).toContain('CONFLICT')
    expect(graph.nodeIndex.get('pages/kept.vue')!.statusTags).toContain('RETAINED')
    expect(graph.nodeIndex.get('pages/skip.vue')!.statusTags).toContain('SKIPPED')
  })

  it('marks MOVED from the before report', () => {
    const before = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' })], [], 'before')
    const report = makeReport([makeNode({ id: 'pages/a.vue', subpackage: 'pagesB' })])
    const graph = createSemanticGraph({ report, beforeReport: before })
    expect(graph.nodeIndex.get('pages/a.vue')!.statusTags).toContain('MOVED')
  })
})

describe('applyMovedVerification', () => {
  it('drops MOVED tags rejected by the mapping bridge and keeps verified ones', async () => {
    const before = makeReport([
      makeNode({ id: 'pages/a.vue', subpackage: 'pagesA' }),
      makeNode({ id: 'pages/b.vue', subpackage: 'pagesA' }),
    ], [], 'before')
    const report = makeReport([
      makeNode({ id: 'pages/a.vue', subpackage: 'pagesB' }),
      makeNode({ id: 'pages/b.vue', subpackage: 'pagesB' }),
    ])
    const graph = createSemanticGraph({ report, beforeReport: before })
    const verified = await applyMovedVerification(graph, nodeId => nodeId === 'pages/a.vue')
    expect(verified.nodeIndex.get('pages/a.vue')!.statusTags).toContain('MOVED')
    expect(verified.nodeIndex.get('pages/b.vue')!.statusTags).not.toContain('MOVED')
  })

  it('returns the same graph when nothing is marked MOVED', async () => {
    const graph = createSemanticGraph({ report: makeReport([makeNode({ id: 'a.vue' })]) })
    expect(await applyMovedVerification(graph, () => false)).toBe(graph)
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/lib/graph-adapter.test.ts`
预期：FAIL，报错 `Failed to resolve import "./graph-adapter"`

- [ ] **步骤 3：编写最少实现代码**

```ts
// src/lib/graph-adapter.ts
import type { GraphStageNode, GraphStageReport } from './graph-model'
import type { StrategyDecisionInput } from './node-decisions'

export type AnalysisStageName = GraphStageReport['stage']
export type GraphNodeSource = 'source' | 'npm' | 'chunk' | 'virtual' | 'asset' | 'unresolved'
export type GraphFileType = 'vue' | 'ts' | 'js' | 'json' | 'css' | 'wxml' | 'wxss' | 'image' | 'font' | 'other'
export type GraphSourceTag = 'SOURCE' | 'NPM' | 'CHUNK' | 'VIRTUAL' | 'ASSET' | 'UNRESOLVED'
export type GraphStatusTag = 'MOVED' | 'CONFLICT' | 'ENTRY' | 'DUPLICATE' | 'RETAINED' | 'SKIPPED'

export interface SemanticGraphNode {
  id: string
  path: string
  label: string
  source: GraphNodeSource
  fileType: GraphFileType
  subpackage?: string
  chunk?: string
  packageName?: string
  isEntry: boolean
  sourceTags: GraphSourceTag[]
  statusTags: GraphStatusTag[]
  inDegree: number
  outDegree: number
  radius: number
}

export interface SemanticGraphEdge {
  id: string
  source: string
  target: string
}

export interface SemanticGraph {
  stage: AnalysisStageName
  nodes: SemanticGraphNode[]
  edges: SemanticGraphEdge[]
  nodeIndex: Map<string, SemanticGraphNode>
}

export interface GraphAdapterInput {
  report: GraphStageReport
  beforeReport?: GraphStageReport
  decisions?: readonly StrategyDecisionInput[]
}

const SOURCE_TAG_BY_SOURCE: Record<GraphNodeSource, GraphSourceTag> = {
  source: 'SOURCE',
  npm: 'NPM',
  chunk: 'CHUNK',
  virtual: 'VIRTUAL',
  asset: 'ASSET',
  unresolved: 'UNRESOLVED',
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'bmp'])
const FONT_EXTENSIONS = new Set(['woff', 'woff2', 'ttf', 'otf', 'eot'])
const ASSET_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, ...FONT_EXTENSIONS, 'mp3', 'wav', 'mp4'])
const STATUS_TAG_PRIORITY: GraphStatusTag[] = ['CONFLICT', 'MOVED', 'DUPLICATE', 'ENTRY', 'RETAINED', 'SKIPPED']

export function normalizeModuleId(value: string): string {
  return value.replaceAll('\\', '/').split('?')[0]
}

export function extensionOf(node: Pick<GraphStageNode, 'id' | 'extension'>): string {
  if (node.extension)
    return node.extension.replace(/^\./, '').toLowerCase()
  const path = normalizeModuleId(node.id)
  const dot = path.lastIndexOf('.')
  const slash = path.lastIndexOf('/')
  if (dot <= slash || dot === path.length - 1)
    return ''
  return path.slice(dot + 1).toLowerCase()
}

export function classifySource(node: GraphStageNode): GraphNodeSource {
  if (node.id.startsWith('\0') || node.id.startsWith('virtual:') || node.id.startsWith('virtual/'))
    return 'virtual'
  const extension = extensionOf(node)
  if (ASSET_EXTENSIONS.has(extension))
    return 'asset'
  if (node.packageName)
    return 'npm'
  if (node.chunk && !extension)
    return 'chunk'
  if (extension || normalizeModuleId(node.id).includes('/'))
    return 'source'
  return 'unresolved'
}

export function classifyFileType(node: GraphStageNode): GraphFileType {
  const extension = extensionOf(node)
  if (extension === 'vue')
    return 'vue'
  if (['ts', 'tsx', 'mts', 'cts'].includes(extension))
    return 'ts'
  if (['js', 'jsx', 'mjs', 'cjs'].includes(extension))
    return 'js'
  if (extension === 'json')
    return 'json'
  if (extension === 'wxss')
    return 'wxss'
  if (['css', 'less', 'scss', 'sass', 'styl'].includes(extension))
    return 'css'
  if (['wxml', 'html', 'htm'].includes(extension))
    return 'wxml'
  if (IMAGE_EXTENSIONS.has(extension))
    return 'image'
  if (FONT_EXTENSIONS.has(extension))
    return 'font'
  return 'other'
}

export function primaryStatusTag(tags: readonly GraphStatusTag[]): GraphStatusTag | undefined {
  for (const tag of STATUS_TAG_PRIORITY) {
    if (tags.includes(tag))
      return tag
  }
  return undefined
}

export function nodeRadius(inDegree: number, outDegree: number): number {
  const degree = inDegree + outDegree
  if (degree >= 12)
    return 26
  if (degree >= 5)
    return 20
  return 15
}

export function detectMovedIds(before: GraphStageReport | undefined, current: GraphStageReport): Set<string> {
  const moved = new Set<string>()
  if (!before)
    return moved
  const beforeById = new Map(before.nodes.map(node => [normalizeModuleId(node.id), node]))
  for (const node of current.nodes) {
    const previous = beforeById.get(normalizeModuleId(node.id))
    if (!previous)
      continue
    if (ownershipKey(previous) !== ownershipKey(node))
      moved.add(node.id)
  }
  return moved
}

export function createSemanticGraph(input: GraphAdapterInput): SemanticGraph {
  const { report } = input
  const decisions = input.decisions ?? []
  const movedCandidates = detectMovedIds(input.beforeReport, report)
  const nodeIds = new Set(report.nodes.map(node => node.id))
  const inbound = new Map<string, number>()
  const outbound = new Map<string, number>()
  const edges: SemanticGraphEdge[] = []
  const seenEdges = new Set<string>()
  for (const link of report.links) {
    if (!nodeIds.has(link.source) || !nodeIds.has(link.target))
      continue
    if (seenEdges.has(`${link.source}\u0000${link.target}`))
      continue
    seenEdges.add(`${link.source}\u0000${link.target}`)
    edges.push({ id: `${link.source}\u0000${link.target}`, source: link.source, target: link.target })
    outbound.set(link.source, (outbound.get(link.source) ?? 0) + 1)
    inbound.set(link.target, (inbound.get(link.target) ?? 0) + 1)
  }
  const duplicatePackages = findDuplicatePackages(report.nodes)
  const decisionIndex = indexDecisions(decisions)
  const nodes: SemanticGraphNode[] = report.nodes.map((node) => {
    const source = classifySource(node)
    const inDegree = inbound.get(node.id) ?? 0
    const outDegree = outbound.get(node.id) ?? 0
    const statuses = decisionStatuses(decisionIndex, node)
    const statusTags: GraphStatusTag[] = []
    if (node.isEntry)
      statusTags.push('ENTRY')
    if (movedCandidates.has(node.id))
      statusTags.push('MOVED')
    if (statuses.has('conflict'))
      statusTags.push('CONFLICT')
    if (node.packageName && duplicatePackages.has(node.packageName))
      statusTags.push('DUPLICATE')
    if (statuses.has('retained'))
      statusTags.push('RETAINED')
    if (statuses.has('skipped'))
      statusTags.push('SKIPPED')
    return {
      id: node.id,
      path: node.id,
      label: node.label || node.id,
      source,
      fileType: classifyFileType(node),
      subpackage: node.subpackage,
      chunk: node.chunk,
      packageName: node.packageName,
      isEntry: Boolean(node.isEntry),
      sourceTags: [SOURCE_TAG_BY_SOURCE[source]],
      statusTags,
      inDegree,
      outDegree,
      radius: nodeRadius(inDegree, outDegree),
    }
  })
  return { stage: report.stage, nodes, edges, nodeIndex: new Map(nodes.map(node => [node.id, node])) }
}

export async function applyMovedVerification(
  graph: SemanticGraph,
  verify: (nodeId: string) => Promise<boolean> | boolean,
): Promise<SemanticGraph> {
  const movedNodes = graph.nodes.filter(node => node.statusTags.includes('MOVED'))
  if (movedNodes.length === 0)
    return graph
  const results = await Promise.all(movedNodes.map(async node => [node.id, await verify(node.id)] as const))
  const invalid = new Set(results.filter(([, ok]) => !ok).map(([id]) => id))
  if (invalid.size === 0)
    return graph
  const nodes = graph.nodes.map(node =>
    invalid.has(node.id)
      ? { ...node, statusTags: node.statusTags.filter(tag => tag !== 'MOVED') }
      : node,
  )
  return { ...graph, nodes, nodeIndex: new Map(nodes.map(node => [node.id, node])) }
}

function ownershipKey(node: GraphStageNode): string {
  return [node.subpackage ?? '', node.packageName ?? '', node.chunk ?? ''].join('\u0000')
}

function findDuplicatePackages(nodes: readonly GraphStageNode[]): Set<string> {
  const scopes = new Map<string, Set<string>>()
  for (const node of nodes) {
    if (!node.packageName)
      continue
    const scope = node.subpackage ?? '__main__'
    const bucket = scopes.get(node.packageName) ?? new Set<string>()
    bucket.add(scope)
    scopes.set(node.packageName, bucket)
  }
  return new Set([...scopes].filter(([, set]) => set.size > 1).map(([name]) => name))
}

function indexDecisions(decisions: readonly StrategyDecisionInput[]): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>()
  for (const decision of decisions) {
    const status = (decision.status ?? 'applied').toLowerCase()
    const key = normalizeModuleId(decision.id)
    const bucket = index.get(key) ?? new Set<string>()
    bucket.add(status)
    index.set(key, bucket)
  }
  return index
}

function decisionStatuses(index: Map<string, Set<string>>, node: GraphStageNode): Set<string> {
  return index.get(normalizeModuleId(node.id)) ?? new Set()
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/lib/graph-adapter.test.ts`
预期：PASS（全部用例）

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/lib/graph-adapter.ts packages/wechat-optimizer-inspector-web/src/lib/graph-adapter.test.ts
git commit -m "feat(inspector-web): add semantic graph adapter with tags and MOVED detection"
```

---

### 任务 2：完整关系索引

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/lib/graph-index.ts`
- 测试：`packages/wechat-optimizer-inspector-web/src/lib/graph-index.test.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
// src/lib/graph-index.test.ts
import type { SemanticGraphEdge } from './graph-adapter'
import { describe, expect, it } from 'vitest'
import { createRelationIndex } from './graph-index'

function edge(source: string, target: string): SemanticGraphEdge {
  return { id: `${source}->${target}`, source, target }
}

describe('createRelationIndex', () => {
  const edges = [edge('app', 'a'), edge('app', 'b'), edge('a', 'c'), edge('b', 'c')]

  it('indexes inbound and outbound edges per node', () => {
    const index = createRelationIndex(edges)
    expect(index.inboundOf('c').map(item => item.source)).toEqual(['a', 'b'])
    expect(index.outboundOf('app').map(item => item.target)).toEqual(['a', 'b'])
    expect(index.inboundOf('app')).toEqual([])
    expect(index.outboundOf('missing')).toEqual([])
  })

  it('computes undirected one-hop neighbors', () => {
    const index = createRelationIndex(edges)
    expect(index.neighborIdsOf('c')).toEqual(new Set(['a', 'b']))
    expect(index.neighborIdsOf('app')).toEqual(new Set(['a', 'b']))
    expect(index.neighborIdsOf('missing')).toEqual(new Set())
  })

  it('stays complete even when callers only render a visible subset', () => {
    const index = createRelationIndex(edges)
    const visibleSubset = new Set(['app', 'a'])
    // 索引基于完整边集构建：可见集合只影响渲染，不影响索引结果
    expect(index.inboundOf('c')).toHaveLength(2)
    expect(visibleSubset.has('c')).toBe(false)
  })

  it('exposes the immutable edge list', () => {
    const index = createRelationIndex(edges)
    expect(index.edges).toEqual(edges)
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/lib/graph-index.test.ts`
预期：FAIL，报错 `Failed to resolve import "./graph-index"`

- [ ] **步骤 3：编写最少实现代码**

```ts
// src/lib/graph-index.ts
import type { SemanticGraphEdge } from './graph-adapter'

export interface RelationIndex {
  readonly edges: readonly SemanticGraphEdge[]
  inboundOf(nodeId: string): SemanticGraphEdge[]
  outboundOf(nodeId: string): SemanticGraphEdge[]
  neighborIdsOf(nodeId: string): Set<string>
}

/** 基于完整边集构建关系索引；可见节点集合只影响渲染，不影响索引内容。 */
export function createRelationIndex(edges: readonly SemanticGraphEdge[]): RelationIndex {
  const inbound = new Map<string, SemanticGraphEdge[]>()
  const outbound = new Map<string, SemanticGraphEdge[]>()
  const neighbors = new Map<string, Set<string>>()
  for (const edge of edges) {
    pushEdge(outbound, edge.source, edge)
    pushEdge(inbound, edge.target, edge)
    addNeighbor(neighbors, edge.source, edge.target)
    addNeighbor(neighbors, edge.target, edge.source)
  }
  return {
    edges,
    inboundOf: nodeId => inbound.get(nodeId) ?? [],
    outboundOf: nodeId => outbound.get(nodeId) ?? [],
    neighborIdsOf: nodeId => neighbors.get(nodeId) ?? new Set(),
  }
}

function pushEdge(bucket: Map<string, SemanticGraphEdge[]>, key: string, edge: SemanticGraphEdge) {
  const list = bucket.get(key) ?? []
  list.push(edge)
  bucket.set(key, list)
}

function addNeighbor(bucket: Map<string, Set<string>>, source: string, target: string) {
  const set = bucket.get(source) ?? new Set<string>()
  set.add(target)
  bucket.set(source, set)
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/lib/graph-index.test.ts`
预期：PASS

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/lib/graph-index.ts packages/wechat-optimizer-inspector-web/src/lib/graph-index.test.ts
git commit -m "feat(inspector-web): add full relation index independent of visibility"
```

---

### 任务 3：GraphFocusController（固定/定位/聚焦/悬停状态机）

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/lib/graph-focus.ts`
- 测试：`packages/wechat-optimizer-inspector-web/src/lib/graph-focus.test.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
// src/lib/graph-focus.test.ts
import { describe, expect, it } from 'vitest'
import { createGraphFocusController, EMPTY_FOCUS_STATE, graphFocusReducer } from './graph-focus'

describe('graphFocusReducer', () => {
  it('pins a node and clears any stale located target', () => {
    const state = graphFocusReducer({ ...EMPTY_FOCUS_STATE, locatedNodeId: 'old' }, { type: 'pin', nodeId: 'a' })
    expect(state.pinnedNodeId).toBe('a')
    expect(state.locatedNodeId).toBe('')
  })

  it('locates without replacing the pinned node', () => {
    const state = graphFocusReducer({ ...EMPTY_FOCUS_STATE, pinnedNodeId: 'a' }, { type: 'locate', nodeId: 'b' })
    expect(state.pinnedNodeId).toBe('a')
    expect(state.locatedNodeId).toBe('b')
  })

  it('updates focusedNodeId only through explicit focus events and clears located', () => {
    let state = graphFocusReducer({ ...EMPTY_FOCUS_STATE, locatedNodeId: 'b' }, { type: 'focus', nodeId: 'c' })
    expect(state.focusedNodeId).toBe('c')
    expect(state.locatedNodeId).toBe('')
    state = graphFocusReducer(state, { type: 'pin', nodeId: 'd' })
    expect(state.focusedNodeId).toBe('c')
  })

  it('tracks hover without touching pinned, located or focused', () => {
    const initial = { pinnedNodeId: 'a', locatedNodeId: 'b', focusedNodeId: 'c', hoveredNodeId: '' }
    const hovered = graphFocusReducer(initial, { type: 'hover', nodeId: 'x' })
    expect(hovered).toEqual({ pinnedNodeId: 'a', locatedNodeId: 'b', focusedNodeId: 'c', hoveredNodeId: 'x' })
    const cleared = graphFocusReducer(hovered, { type: 'clear-hover' })
    expect(cleared.hoveredNodeId).toBe('')
    expect(cleared.pinnedNodeId).toBe('a')
  })

  it('supports clearing located, focus and resetting everything', () => {
    const full = { pinnedNodeId: 'a', locatedNodeId: 'b', focusedNodeId: 'c', hoveredNodeId: 'd' }
    expect(graphFocusReducer(full, { type: 'clear-located' }).locatedNodeId).toBe('')
    expect(graphFocusReducer(full, { type: 'clear-focus' }).focusedNodeId).toBe('')
    expect(graphFocusReducer(full, { type: 'reset' })).toEqual(EMPTY_FOCUS_STATE)
  })
})

describe('createGraphFocusController', () => {
  it('applies events to reactive state', () => {
    const controller = createGraphFocusController()
    controller.dispatch({ type: 'pin', nodeId: 'a' })
    controller.dispatch({ type: 'locate', nodeId: 'b' })
    expect(controller.state.value.pinnedNodeId).toBe('a')
    expect(controller.state.value.locatedNodeId).toBe('b')
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/lib/graph-focus.test.ts`
预期：FAIL，报错 `Failed to resolve import "./graph-focus"`

- [ ] **步骤 3：编写最少实现代码**

```ts
// src/lib/graph-focus.ts
import { shallowRef } from 'vue'

export interface GraphFocusState {
  pinnedNodeId: string
  locatedNodeId: string
  focusedNodeId: string
  hoveredNodeId: string
}

export type GraphFocusEvent =
  | { type: 'pin', nodeId: string }
  | { type: 'locate', nodeId: string }
  | { type: 'focus', nodeId: string }
  | { type: 'hover', nodeId: string }
  | { type: 'clear-hover' }
  | { type: 'clear-located' }
  | { type: 'clear-focus' }
  | { type: 'reset' }

export const EMPTY_FOCUS_STATE: GraphFocusState = Object.freeze({
  pinnedNodeId: '',
  locatedNodeId: '',
  focusedNodeId: '',
  hoveredNodeId: '',
})

/**
 * 固定选择、关系定位、显式聚焦和悬停是相互独立的状态，
 * 不复用同一个 selectedNodeId，避免定位意外替换右侧上下文。
 */
export function graphFocusReducer(state: GraphFocusState, event: GraphFocusEvent): GraphFocusState {
  switch (event.type) {
    case 'pin':
      return { ...state, pinnedNodeId: event.nodeId, locatedNodeId: '' }
    case 'locate':
      return { ...state, locatedNodeId: event.nodeId }
    case 'focus':
      return { ...state, focusedNodeId: event.nodeId, locatedNodeId: '' }
    case 'hover':
      return { ...state, hoveredNodeId: event.nodeId }
    case 'clear-hover':
      return { ...state, hoveredNodeId: '' }
    case 'clear-located':
      return { ...state, locatedNodeId: '' }
    case 'clear-focus':
      return { ...state, focusedNodeId: '' }
    case 'reset':
      return { ...EMPTY_FOCUS_STATE }
    default:
      return state
  }
}

export function createGraphFocusController(initial: GraphFocusState = { ...EMPTY_FOCUS_STATE }) {
  const state = shallowRef(initial)
  function dispatch(event: GraphFocusEvent): void {
    state.value = graphFocusReducer(state.value, event)
  }
  return { state, dispatch }
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/lib/graph-focus.test.ts`
预期：PASS

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/lib/graph-focus.ts packages/wechat-optimizer-inspector-web/src/lib/graph-focus.test.ts
git commit -m "feat(inspector-web): add graph focus controller with isolated selection states"
```

---

### 任务 4：可见性策略

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/lib/graph-visibility.ts`
- 测试：`packages/wechat-optimizer-inspector-web/src/lib/graph-visibility.test.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
// src/lib/graph-visibility.test.ts
import type { GraphStageReport } from './graph-model'
import type { SemanticGraph } from './graph-adapter'
import { describe, expect, it } from 'vitest'
import { createSemanticGraph } from './graph-adapter'
import { createRelationIndex } from './graph-index'
import { computeVisibleNodeIds, matchesGroup, visibleEdges } from './graph-visibility'

function buildGraph(): SemanticGraph {
  const report: GraphStageReport = {
    stage: 'after',
    nodes: [
      { id: 'app.vue', isEntry: true },
      { id: 'pagesA/a.vue', subpackage: 'pagesA' },
      { id: 'pagesA/b.vue', subpackage: 'pagesA' },
      { id: 'pagesB/c.vue', subpackage: 'pagesB' },
      { id: 'node_modules/vue/index.js', packageName: 'vue' },
    ],
    links: [
      { source: 'app.vue', target: 'pagesA/a.vue' },
      { source: 'pagesA/a.vue', target: 'pagesA/b.vue' },
      { source: 'pagesA/b.vue', target: 'pagesB/c.vue' },
      { source: 'pagesB/c.vue', target: 'node_modules/vue/index.js' },
    ],
    diagnostics: [],
  }
  return createSemanticGraph({ report })
}

describe('matchesGroup', () => {
  it('matches main, subpackage and package scopes', () => {
    expect(matchesGroup({}, '')).toBe(true)
    expect(matchesGroup({}, 'main')).toBe(true)
    expect(matchesGroup({ subpackage: 'pagesA' }, 'main')).toBe(false)
    expect(matchesGroup({ subpackage: 'pagesA' }, 'pagesA')).toBe(true)
    expect(matchesGroup({ packageName: 'vue' }, 'vue')).toBe(true)
  })
})

describe('computeVisibleNodeIds', () => {
  it('filters by selected group', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: 'pagesA',
      query: '',
      focusedNodeId: '',
      pinnedNodeId: '',
      locatedNodeId: '',
      maxVisibleNodes: 160,
    })
    expect(result.visibleNodeIds).toEqual(new Set(['pagesA/a.vue', 'pagesA/b.vue']))
    expect(result.truncated).toBe(false)
  })

  it('filters by query against id and label', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: '',
      query: 'vue/index',
      focusedNodeId: '',
      pinnedNodeId: '',
      locatedNodeId: '',
      maxVisibleNodes: 160,
    })
    expect(result.visibleNodeIds).toEqual(new Set(['node_modules/vue/index.js']))
  })

  it('shrinks to the focus neighborhood while keeping forced nodes', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: '',
      query: '',
      focusedNodeId: 'pagesA/a.vue',
      pinnedNodeId: 'pagesB/c.vue',
      locatedNodeId: '',
      maxVisibleNodes: 160,
    })
    expect(result.visibleNodeIds).toEqual(new Set(['app.vue', 'pagesA/a.vue', 'pagesA/b.vue', 'pagesB/c.vue']))
  })

  it('truncates by degree and always keeps pinned/located nodes', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: '',
      query: '',
      focusedNodeId: '',
      pinnedNodeId: 'node_modules/vue/index.js',
      locatedNodeId: 'pagesA/a.vue',
      maxVisibleNodes: 3,
    })
    expect(result.truncated).toBe(true)
    expect(result.visibleNodeIds.has('node_modules/vue/index.js')).toBe(true)
    expect(result.visibleNodeIds.has('pagesA/a.vue')).toBe(true)
    expect(result.visibleNodeIds.size).toBeLessThanOrEqual(4)
  })

  it('includes extra expansion nodes even outside the group filter', () => {
    const graph = buildGraph()
    const result = computeVisibleNodeIds({
      graph,
      index: createRelationIndex(graph.edges),
      selectedGroup: 'pagesA',
      query: '',
      focusedNodeId: '',
      pinnedNodeId: '',
      locatedNodeId: '',
      extraNodeIds: ['pagesB/c.vue'],
      maxVisibleNodes: 160,
    })
    expect(result.visibleNodeIds.has('pagesB/c.vue')).toBe(true)
  })
})

describe('visibleEdges', () => {
  it('keeps only edges between visible nodes', () => {
    const graph = buildGraph()
    const subset = new Set(['app.vue', 'pagesA/a.vue'])
    expect(visibleEdges(graph.edges, subset)).toHaveLength(1)
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/lib/graph-visibility.test.ts`
预期：FAIL，报错 `Failed to resolve import "./graph-visibility"`

- [ ] **步骤 3：编写最少实现代码**

```ts
// src/lib/graph-visibility.ts
import type { SemanticGraph, SemanticGraphEdge, SemanticGraphNode } from './graph-adapter'
import type { RelationIndex } from './graph-index'

export interface VisibilityInput {
  graph: SemanticGraph
  index: RelationIndex
  selectedGroup: string
  query: string
  focusedNodeId: string
  pinnedNodeId: string
  locatedNodeId: string
  extraNodeIds?: readonly string[]
  maxVisibleNodes: number
}

export interface VisibilityResult {
  visibleNodeIds: Set<string>
  truncated: boolean
}

export function matchesGroup(node: { subpackage?: string, packageName?: string }, key: string): boolean {
  if (key === '')
    return true
  if (key === 'main')
    return !node.subpackage && !node.packageName
  return node.subpackage === key || node.packageName === key
}

/**
 * 按分包/分组、查询、聚焦邻域与节点上限产生当前交给图引擎的节点集合。
 * 固定节点、定位节点、聚焦中心与临时展开节点强制保留，不受截断影响。
 */
export function computeVisibleNodeIds(input: VisibilityInput): VisibilityResult {
  const { graph, index } = input
  let candidates = graph.nodes.filter(node => matchesGroup(node, input.selectedGroup))
  const query = input.query.trim().toLowerCase()
  if (query)
    candidates = candidates.filter(node => node.id.toLowerCase().includes(query) || node.label.toLowerCase().includes(query))
  if (input.focusedNodeId && graph.nodeIndex.has(input.focusedNodeId)) {
    const neighborhood = new Set([input.focusedNodeId, ...index.neighborIdsOf(input.focusedNodeId)])
    candidates = candidates.filter(node => neighborhood.has(node.id))
  }
  const forced = [input.pinnedNodeId, input.focusedNodeId, input.locatedNodeId, ...(input.extraNodeIds ?? [])]
  const present = new Set(candidates.map(node => node.id))
  for (const nodeId of forced) {
    if (nodeId && graph.nodeIndex.has(nodeId) && !present.has(nodeId)) {
      candidates.push(graph.nodeIndex.get(nodeId)!)
      present.add(nodeId)
    }
  }
  const limit = Math.max(1, Math.floor(input.maxVisibleNodes) || 1)
  if (candidates.length <= limit)
    return { visibleNodeIds: new Set(candidates.map(node => node.id)), truncated: false }
  const ranked = [...candidates].sort((left, right) => degree(right) - degree(left) || left.id.localeCompare(right.id))
  const kept = new Set(ranked.slice(0, limit).map(node => node.id))
  for (const nodeId of forced) {
    if (nodeId && graph.nodeIndex.has(nodeId))
      kept.add(nodeId)
  }
  return { visibleNodeIds: kept, truncated: true }
}

export function visibleEdges(edges: readonly SemanticGraphEdge[], visibleNodeIds: Set<string>): SemanticGraphEdge[] {
  return edges.filter(edge => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target))
}

function degree(node: SemanticGraphNode): number {
  return node.inDegree + node.outDegree
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/lib/graph-visibility.test.ts`
预期：PASS

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/lib/graph-visibility.ts packages/wechat-optimizer-inspector-web/src/lib/graph-visibility.test.ts
git commit -m "feat(inspector-web): add graph visibility policy with truncation and forced nodes"
```
---

### 任务 5：Graph 页面配置模型与持久化

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/lib/graph-preferences.ts`
- 测试：`packages/wechat-optimizer-inspector-web/src/lib/graph-preferences.test.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
// src/lib/graph-preferences.test.ts
import { describe, expect, it } from 'vitest'
import {
  clampMaxVisibleNodes,
  defaultGraphPreferences,
  deriveProjectKey,
  loadStoredPreferences,
  parseGraphPreferences,
  preferencesStorageKey,
  saveStoredPreferences,
} from './graph-preferences'

function createMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value) },
    removeItem: (key: string) => { map.delete(key) },
  }
}

describe('defaultGraphPreferences', () => {
  it('matches the spec baseline', () => {
    const prefs = defaultGraphPreferences()
    expect(prefs.version).toBe(1)
    expect(prefs.maxVisibleNodes).toBe(160)
    expect(prefs.labelVisibility).toBe('selected-hover')
    expect(prefs.physicsPreset).toBe('vue-devtools')
    expect(prefs.animation).toEqual({ edgeFlowEnabled: true, edgeFlowMode: 'focus', reduceMotion: false })
    expect(prefs.palette.locatedCore).toBe('#F6C453')
    expect(prefs.palette.locatedGlow).toBe('#D99A2B')
  })
})

describe('clampMaxVisibleNodes', () => {
  it('clamps into 20-500 integers', () => {
    expect(clampMaxVisibleNodes(19)).toBe(20)
    expect(clampMaxVisibleNodes(501)).toBe(500)
    expect(clampMaxVisibleNodes(200.9)).toBe(200)
    expect(clampMaxVisibleNodes('nope')).toBe(160)
    expect(clampMaxVisibleNodes(Number.NaN)).toBe(160)
  })
})

describe('parseGraphPreferences', () => {
  it('merges valid fields over defaults', () => {
    const parsed = parseGraphPreferences({ version: 1, maxVisibleNodes: 300, animation: { edgeFlowMode: 'all' } })
    expect(parsed.maxVisibleNodes).toBe(300)
    expect(parsed.animation.edgeFlowMode).toBe('all')
    expect(parsed.animation.edgeFlowEnabled).toBe(true)
    expect(parsed.labelVisibility).toBe('selected-hover')
  })

  it('falls back per field on invalid values', () => {
    const parsed = parseGraphPreferences({ version: 1, maxVisibleNodes: 99999, labelVisibility: 'bogus', physicsPreset: 'nope' })
    expect(parsed.maxVisibleNodes).toBe(500)
    expect(parsed.labelVisibility).toBe('selected-hover')
    expect(parsed.physicsPreset).toBe('vue-devtools')
  })

  it('falls back entirely on incompatible versions or garbage', () => {
    expect(parseGraphPreferences({ version: 2 })).toEqual(defaultGraphPreferences())
    expect(parseGraphPreferences(null)).toEqual(defaultGraphPreferences())
    expect(parseGraphPreferences('corrupt')).toEqual(defaultGraphPreferences())
  })
})

describe('storage isolation', () => {
  it('stores preferences per project key', () => {
    const storage = createMemoryStorage()
    const prefs = defaultGraphPreferences()
    prefs.maxVisibleNodes = 240
    expect(saveStoredPreferences(storage, 'demo@1.0.0', prefs)).toBe(true)
    expect(loadStoredPreferences(storage, 'demo@1.0.0').maxVisibleNodes).toBe(240)
    expect(loadStoredPreferences(storage, 'other@2.0.0')).toEqual(defaultGraphPreferences())
  })

  it('recovers from corrupted payloads without touching other keys', () => {
    const storage = createMemoryStorage()
    storage.setItem(preferencesStorageKey('demo@1.0.0'), '{oops')
    storage.setItem('unrelated', 'keep')
    expect(loadStoredPreferences(storage, 'demo@1.0.0')).toEqual(defaultGraphPreferences())
    expect(storage.getItem('unrelated')).toBe('keep')
  })
})

describe('deriveProjectKey', () => {
  it('uses manifest project name and version', () => {
    expect(deriveProjectKey({ project: { name: 'psy-sdk', version: '1.2.3' } })).toBe('psy-sdk@1.2.3')
  })

  it('sanitizes unsafe characters', () => {
    expect(deriveProjectKey({ project: { name: 'a/b c', version: '1 0' } })).toBe('a_b_c@1_0')
  })

  it('falls back to default without a usable name', () => {
    expect(deriveProjectKey(undefined)).toBe('default')
    expect(deriveProjectKey({ project: {} })).toBe('default')
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/lib/graph-preferences.test.ts`
预期：FAIL，报错 `Failed to resolve import "./graph-preferences"`

- [ ] **步骤 3：编写最少实现代码**

```ts
// src/lib/graph-preferences.ts
export interface GraphAnimationPreferences {
  edgeFlowEnabled: boolean
  edgeFlowMode: 'focus' | 'all'
  reduceMotion: boolean
}

export interface GraphPalettePreferences {
  source: string
  npm: string
  chunk: string
  virtual: string
  asset: string
  unresolved: string
  pinned: string
  locatedCore: string
  locatedGlow: string
}

export interface GraphPreferences {
  version: 1
  maxVisibleNodes: number
  labelVisibility: 'selected-hover' | 'always' | 'never'
  physicsPreset: 'vue-devtools' | 'soft' | 'compact'
  animation: GraphAnimationPreferences
  palette: GraphPalettePreferences
}

export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export const MAX_VISIBLE_NODES_MIN = 20
export const MAX_VISIBLE_NODES_MAX = 500
export const HIGH_LOAD_NODE_THRESHOLD = 200

const LABEL_VISIBILITIES = ['selected-hover', 'always', 'never'] as const
const PHYSICS_PRESETS = ['vue-devtools', 'soft', 'compact'] as const
const EDGE_FLOW_MODES = ['focus', 'all'] as const
const PALETTE_KEYS = ['source', 'npm', 'chunk', 'virtual', 'asset', 'unresolved', 'pinned', 'locatedCore', 'locatedGlow'] as const

export function defaultGraphPreferences(): GraphPreferences {
  return {
    version: 1,
    maxVisibleNodes: 160,
    labelVisibility: 'selected-hover',
    physicsPreset: 'vue-devtools',
    animation: { edgeFlowEnabled: true, edgeFlowMode: 'focus', reduceMotion: false },
    palette: {
      source: '#5AA7FF',
      npm: '#E57373',
      chunk: '#B48CFF',
      virtual: '#9AA7B4',
      asset: '#F0A05A',
      unresolved: '#8B98A5',
      pinned: '#4BD28A',
      locatedCore: '#F6C453',
      locatedGlow: '#D99A2B',
    },
  }
}

export function clampMaxVisibleNodes(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : Number.NaN
  if (Number.isNaN(numeric))
    return defaultGraphPreferences().maxVisibleNodes
  return Math.min(MAX_VISIBLE_NODES_MAX, Math.max(MAX_VISIBLE_NODES_MIN, numeric))
}

export function parseGraphPreferences(raw: unknown): GraphPreferences {
  const defaults = defaultGraphPreferences()
  if (!raw || typeof raw !== 'object')
    return defaults
  const record = raw as Record<string, unknown>
  if (record.version !== 1)
    return defaults
  const prefs = defaults
  prefs.maxVisibleNodes = clampMaxVisibleNodes(record.maxVisibleNodes)
  if (typeof record.labelVisibility === 'string' && (LABEL_VISIBILITIES as readonly string[]).includes(record.labelVisibility))
    prefs.labelVisibility = record.labelVisibility as GraphPreferences['labelVisibility']
  if (typeof record.physicsPreset === 'string' && (PHYSICS_PRESETS as readonly string[]).includes(record.physicsPreset))
    prefs.physicsPreset = record.physicsPreset as GraphPreferences['physicsPreset']
  prefs.animation = parseAnimation(record.animation, defaults.animation)
  prefs.palette = parsePalette(record.palette, defaults.palette)
  return prefs
}

export function preferencesStorageKey(projectKey: string): string {
  return `zero.inspector.graph-preferences.v1.${projectKey || 'default'}`
}

export function loadStoredPreferences(storage: KeyValueStorage, projectKey: string): GraphPreferences {
  try {
    const raw = storage.getItem(preferencesStorageKey(projectKey))
    if (!raw)
      return defaultGraphPreferences()
    return parseGraphPreferences(JSON.parse(raw))
  }
  catch {
    return defaultGraphPreferences()
  }
}

export function saveStoredPreferences(storage: KeyValueStorage, projectKey: string, prefs: GraphPreferences): boolean {
  try {
    storage.setItem(preferencesStorageKey(projectKey), JSON.stringify(prefs))
    return true
  }
  catch {
    return false
  }
}

/** 从 Bridge manifest 派生不透明项目 Key，用于 localStorage 隔离。 */
export function deriveProjectKey(manifest: unknown): string {
  const project = (manifest as { project?: { name?: unknown, version?: unknown } } | undefined)?.project
  const name = typeof project?.name === 'string' && project.name.trim() !== '' ? project.name.trim() : ''
  if (!name)
    return 'default'
  const version = typeof project?.version === 'string' ? project.version.trim() : ''
  return `${name}@${version}`.replace(/[^\w@.-]/g, '_')
}

function parseAnimation(raw: unknown, defaults: GraphAnimationPreferences): GraphAnimationPreferences {
  const animation = { ...defaults }
  if (!raw || typeof raw !== 'object')
    return animation
  const record = raw as Record<string, unknown>
  if (typeof record.edgeFlowEnabled === 'boolean')
    animation.edgeFlowEnabled = record.edgeFlowEnabled
  if (typeof record.edgeFlowMode === 'string' && (EDGE_FLOW_MODES as readonly string[]).includes(record.edgeFlowMode))
    animation.edgeFlowMode = record.edgeFlowMode as GraphAnimationPreferences['edgeFlowMode']
  if (typeof record.reduceMotion === 'boolean')
    animation.reduceMotion = record.reduceMotion
  return animation
}

function parsePalette(raw: unknown, defaults: GraphPalettePreferences): GraphPalettePreferences {
  const palette = { ...defaults }
  if (!raw || typeof raw !== 'object')
    return palette
  const record = raw as Record<string, unknown>
  for (const key of PALETTE_KEYS) {
    const value = record[key]
    if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value))
      palette[key] = value.toUpperCase()
  }
  return palette
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/lib/graph-preferences.test.ts`
预期：PASS

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/lib/graph-preferences.ts packages/wechat-optimizer-inspector-web/src/lib/graph-preferences.test.ts
git commit -m "feat(inspector-web): add versioned graph page preferences with per-project storage"
```

---

### 任务 6：物理预设与动画降级

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/lib/graph-physics.ts`
- 测试：`packages/wechat-optimizer-inspector-web/src/lib/graph-physics.test.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
// src/lib/graph-physics.test.ts
import { describe, expect, it } from 'vitest'
import { getPhysicsOptions, resolveAnimation, toVisPhysicsOptions } from './graph-physics'
import { defaultGraphPreferences } from './graph-preferences'

describe('getPhysicsOptions', () => {
  it('uses the Vue DevTools baseline for vue-devtools preset', () => {
    const options = getPhysicsOptions('vue-devtools')
    expect(options.solver).toBe('forceAtlas2Based')
    expect(options.maxVelocity).toBe(146)
    expect(options.timestep).toBe(0.35)
    expect(options.stabilization).toEqual({ enabled: true, iterations: 200 })
  })

  it('returns distinct copies so callers cannot mutate presets', () => {
    const first = getPhysicsOptions('soft')
    first.maxVelocity = 1
    expect(getPhysicsOptions('soft').maxVelocity).not.toBe(1)
  })

  it('falls back to the baseline for unknown presets', () => {
    expect(getPhysicsOptions('bogus' as never).solver).toBe('forceAtlas2Based')
  })
})

describe('toVisPhysicsOptions', () => {
  it('maps into the vis-network solver shape', () => {
    const vis = toVisPhysicsOptions(getPhysicsOptions('vue-devtools'))
    expect(vis.solver).toBe('forceAtlas2Based')
    expect(vis.maxVelocity).toBe(146)
    expect(vis.timestep).toBe(0.35)
    expect(vis.stabilization).toEqual({ enabled: true, iterations: 200 })
    expect(vis.forceAtlas2Based).toMatchObject({ gravitationalConstant: -50, springLength: 100 })
  })
})

describe('resolveAnimation', () => {
  it('keeps user preferences intact under normal motion', () => {
    const prefs = defaultGraphPreferences()
    expect(resolveAnimation(prefs, false)).toEqual({ edgeFlowEnabled: true, edgeFlowMode: 'focus', reduceMotion: false })
  })

  it('disables flow at runtime without mutating saved preferences', () => {
    const prefs = defaultGraphPreferences()
    const resolved = resolveAnimation(prefs, true)
    expect(resolved).toEqual({ edgeFlowEnabled: false, edgeFlowMode: 'focus', reduceMotion: true })
    expect(prefs.animation.edgeFlowEnabled).toBe(true)
  })

  it('honors the stored reduceMotion flag as well', () => {
    const prefs = defaultGraphPreferences()
    prefs.animation.reduceMotion = true
    expect(resolveAnimation(prefs, false).reduceMotion).toBe(true)
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/lib/graph-physics.test.ts`
预期：FAIL，报错 `Failed to resolve import "./graph-physics"`

- [ ] **步骤 3：编写最少实现代码**

```ts
// src/lib/graph-physics.ts
import type { GraphPreferences } from './graph-preferences'

export type PhysicsPresetName = GraphPreferences['physicsPreset']

export interface PhysicsOptions {
  solver: 'forceAtlas2Based'
  maxVelocity: number
  timestep: number
  gravitationalConstant: number
  centralGravity: number
  springConstant: number
  springLength: number
  damping: number
  avoidOverlap: number
  stabilization: { enabled: boolean, iterations: number }
}

export interface ResolvedAnimation {
  edgeFlowEnabled: boolean
  edgeFlowMode: 'focus' | 'all'
  reduceMotion: boolean
}

const PRESETS: Record<PhysicsPresetName, PhysicsOptions> = {
  'vue-devtools': {
    solver: 'forceAtlas2Based',
    maxVelocity: 146,
    timestep: 0.35,
    gravitationalConstant: -50,
    centralGravity: 0.01,
    springConstant: 0.08,
    springLength: 100,
    damping: 0.4,
    avoidOverlap: 0.3,
    stabilization: { enabled: true, iterations: 200 },
  },
  'soft': {
    solver: 'forceAtlas2Based',
    maxVelocity: 60,
    timestep: 0.4,
    gravitationalConstant: -30,
    centralGravity: 0.008,
    springConstant: 0.05,
    springLength: 120,
    damping: 0.6,
    avoidOverlap: 0.2,
    stabilization: { enabled: true, iterations: 160 },
  },
  'compact': {
    solver: 'forceAtlas2Based',
    maxVelocity: 100,
    timestep: 0.35,
    gravitationalConstant: -80,
    centralGravity: 0.02,
    springConstant: 0.12,
    springLength: 60,
    damping: 0.5,
    avoidOverlap: 0.5,
    stabilization: { enabled: true, iterations: 200 },
  },
}

export function getPhysicsOptions(preset: PhysicsPresetName): PhysicsOptions {
  const source = PRESETS[preset] ?? PRESETS['vue-devtools']
  return structuredClone(source)
}

export function toVisPhysicsOptions(options: PhysicsOptions): Record<string, unknown> {
  return {
    solver: options.solver,
    maxVelocity: options.maxVelocity,
    timestep: options.timestep,
    stabilization: { ...options.stabilization },
    forceAtlas2Based: {
      gravitationalConstant: options.gravitationalConstant,
      centralGravity: options.centralGravity,
      springConstant: options.springConstant,
      springLength: options.springLength,
      damping: options.damping,
      avoidOverlap: options.avoidOverlap,
    },
  }
}

/** prefers-reduced-motion 是运行时降级：停止物理过渡与流光，但不覆盖用户已保存的配置值。 */
export function resolveAnimation(prefs: GraphPreferences, systemPrefersReducedMotion: boolean): ResolvedAnimation {
  const reduceMotion = prefs.animation.reduceMotion || systemPrefersReducedMotion
  return {
    edgeFlowEnabled: reduceMotion ? false : prefs.animation.edgeFlowEnabled,
    edgeFlowMode: prefs.animation.edgeFlowMode,
    reduceMotion,
  }
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/lib/graph-physics.test.ts`
预期：PASS

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/lib/graph-physics.ts packages/wechat-optimizer-inspector-web/src/lib/graph-physics.test.ts
git commit -m "feat(inspector-web): add physics presets and reduced-motion resolution"
```
---

### 任务 7：导出（PNG / SVG 静态快照）

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/lib/graph-export.ts`
- 测试：`packages/wechat-optimizer-inspector-web/src/lib/graph-export.test.ts`

导出的纯逻辑部分（SVG 快照构建）可单测；`exportCanvasPng`/`downloadBlob` 依赖浏览器 Canvas 与 DOM，仅在任务 13/14 通过构建验证。

- [ ] **步骤 1：编写失败的测试**

```ts
// src/lib/graph-export.test.ts
import type { SemanticGraph } from './graph-adapter'
import { describe, expect, it } from 'vitest'
import { buildSvgSnapshot } from './graph-export'
import { defaultGraphPreferences } from './graph-preferences'

function makeGraph(): SemanticGraph {
  return {
    stage: 'after',
    nodes: [
      {
        id: 'a.vue', path: 'a.vue', label: 'a.vue', source: 'source', fileType: 'vue',
        isEntry: true, sourceTags: ['SOURCE'], statusTags: ['ENTRY'], inDegree: 0, outDegree: 1, radius: 15,
      },
      {
        id: 'b.js', path: 'b.js', label: 'b.js', source: 'npm', fileType: 'js', packageName: 'vue',
        isEntry: false, sourceTags: ['NPM'], statusTags: [], inDegree: 1, outDegree: 0, radius: 15,
      },
    ],
    edges: [{ id: 'a->b', source: 'a.vue', target: 'b.js' }],
    nodeIndex: new Map(),
  }
}

describe('buildSvgSnapshot', () => {
  const positions = { 'a.vue': { x: 0, y: 0 }, 'b.js': { x: 120, y: 80 } }
  const palette = defaultGraphPreferences().palette

  it('renders nodes with source palette strokes and edge arrows', () => {
    const svg = buildSvgSnapshot({ graph: makeGraph(), positions, palette })
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('marker-end')
    expect(svg).toContain(palette.source.toUpperCase())
    expect(svg).toContain(palette.npm.toUpperCase())
    expect(svg.match(/<circle/g)?.length).toBe(2)
  })

  it('skips nodes without positions and edges touching them', () => {
    const svg = buildSvgSnapshot({ graph: makeGraph(), positions: { 'a.vue': { x: 0, y: 0 } }, palette })
    expect(svg.match(/<circle/g)?.length).toBe(1)
    expect(svg).not.toContain('<line')
  })

  it('renders an empty placeholder without positions', () => {
    const svg = buildSvgSnapshot({ graph: makeGraph(), positions: {}, palette })
    expect(svg).toContain('empty graph')
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/lib/graph-export.test.ts`
预期：FAIL，报错 `Failed to resolve import "./graph-export"`

- [ ] **步骤 3：编写最少实现代码**

```ts
// src/lib/graph-export.ts
import type { SemanticGraph, SemanticGraphNode } from './graph-adapter'
import type { GraphPalettePreferences } from './graph-preferences'

const FILE_TYPE_GLYPH: Record<string, string> = {
  vue: 'V', ts: 'TS', js: 'JS', json: '{}', css: '#', wxml: '<>', wxss: '#', image: 'IMG', font: 'F', other: '·',
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function exportCanvasPng(canvas: HTMLCanvasElement, filename: string, background = '#101821'): Promise<boolean> {
  return new Promise((resolve) => {
    const exportCanvas = document.createElement('canvas')
    exportCanvas.width = canvas.width
    exportCanvas.height = canvas.height
    const context = exportCanvas.getContext('2d')
    if (!context) {
      resolve(false)
      return
    }
    context.fillStyle = background
    context.fillRect(0, 0, exportCanvas.width, exportCanvas.height)
    context.drawImage(canvas, 0, 0)
    exportCanvas.toBlob((blob) => {
      if (!blob) {
        resolve(false)
        return
      }
      downloadBlob(blob, filename)
      resolve(true)
    }, 'image/png')
  })
}

export interface SvgSnapshotInput {
  graph: SemanticGraph
  positions: Record<string, { x: number, y: number }>
  palette: GraphPalettePreferences
  padding?: number
}

/** 用语义 Graph 与稳定坐标重建静态 SVG：保留节点编码、边颜色与箭头，不含动画。 */
export function buildSvgSnapshot(input: SvgSnapshotInput): string {
  const padding = input.padding ?? 40
  const positioned = input.graph.nodes.filter(node => input.positions[node.id])
  if (positioned.length === 0) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">'
      + '<text x="16" y="24" fill="#91A2B3" font-size="12">empty graph</text></svg>'
  }
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const node of positioned) {
    const position = input.positions[node.id]
    minX = Math.min(minX, position.x - node.radius)
    minY = Math.min(minY, position.y - node.radius)
    maxX = Math.max(maxX, position.x + node.radius)
    maxY = Math.max(maxY, position.y + node.radius)
  }
  const width = Math.ceil(maxX - minX + padding * 2)
  const height = Math.ceil(maxY - minY + padding * 2)
  const tx = (x: number) => Math.round(x - minX + padding)
  const ty = (y: number) => Math.round(y - minY + padding)
  const positionedIds = new Set(positioned.map(node => node.id))
  const edges = input.graph.edges.filter(edge => positionedIds.has(edge.source) && positionedIds.has(edge.target))
  const lines = edges.map((edge) => {
    const from = input.positions[edge.source]
    const to = input.positions[edge.target]
    return `<line x1="${tx(from.x)}" y1="${ty(from.y)}" x2="${tx(to.x)}" y2="${ty(to.y)}" stroke="#70869B" stroke-width="1.2" opacity="0.7" marker-end="url(#arrow)" />`
  })
  const circles = positioned.map((node) => {
    const position = input.positions[node.id]
    const stroke = paletteColor(node, input.palette)
    const dash = node.source === 'unresolved' ? ' stroke-dasharray="4 4"' : ''
    const glyph = FILE_TYPE_GLYPH[node.fileType] ?? '·'
    return `<circle cx="${tx(position.x)}" cy="${ty(position.y)}" r="${node.radius}" fill="#182431" stroke="${stroke}" stroke-width="2"${dash} />`
      + `<text x="${tx(position.x)}" y="${ty(position.y) + 4}" text-anchor="middle" fill="#E4EDF5" font-size="10" font-family="ui-monospace, Menlo, monospace">${glyph}</text>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">'
    + '<path d="M 0 0 L 10 5 L 0 10 z" fill="#7990A7" /></marker></defs>'
    + `<rect width="${width}" height="${height}" fill="#101821" />`
    + lines.join('')
    + circles.join('')
    + '</svg>'
}

function paletteColor(node: SemanticGraphNode, palette: GraphPalettePreferences): string {
  switch (node.source) {
    case 'npm':
      return palette.npm.toUpperCase()
    case 'chunk':
      return palette.chunk.toUpperCase()
    case 'virtual':
      return palette.virtual.toUpperCase()
    case 'asset':
      return palette.asset.toUpperCase()
    case 'unresolved':
      return palette.unresolved.toUpperCase()
    default:
      return palette.source.toUpperCase()
  }
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/lib/graph-export.test.ts`
预期：PASS

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/lib/graph-export.ts packages/wechat-optimizer-inspector-web/src/lib/graph-export.test.ts
git commit -m "feat(inspector-web): add PNG and SVG graph export helpers"
```

---

### 任务 8：配置弹窗草稿纯逻辑

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/lib/graph-settings-draft.ts`
- 测试：`packages/wechat-optimizer-inspector-web/src/lib/graph-settings-draft.test.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
// src/lib/graph-settings-draft.test.ts
import { describe, expect, it } from 'vitest'
import {
  commitDraft,
  createSettingsDraft,
  isDraftDirty,
  maxNodesWarning,
  restoreAllDefaults,
  restoreTabDefaults,
} from './graph-settings-draft'
import { defaultGraphPreferences } from './graph-preferences'

function modifiedPrefs() {
  const prefs = defaultGraphPreferences()
  prefs.maxVisibleNodes = 300
  prefs.animation.edgeFlowMode = 'all'
  prefs.palette.npm = '#123456'
  return prefs
}

describe('createSettingsDraft / isDraftDirty', () => {
  it('starts clean from saved preferences', () => {
    const settings = createSettingsDraft(modifiedPrefs())
    expect(isDraftDirty(settings)).toBe(false)
    expect(settings.draft.maxVisibleNodes).toBe(300)
  })

  it('detects edits against the saved base', () => {
    const settings = createSettingsDraft(modifiedPrefs())
    const edited = { ...settings, draft: { ...settings.draft, maxVisibleNodes: 200 } }
    expect(isDraftDirty(edited)).toBe(true)
  })
})

describe('restoreTabDefaults', () => {
  it('restores only the fields of the current tab', () => {
    let settings = createSettingsDraft(modifiedPrefs())
    settings = restoreTabDefaults(settings, 'graph')
    expect(settings.draft.maxVisibleNodes).toBe(160)
    expect(settings.draft.animation.edgeFlowMode).toBe('all')
    expect(settings.draft.palette.npm).toBe('#123456')
    settings = restoreTabDefaults(settings, 'animation')
    expect(settings.draft.animation.edgeFlowMode).toBe('focus')
    expect(settings.draft.palette.npm).toBe('#123456')
    settings = restoreTabDefaults(settings, 'appearance')
    expect(settings.draft.palette.npm).toBe(defaultGraphPreferences().palette.npm)
  })
})

describe('restoreAllDefaults', () => {
  it('replaces the entire draft with defaults but keeps the saved base', () => {
    let settings = createSettingsDraft(modifiedPrefs())
    settings = restoreAllDefaults(settings)
    expect(settings.draft).toEqual(defaultGraphPreferences())
    expect(settings.base.maxVisibleNodes).toBe(300)
    expect(isDraftDirty(settings)).toBe(true)
  })
})

describe('commitDraft', () => {
  it('clamps maxVisibleNodes before saving', () => {
    let settings = createSettingsDraft(defaultGraphPreferences())
    settings = { ...settings, draft: { ...settings.draft, maxVisibleNodes: 5 } }
    expect(commitDraft(settings).maxVisibleNodes).toBe(20)
  })
})

describe('maxNodesWarning', () => {
  it('warns above the high-load threshold only', () => {
    const prefs = defaultGraphPreferences()
    prefs.maxVisibleNodes = 200
    expect(maxNodesWarning(prefs)).toBeUndefined()
    prefs.maxVisibleNodes = 201
    expect(maxNodesWarning(prefs)).toBe('high-load')
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/lib/graph-settings-draft.test.ts`
预期：FAIL，报错 `Failed to resolve import "./graph-settings-draft"`

- [ ] **步骤 3：编写最少实现代码**

```ts
// src/lib/graph-settings-draft.ts
import type { GraphPreferences } from './graph-preferences'
import { clampMaxVisibleNodes, defaultGraphPreferences, HIGH_LOAD_NODE_THRESHOLD } from './graph-preferences'

export type SettingsTab = 'graph' | 'animation' | 'appearance'

export interface SettingsDraft {
  base: GraphPreferences
  draft: GraphPreferences
}

export function createSettingsDraft(prefs: GraphPreferences): SettingsDraft {
  return { base: structuredClone(prefs), draft: structuredClone(prefs) }
}

export function isDraftDirty(settings: SettingsDraft): boolean {
  return JSON.stringify(settings.base) !== JSON.stringify(settings.draft)
}

export function restoreTabDefaults(settings: SettingsDraft, tab: SettingsTab): SettingsDraft {
  const defaults = defaultGraphPreferences()
  const draft = structuredClone(settings.draft)
  if (tab === 'graph') {
    draft.maxVisibleNodes = defaults.maxVisibleNodes
    draft.labelVisibility = defaults.labelVisibility
    draft.physicsPreset = defaults.physicsPreset
  }
  if (tab === 'animation')
    draft.animation = { ...defaults.animation }
  if (tab === 'appearance')
    draft.palette = { ...defaults.palette }
  return { base: settings.base, draft }
}

export function restoreAllDefaults(settings: SettingsDraft): SettingsDraft {
  return { base: settings.base, draft: defaultGraphPreferences() }
}

export function commitDraft(settings: SettingsDraft): GraphPreferences {
  const draft = structuredClone(settings.draft)
  draft.maxVisibleNodes = clampMaxVisibleNodes(draft.maxVisibleNodes)
  return draft
}

export function maxNodesWarning(prefs: GraphPreferences): string | undefined {
  return prefs.maxVisibleNodes > HIGH_LOAD_NODE_THRESHOLD ? 'high-load' : undefined
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/lib/graph-settings-draft.test.ts`
预期：PASS

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/lib/graph-settings-draft.ts packages/wechat-optimizer-inspector-web/src/lib/graph-settings-draft.test.ts
git commit -m "feat(inspector-web): add settings draft logic for graph page configuration"
```
---

### 任务 9：PhysicsGraph 组件与 vis-network 工厂

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/components/PhysicsGraph.tsx`
- 创建：`packages/wechat-optimizer-inspector-web/src/lib/vis-network-factory.ts`
- 测试：`packages/wechat-optimizer-inspector-web/src/components/PhysicsGraph.test.tsx`

`PhysicsGraph` 通过 `factory` prop 注入 `NetworkFactory`；`vis-network-factory.ts` 是仅浏览器使用的真实实现（DataSet 增量同步），不参与单元测试。组件自身用 fake factory 测试：事件接线、数据同步、销毁清理、流光循环启停。

- [ ] **步骤 1：编写失败的测试**

```tsx
// src/components/PhysicsGraph.test.tsx
// @vitest-environment happy-dom
import type { PropType } from 'vue'
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import type { NetworkFactory, NetworkLike, NetworkPosition } from './PhysicsGraph'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import PhysicsGraph from './PhysicsGraph'
import { defaultGraphPreferences } from '../lib/graph-preferences'

interface FakeNetwork extends NetworkLike {
  destroyed: boolean
  lastData: { nodes: unknown[], edges: unknown[] }
  focused: string[]
  stabilizedCalls: number
  trigger(event: string, params?: { nodes?: string[], node?: string }): void
}

function createFakeFactory() {
  const created: FakeNetwork[] = []
  const factory: NetworkFactory = {
    create() {
      const handlers = new Map<string, (params?: { nodes?: string[], node?: string }) => void>()
      const network: FakeNetwork = {
        destroyed: false,
        lastData: { nodes: [], edges: [] },
        focused: [],
        stabilizedCalls: 0,
        on: vi.fn((event, handler) => { handlers.set(event, handler) }),
        off: vi.fn((event) => { handlers.delete(event) }),
        destroy: vi.fn(() => { network.destroyed = true }),
        setData: vi.fn((data) => { network.lastData = data as { nodes: unknown[], edges: unknown[] } }),
        getPositions: vi.fn(() => ({ a: { x: 0, y: 0 }, b: { x: 10, y: 10 } } as Record<string, NetworkPosition>)),
        canvasToDOM: vi.fn(position => ({ x: position.x + 1, y: position.y + 1 })),
        focus: vi.fn(nodeId => network.focused.push(nodeId)),
        stabilize: vi.fn(() => { network.stabilizedCalls += 1 }),
        getCanvas: vi.fn(() => undefined),
        trigger: (event, params) => handlers.get(event)?.(params),
      }
      created.push(network)
      return network
    },
  }
  return { factory, created }
}

function makeNode(id: string): SemanticGraphNode {
  return {
    id, path: id, label: id, source: 'source', fileType: 'vue', isEntry: id === 'a',
    sourceTags: ['SOURCE'], statusTags: [], inDegree: 1, outDegree: 1, radius: 15,
  }
}

function makeEdge(source: string, target: string): SemanticGraphEdge {
  return { id: `${source}->${target}`, source, target }
}

const baseProps = () => ({
  nodes: [makeNode('a'), makeNode('b')],
  edges: [makeEdge('a', 'b')],
  pinnedNodeId: '',
  locatedNodeId: '',
  physicsOptions: {},
  palette: defaultGraphPreferences().palette,
  labelVisibility: 'selected-hover' as const,
  edgeFlowEnabled: false,
  edgeFlowMode: 'focus' as const,
  reduceMotion: false,
})

describe('PhysicsGraph', () => {
  it('creates the network and syncs mapped data', () => {
    const { factory, created } = createFakeFactory()
    mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    expect(created).toHaveLength(1)
    const data = created[0].lastData
    expect(data.nodes).toHaveLength(2)
    expect(data.edges).toHaveLength(1)
    expect((data.edges[0] as { from: string, to: string }).from).toBe('a')
  })

  it('emits pin when a node is clicked', async () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    created[0].trigger('click', { nodes: ['b'] })
    expect(wrapper.emitted('pin')?.[0]).toEqual(['b'])
  })

  it('emits hover with DOM coordinates and clears on blur', async () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    created[0].trigger('hoverNode', { node: 'a' })
    expect(wrapper.emitted('hover')?.[0]).toEqual([{ nodeId: 'a', x: 1, y: 1 }])
    created[0].trigger('blurNode')
    expect(wrapper.emitted('hover')?.[1]).toEqual([undefined])
  })

  it('re-syncs and re-stabilizes when visible nodes change', async () => {
    const { factory, created } = createFakeFactory()
    const props = baseProps()
    const wrapper = mount(PhysicsGraph, { props: { ...props, factory } })
    created[0].stabilizedCalls = 0
    await wrapper.setProps({ nodes: [makeNode('a')] })
    expect(created[0].lastData.nodes).toHaveLength(1)
    expect(created[0].stabilizedCalls).toBe(1)
  })

  it('destroys the network and unbinds events on unmount', () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    wrapper.unmount()
    expect(created[0].destroyed).toBe(true)
    expect(created[0].off).toHaveBeenCalled()
  })

  it('exposes focusNode, getPositions and getCanvas', () => {
    const { factory, created } = createFakeFactory()
    const wrapper = mount(PhysicsGraph, { props: { ...baseProps(), factory } })
    const api = wrapper.vm as unknown as { focusNode(id: string): void, getPositions(): Record<string, NetworkPosition> }
    api.focusNode('b')
    expect(created[0].focused).toEqual(['b'])
    expect(api.getPositions().a).toEqual({ x: 0, y: 0 })
  })

  it('does not start the flow loop when flow is disabled or motion is reduced', () => {
    const raf = vi.fn(() => 1)
    vi.stubGlobal('requestAnimationFrame', raf)
    try {
      const { factory } = createFakeFactory()
      mount(PhysicsGraph, { props: { ...baseProps(), factory } })
      expect(raf).not.toHaveBeenCalled()
    }
    finally {
      vi.unstubAllGlobals()
    }
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/components/PhysicsGraph.test.tsx`
预期：FAIL，报错 `Failed to resolve import "./PhysicsGraph"`

- [ ] **步骤 3：编写 PhysicsGraph 组件**

```tsx
// src/components/PhysicsGraph.tsx
import type { PropType } from 'vue'
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import type { GraphPalettePreferences } from '../lib/graph-preferences'
import { defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { shortPath } from '../lib/format'

export interface NetworkPosition {
  x: number
  y: number
}

export interface NetworkLike {
  on(event: string, handler: (params?: { nodes?: string[], node?: string }) => void): void
  off(event: string, handler: (params?: { nodes?: string[], node?: string }) => void): void
  destroy(): void
  setData(data: { nodes: unknown[], edges: unknown[] }): void
  getPositions(): Record<string, NetworkPosition>
  canvasToDOM(position: NetworkPosition): NetworkPosition
  focus(nodeId: string, options?: Record<string, unknown>): void
  stabilize(iterations?: number): void
  getCanvas(): HTMLCanvasElement | undefined
}

export interface NetworkFactory {
  create(container: HTMLElement, options: Record<string, unknown>): NetworkLike
}

export interface HoverPayload {
  nodeId: string
  x: number
  y: number
}

const FILE_TYPE_GLYPH: Record<string, string> = {
  vue: 'V', ts: 'TS', js: 'JS', json: '{}', css: '#', wxml: '<>', wxss: '#', image: 'IMG', font: 'F', other: '·',
}

export default defineComponent({
  name: 'PhysicsGraph',
  props: {
    nodes: { type: Array as PropType<SemanticGraphNode[]>, required: true },
    edges: { type: Array as PropType<SemanticGraphEdge[]>, required: true },
    pinnedNodeId: { type: String, default: '' },
    locatedNodeId: { type: String, default: '' },
    physicsOptions: { type: Object as PropType<Record<string, unknown>>, required: true },
    palette: { type: Object as PropType<GraphPalettePreferences>, required: true },
    labelVisibility: { type: String as PropType<'selected-hover' | 'always' | 'never'>, default: 'selected-hover' },
    edgeFlowEnabled: { type: Boolean, default: true },
    edgeFlowMode: { type: String as PropType<'focus' | 'all'>, default: 'focus' },
    reduceMotion: { type: Boolean, default: false },
    factory: { type: Object as PropType<NetworkFactory>, required: true },
  },
  emits: {
    pin: (nodeId: string) => typeof nodeId === 'string',
    hover: (payload: HoverPayload | undefined) => true,
    stabilized: () => true,
  },
  setup(props, { emit, expose }) {
    const rootRef = ref<HTMLElement>()
    const containerRef = ref<HTMLElement>()
    const overlayRef = ref<HTMLCanvasElement>()

    let network: NetworkLike | undefined
    let frame = 0
    let running = false

    const clickHandler = (params?: { nodes?: string[] }) => {
      const nodeId = params?.nodes?.[0]
      if (nodeId)
        emit('pin', nodeId)
    }
    const hoverHandler = (params?: { node?: string }) => {
      if (!params?.node || !network)
        return
      const position = network.getPositions()[params.node]
      if (!position)
        return
      const dom = network.canvasToDOM(position)
      emit('hover', { nodeId: params.node, x: dom.x, y: dom.y })
    }
    const blurHandler = () => emit('hover', undefined)
    const stabilizedHandler = () => emit('stabilized')

    const toVisNode = (node: SemanticGraphNode) => ({
      id: node.id,
      label: props.labelVisibility === 'always' ? shortPath(node.label, 28) : '',
      radius: node.radius,
      glyph: FILE_TYPE_GLYPH[node.fileType] ?? '·',
      color: sourceColor(node.source, props.palette),
      dashed: node.source === 'unresolved',
      pinned: node.id === props.pinnedNodeId,
      located: node.id === props.locatedNodeId,
      pinnedColor: props.palette.pinned,
      locatedCore: props.palette.locatedCore,
      locatedGlow: props.palette.locatedGlow,
    })
    const toVisEdge = (edge: SemanticGraphEdge) => ({ id: edge.id, from: edge.source, to: edge.target, arrows: 'to' })
    const syncData = () => {
      network?.setData({ nodes: props.nodes.map(toVisNode), edges: props.edges.map(toVisEdge) })
    }

    const ensureOverlaySize = () => {
      const overlay = overlayRef.value
      const root = rootRef.value
      if (!overlay || !root)
        return
      if (overlay.width !== root.clientWidth || overlay.height !== root.clientHeight) {
        overlay.width = root.clientWidth
        overlay.height = root.clientHeight
      }
    }
    const clearOverlay = () => {
      const overlay = overlayRef.value
      const context = overlay?.getContext('2d')
      if (!overlay || !context)
        return
      context.clearRect(0, 0, overlay.width, overlay.height)
    }

    const touches = (edge: SemanticGraphEdge, nodeId: string) => edge.source === nodeId || edge.target === nodeId
    const isLocatedEdge = (edge: SemanticGraphEdge) =>
      Boolean(props.locatedNodeId && props.pinnedNodeId && touches(edge, props.locatedNodeId) && touches(edge, props.pinnedNodeId))
    const isAnimatedEdge = (edge: SemanticGraphEdge): boolean => {
      if (isLocatedEdge(edge))
        return true
      if (!props.edgeFlowEnabled || props.reduceMotion)
        return false
      if (props.edgeFlowMode === 'all')
        return true
      return Boolean(props.pinnedNodeId) && touches(edge, props.pinnedNodeId)
    }
    const flowColor = (edge: SemanticGraphEdge): string => {
      if (isLocatedEdge(edge))
        return props.palette.locatedCore
      if (edge.target === props.pinnedNodeId)
        return '#5AA7FF'
      return props.palette.pinned
    }
    const hash01 = (value: string): number => {
      let hash = 0
      for (let index = 0; index < value.length; index++)
        hash = (hash * 31 + value.charCodeAt(index)) % 997
      return hash / 997
    }

    const drawFlow = (now: number) => {
      const overlay = overlayRef.value
      const context = overlay?.getContext('2d')
      if (!overlay || !context || !network)
        return
      ensureOverlaySize()
      context.clearRect(0, 0, overlay.width, overlay.height)
      const positions = network.getPositions()
      for (const edge of props.edges) {
        if (!isAnimatedEdge(edge))
          continue
        const from = positions[edge.source]
        const to = positions[edge.target]
        if (!from || !to)
          continue
        const start = network.canvasToDOM(from)
        const end = network.canvasToDOM(to)
        const progress = ((now / 1400) + hash01(edge.id)) % 1
        context.beginPath()
        context.arc(start.x + (end.x - start.x) * progress, start.y + (end.y - start.y) * progress, 2.4, 0, Math.PI * 2)
        context.fillStyle = flowColor(edge)
        context.fill()
      }
      drawLocatedPulse(context, positions, now)
    }
    const drawLocatedPulse = (context: CanvasRenderingContext2D, positions: Record<string, NetworkPosition>, now: number) => {
      if (!props.locatedNodeId || !network)
        return
      const position = positions[props.locatedNodeId]
      if (!position)
        return
      const center = network.canvasToDOM(position)
      const phase = (now % 1600) / 1600
      context.beginPath()
      context.arc(center.x, center.y, 14 + phase * 12, 0, Math.PI * 2)
      context.strokeStyle = props.palette.locatedGlow
      context.globalAlpha = Math.max(0.15, 0.9 - phase * 0.7)
      context.lineWidth = 2
      context.stroke()
      context.globalAlpha = 1
    }

    const tick = () => {
      if (!running)
        return
      drawFlow(Date.now())
      frame = requestAnimationFrame(tick)
    }
    const startLoop = () => {
      if (running || !props.edgeFlowEnabled || props.reduceMotion)
        return
      running = true
      frame = requestAnimationFrame(tick)
    }
    const stopLoop = () => {
      running = false
      if (frame)
        cancelAnimationFrame(frame)
      frame = 0
      clearOverlay()
    }
    const onVisibilityChange = () => {
      if (document.hidden)
        stopLoop()
      else
        startLoop()
    }

    onMounted(() => {
      if (!containerRef.value)
        return
      network = props.factory.create(containerRef.value, props.physicsOptions)
      network.on('click', clickHandler)
      network.on('hoverNode', hoverHandler)
      network.on('blurNode', blurHandler)
      network.on('stabilized', stabilizedHandler)
      syncData()
      document.addEventListener('visibilitychange', onVisibilityChange)
      startLoop()
    })

    watch(() => [props.nodes, props.edges] as const, () => {
      syncData()
      network?.stabilize()
    })
    watch(() => [props.pinnedNodeId, props.locatedNodeId, props.labelVisibility, props.palette] as const, () => {
      syncData()
      if (!props.edgeFlowEnabled || props.reduceMotion)
        drawFlow(Date.now())
    })
    watch(() => [props.edgeFlowEnabled, props.edgeFlowMode, props.reduceMotion] as const, () => {
      stopLoop()
      startLoop()
    })

    onBeforeUnmount(() => {
      stopLoop()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (network) {
        network.off('click', clickHandler)
        network.off('hoverNode', hoverHandler)
        network.off('blurNode', blurHandler)
        network.off('stabilized', stabilizedHandler)
        network.destroy()
        network = undefined
      }
    })

    expose({
      focusNode(nodeId: string) {
        network?.focus(nodeId)
      },
      getPositions(): Record<string, NetworkPosition> {
        return network?.getPositions() ?? {}
      },
      getCanvas(): HTMLCanvasElement | undefined {
        return network?.getCanvas()
      },
    })

    return () => (
      <div class="physics-graph" ref={rootRef}>
        <div class="physics-graph-canvas" ref={containerRef} />
        <canvas class="physics-graph-overlay" ref={overlayRef} />
      </div>
    )
  },
})

function sourceColor(source: SemanticGraphNode['source'], palette: GraphPalettePreferences): string {
  switch (source) {
    case 'npm':
      return palette.npm
    case 'chunk':
      return palette.chunk
    case 'virtual':
      return palette.virtual
    case 'asset':
      return palette.asset
    case 'unresolved':
      return palette.unresolved
    default:
      return palette.source
  }
}
```

- [ ] **步骤 4：编写真实 vis-network 工厂**

```ts
// src/lib/vis-network-factory.ts
import type { NetworkFactory, NetworkLike, NetworkPosition } from '../components/PhysicsGraph'
import { DataSet } from 'vis-data'
import { Network } from 'vis-network'

interface VisItem {
  id: string
  [key: string]: unknown
}

/** 真实 vis-network 工厂：使用 DataSet 增量同步可见子集。仅浏览器环境使用。 */
export function createVisNetworkFactory(): NetworkFactory {
  return {
    create(container, options) {
      const nodes = new DataSet<VisItem>([])
      const edges = new DataSet<VisItem>([])
      const network = new Network(container, { nodes, edges } as never, options as never)
      const api: NetworkLike = {
        on: (event, handler) => network.on(event, handler as never),
        off: (event, handler) => network.off(event, handler as never),
        destroy: () => network.destroy(),
        setData: (data) => {
          syncDataSet(nodes, data.nodes as VisItem[])
          syncDataSet(edges, data.edges as VisItem[])
        },
        getPositions: () => network.getPositions() as Record<string, NetworkPosition>,
        canvasToDOM: position => network.canvasToDOM(position),
        focus: (nodeId, focusOptions) => network.focus(nodeId, {
          scale: 0.85,
          animation: { duration: 400, easingFunction: 'easeInOutQuad' },
          ...focusOptions,
        } as never),
        stabilize: iterations => network.stabilize(iterations),
        getCanvas: () => container.querySelector('canvas') ?? undefined,
      }
      return api
    },
  }
}

function syncDataSet(dataSet: DataSet<VisItem>, items: VisItem[]) {
  const incoming = new Map(items.map(item => [item.id, item]))
  const removals = dataSet.getIds().filter(id => !incoming.has(String(id)))
  if (removals.length > 0)
    dataSet.remove(removals)
  dataSet.update([...incoming.values()])
}
```

- [ ] **步骤 5：运行测试验证通过**

运行：`pnpm vitest run src/components/PhysicsGraph.test.tsx`
预期：PASS（7 个用例）

- [ ] **步骤 6：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/components/PhysicsGraph.tsx packages/wechat-optimizer-inspector-web/src/components/PhysicsGraph.test.tsx packages/wechat-optimizer-inspector-web/src/lib/vis-network-factory.ts
git commit -m "feat(inspector-web): add physics graph component with injectable vis-network factory"
```
---

### 任务 10：GraphTooltip 组件

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/components/GraphTooltip.tsx`
- 测试：`packages/wechat-optimizer-inspector-web/src/components/GraphTooltip.test.tsx`

- [ ] **步骤 1：编写失败的测试**

```tsx
// src/components/GraphTooltip.test.tsx
// @vitest-environment happy-dom
import type { SemanticGraphNode } from '../lib/graph-adapter'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import GraphTooltip from './GraphTooltip'

function makeNode(overrides: Partial<SemanticGraphNode> = {}): SemanticGraphNode {
  return {
    id: 'pages/a.vue', path: 'pages/a.vue', label: 'pages/a.vue', source: 'source', fileType: 'vue',
    subpackage: 'pagesA', isEntry: false, sourceTags: ['SOURCE'], statusTags: ['CONFLICT', 'ENTRY'],
    inDegree: 3, outDegree: 2, radius: 15, ...overrides,
  }
}

describe('GraphTooltip', () => {
  it('renders nothing without a node', () => {
    const wrapper = mount(GraphTooltip, { props: { node: undefined, x: 0, y: 0 } })
    expect(wrapper.html()).toBe('<!--v-if-->')
  })

  it('shows summary, ownership, degrees and primary tag', () => {
    const wrapper = mount(GraphTooltip, { props: { node: makeNode(), x: 20, y: 30 } })
    const text = wrapper.text()
    expect(text).toContain('pages/a.vue')
    expect(text).toContain('Vue')
    expect(text).toContain('pagesA')
    expect(text).toContain('3 入 / 2 出')
    expect(text).toContain('CONFLICT')
    expect(text).toContain('SOURCE')
    expect(wrapper.find('.graph-tooltip').attributes('style')).toContain('left: 34px')
  })

  it('falls back to main package label', () => {
    const wrapper = mount(GraphTooltip, { props: { node: makeNode({ subpackage: undefined, chunk: undefined }), x: 0, y: 0 } })
    expect(wrapper.text()).toContain('主包')
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/components/GraphTooltip.test.tsx`
预期：FAIL，报错 `Failed to resolve import "./GraphTooltip"`

- [ ] **步骤 3：编写最少实现代码**

```tsx
// src/components/GraphTooltip.tsx
import type { PropType } from 'vue'
import type { SemanticGraphNode } from '../lib/graph-adapter'
import { defineComponent } from 'vue'
import { primaryStatusTag } from '../lib/graph-adapter'
import { shortPath } from '../lib/format'

const SOURCE_LABELS: Record<string, string> = {
  source: 'Source', npm: 'NPM', chunk: 'Chunk', virtual: 'Virtual', asset: 'Asset', unresolved: 'Unresolved',
}
const FILE_TYPE_LABELS: Record<string, string> = {
  vue: 'Vue', ts: 'TypeScript', js: 'JavaScript', json: 'JSON', css: 'CSS', wxml: 'WXML',
  wxss: 'WXSS', image: '图片', font: '字体', other: 'Other',
}

export default defineComponent({
  name: 'GraphTooltip',
  props: {
    node: { type: Object as PropType<SemanticGraphNode | undefined>, default: undefined },
    x: { type: Number, default: 0 },
    y: { type: Number, default: 0 },
  },
  setup(props) {
    return () => {
      const node = props.node
      if (!node)
        return null
      const statusTag = primaryStatusTag(node.statusTags)
      return (
        <div class="graph-tooltip" role="tooltip" style={{ left: `${props.x + 14}px`, top: `${props.y + 14}px` }}>
          <strong>{shortPath(node.label, 40)}</strong>
          <dl>
            <dt>类型</dt>
            <dd>
              {FILE_TYPE_LABELS[node.fileType] ?? node.fileType}
              {' · '}
              {SOURCE_LABELS[node.source] ?? node.source}
            </dd>
            <dt>归属</dt>
            <dd>{node.subpackage ?? node.chunk ?? '主包'}</dd>
            <dt>关系</dt>
            <dd>
              {node.inDegree}
              {' 入 / '}
              {node.outDegree}
              {' 出'}
            </dd>
          </dl>
          <div class="graph-tooltip-tags">
            <span class={`tag source ${node.source}`}>{node.sourceTags[0]}</span>
            {statusTag && <span class={`tag status ${statusTag.toLowerCase()}`}>{statusTag}</span>}
          </div>
        </div>
      )
    }
  },
})
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/components/GraphTooltip.test.tsx`
预期：PASS

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/components/GraphTooltip.tsx packages/wechat-optimizer-inspector-web/src/components/GraphTooltip.test.tsx
git commit -m "feat(inspector-web): add graph hover tooltip with summary and tags"
```

---

### 任务 11：GraphSettingsModal 组件

**文件：**
- 创建：`packages/wechat-optimizer-inspector-web/src/components/GraphSettingsModal.tsx`
- 测试：`packages/wechat-optimizer-inspector-web/src/components/GraphSettingsModal.test.tsx`

弹窗使用任务 8 的草稿纯逻辑；最大宽度 640px 由样式保证（任务 13）。草稿与已保存配置分离；恢复全部配置必须二次确认；Esc 关闭。

- [ ] **步骤 1：编写失败的测试**

```tsx
// src/components/GraphSettingsModal.test.tsx
// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import GraphSettingsModal from './GraphSettingsModal'
import { defaultGraphPreferences } from '../lib/graph-preferences'

function mountModal(prefs = defaultGraphPreferences()) {
  return mount(GraphSettingsModal, { props: { open: true, prefs } })
}

describe('GraphSettingsModal', () => {
  it('renders nothing while closed', () => {
    const wrapper = mount(GraphSettingsModal, { props: { open: false, prefs: defaultGraphPreferences() } })
    expect(wrapper.html()).toBe('<!--v-if-->')
  })

  it('renders three tabs and switches panes', async () => {
    const wrapper = mountModal()
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map(tab => tab.text())).toEqual(['图谱', '动画', '外观'])
    await tabs[1].trigger('click')
    expect(wrapper.find('.settings-pane').text()).toContain('依赖连线流光')
    await tabs[2].trigger('click')
    expect(wrapper.findAll('.palette-grid input[type="color"]').length).toBe(9)
  })

  it('disables save until the draft is dirty', async () => {
    const wrapper = mountModal()
    const save = wrapper.findAll('button').find(button => button.text() === '保存配置')!
    expect(save.attributes('disabled')).toBeDefined()
    const input = wrapper.find('input[type="number"]')
    await input.setValue(240)
    expect(save.attributes('disabled')).toBeUndefined()
  })

  it('emits save with clamped preferences', async () => {
    const wrapper = mountModal()
    await wrapper.find('input[type="number"]').setValue(5)
    await wrapper.findAll('button').find(button => button.text() === '保存配置')!.trigger('click')
    const saved = wrapper.emitted('save')![0][0] as { maxVisibleNodes: number }
    expect(saved.maxVisibleNodes).toBe(20)
  })

  it('emits close on cancel and escape', async () => {
    const wrapper = mountModal()
    await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    await wrapper.find('.settings-modal').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('close')).toHaveLength(2)
  })

  it('shows the performance warning above 200 nodes', async () => {
    const wrapper = mountModal()
    await wrapper.find('input[type="number"]').setValue(300)
    expect(wrapper.find('.settings-warning').exists()).toBe(true)
  })

  it('restores current tab defaults only', async () => {
    const prefs = defaultGraphPreferences()
    prefs.maxVisibleNodes = 300
    prefs.palette.npm = '#123456'
    const wrapper = mountModal(prefs)
    await wrapper.findAll('button').find(button => button.text() === '恢复默认')!.trigger('click')
    const input = wrapper.find('input[type="number"]').element as HTMLInputElement
    expect(input.value).toBe('160')
    await wrapper.findAll('[role="tab"]')[2].trigger('click')
    const npmColor = wrapper.findAll('.palette-grid input[type="color"]').find(item => (item.element as HTMLInputElement).value === '#123456')
    expect(npmColor).toBeDefined()
  })

  it('requires confirmation before restoring all preferences', async () => {
    const wrapper = mountModal()
    await wrapper.find('button[aria-label="恢复默认选项菜单"]').trigger('click')
    await wrapper.findAll('.split-menu button').find(button => button.text() === '恢复全部配置')!.trigger('click')
    expect(wrapper.find('.confirm-strip').exists()).toBe(true)
    await wrapper.findAll('.confirm-strip button').find(button => button.text() === '确认恢复')!.trigger('click')
    expect(wrapper.find('.confirm-strip').exists()).toBe(false)
    const save = wrapper.findAll('button').find(button => button.text() === '保存配置')!
    expect(save.attributes('disabled')).toBeUndefined()
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/components/GraphSettingsModal.test.tsx`
预期：FAIL，报错 `Failed to resolve import "./GraphSettingsModal"`

- [ ] **步骤 3：编写最少实现代码**

```tsx
// src/components/GraphSettingsModal.tsx
import type { PropType } from 'vue'
import type { GraphPreferences } from '../lib/graph-preferences'
import type { SettingsDraft, SettingsTab } from '../lib/graph-settings-draft'
import { computed, defineComponent, nextTick, ref, watch } from 'vue'
import { MAX_VISIBLE_NODES_MAX, MAX_VISIBLE_NODES_MIN } from '../lib/graph-preferences'
import {
  commitDraft,
  createSettingsDraft,
  isDraftDirty,
  maxNodesWarning,
  restoreAllDefaults,
  restoreTabDefaults,
} from '../lib/graph-settings-draft'

const TABS: Array<{ key: SettingsTab, label: string }> = [
  { key: 'graph', label: '图谱' },
  { key: 'animation', label: '动画' },
  { key: 'appearance', label: '外观' },
]

const PALETTE_FIELDS: Array<{ key: keyof GraphPreferences['palette'], label: string }> = [
  { key: 'source', label: 'Source 来源' },
  { key: 'npm', label: 'NPM 依赖' },
  { key: 'chunk', label: 'Chunk 分片' },
  { key: 'virtual', label: 'Virtual 虚拟' },
  { key: 'asset', label: 'Asset 资源' },
  { key: 'unresolved', label: 'Unresolved 未解析' },
  { key: 'pinned', label: '固定节点' },
  { key: 'locatedCore', label: '定位核心' },
  { key: 'locatedGlow', label: '定位辉光' },
]

export default defineComponent({
  name: 'GraphSettingsModal',
  props: {
    open: { type: Boolean, default: false },
    prefs: { type: Object as PropType<GraphPreferences>, required: true },
  },
  emits: {
    save: (prefs: GraphPreferences) => Boolean(prefs),
    close: () => true,
  },
  setup(props, { emit }) {
    const activeTab = ref<SettingsTab>('graph')
    const settings = ref<SettingsDraft>(createSettingsDraft(props.prefs))
    const restoreMenuOpen = ref(false)
    const confirmRestoreAll = ref(false)
    let restoreFocusTarget: HTMLElement | undefined

    watch(() => props.open, (open) => {
      if (open) {
        settings.value = createSettingsDraft(props.prefs)
        activeTab.value = 'graph'
        restoreMenuOpen.value = false
        confirmRestoreAll.value = false
        restoreFocusTarget = (document.activeElement as HTMLElement | undefined) ?? undefined
        void nextTick(() => {
          (document.querySelector('.settings-modal [data-autofocus]') as HTMLElement | null)?.focus()
        })
      }
      else if (restoreFocusTarget) {
        restoreFocusTarget.focus?.()
        restoreFocusTarget = undefined
      }
    })

    const dirty = computed(() => isDraftDirty(settings.value))
    const warning = computed(() => maxNodesWarning(settings.value.draft))

    const updateDraft = (mutate: (draft: GraphPreferences) => void) => {
      const next = structuredClone(settings.value)
      mutate(next.draft)
      settings.value = next
      restoreMenuOpen.value = false
    }
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        emit('close')
      }
    }
    const restoreCurrentTab = () => {
      settings.value = restoreTabDefaults(settings.value, activeTab.value)
      restoreMenuOpen.value = false
      confirmRestoreAll.value = false
    }
    const requestRestoreAll = () => {
      restoreMenuOpen.value = false
      confirmRestoreAll.value = true
    }
    const applyRestoreAll = () => {
      settings.value = restoreAllDefaults(settings.value)
      confirmRestoreAll.value = false
    }

    return () => {
      if (!props.open)
        return null
      const draft = settings.value.draft
      return (
        <div class="settings-modal-backdrop" onClick={() => emit('close')}>
          <div
            class="settings-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Graph 页面配置"
            onClick={(event: MouseEvent) => event.stopPropagation()}
            onKeydown={onKeydown}
          >
            <header>
              <h2>Graph 页面配置</h2>
              <button class="btn secondary" data-autofocus aria-label="关闭配置弹窗" onClick={() => emit('close')}>×</button>
            </header>
            <nav class="settings-tabs" role="tablist">
              {TABS.map(tab => (
                <button
                  key={tab.key}
                  role="tab"
                  aria-selected={activeTab.value === tab.key}
                  class={activeTab.value === tab.key ? 'active' : ''}
                  onClick={() => { activeTab.value = tab.key }}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
            {activeTab.value === 'graph' && (
              <section class="settings-pane">
                <label>
                  <span>
                    最大可见节点（
                    {MAX_VISIBLE_NODES_MIN}
                    –
                    {MAX_VISIBLE_NODES_MAX}
                    ）
                  </span>
                  <input
                    type="number"
                    min={MAX_VISIBLE_NODES_MIN}
                    max={MAX_VISIBLE_NODES_MAX}
                    value={draft.maxVisibleNodes}
                    onInput={(event: Event) => {
                      const value = Number((event.target as HTMLInputElement).value)
                      updateDraft(next => { next.maxVisibleNodes = Number.isFinite(value) ? Math.floor(value) : 0 })
                    }}
                  />
                </label>
                {warning.value && <p class="settings-warning">超过 200 个节点属于高负载模式，物理计算与动画帧率可能下降。</p>}
                <label>
                  <span>节点文字标签</span>
                  <select
                    value={draft.labelVisibility}
                    onChange={(event: Event) => {
                      const value = (event.target as HTMLSelectElement).value as GraphPreferences['labelVisibility']
                      updateDraft(next => { next.labelVisibility = value })
                    }}
                  >
                    <option value="selected-hover">选中或悬停时显示</option>
                    <option value="always">始终显示</option>
                    <option value="never">从不显示</option>
                  </select>
                </label>
                <label>
                  <span>物理强度</span>
                  <select
                    value={draft.physicsPreset}
                    onChange={(event: Event) => {
                      const value = (event.target as HTMLSelectElement).value as GraphPreferences['physicsPreset']
                      updateDraft(next => { next.physicsPreset = value })
                    }}
                  >
                    <option value="vue-devtools">vue-devtools 基线</option>
                    <option value="soft">柔和</option>
                    <option value="compact">紧凑</option>
                  </select>
                </label>
              </section>
            )}
            {activeTab.value === 'animation' && (
              <section class="settings-pane">
                <label class="check-row">
                  <input
                    type="checkbox"
                    checked={draft.animation.edgeFlowEnabled}
                    onChange={(event: Event) => {
                      const checked = (event.target as HTMLInputElement).checked
                      updateDraft(next => { next.animation.edgeFlowEnabled = checked })
                    }}
                  />
                  <span>依赖连线流光</span>
                </label>
                <label>
                  <span>流光范围</span>
                  <select
                    value={draft.animation.edgeFlowMode}
                    onChange={(event: Event) => {
                      const value = (event.target as HTMLSelectElement).value as GraphPreferences['animation']['edgeFlowMode']
                      updateDraft(next => { next.animation.edgeFlowMode = value })
                    }}
                  >
                    <option value="focus">仅固定节点一跳关系</option>
                    <option value="all">全部可见连线</option>
                  </select>
                </label>
                <label class="check-row">
                  <input
                    type="checkbox"
                    checked={draft.animation.reduceMotion}
                    onChange={(event: Event) => {
                      const checked = (event.target as HTMLInputElement).checked
                      updateDraft(next => { next.animation.reduceMotion = checked })
                    }}
                  />
                  <span>减少动画（停止物理过渡与流光）</span>
                </label>
              </section>
            )}
            {activeTab.value === 'appearance' && (
              <section class="settings-pane palette-grid">
                {PALETTE_FIELDS.map(field => (
                  <label key={field.key}>
                    <span>{field.label}</span>
                    <input
                      type="color"
                      value={draft.palette[field.key]}
                      onInput={(event: Event) => {
                        const value = (event.target as HTMLInputElement).value
                        updateDraft(next => { next.palette[field.key] = value.toUpperCase() })
                      }}
                    />
                  </label>
                ))}
              </section>
            )}
            <footer>
              <div class="split-button">
                <button onClick={restoreCurrentTab}>恢复默认</button>
                <button
                  aria-label="恢复默认选项菜单"
                  aria-expanded={restoreMenuOpen.value}
                  onClick={() => { restoreMenuOpen.value = !restoreMenuOpen.value }}
                >
                  ▾
                </button>
                {restoreMenuOpen.value && (
                  <menu class="split-menu">
                    <li><button onClick={restoreCurrentTab}>恢复当前 Tab</button></li>
                    <li><button onClick={requestRestoreAll}>恢复全部配置</button></li>
                  </menu>
                )}
              </div>
              {confirmRestoreAll.value && (
                <div class="confirm-strip" role="alertdialog" aria-label="确认恢复全部配置">
                  <span>确认恢复全部页面配置？草稿将整体替换为默认值。</span>
                  <button onClick={applyRestoreAll}>确认恢复</button>
                  <button class="secondary" onClick={() => { confirmRestoreAll.value = false }}>取消</button>
                </div>
              )}
              <span class="flex-gap" />
              <button class="btn secondary" onClick={() => emit('close')}>取消</button>
              <button class="btn" disabled={!dirty.value} onClick={() => emit('save', commitDraft(settings.value))}>保存配置</button>
            </footer>
          </div>
        </div>
      )
    }
  },
})
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/components/GraphSettingsModal.test.tsx`
预期：PASS（8 个用例）

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/components/GraphSettingsModal.tsx packages/wechat-optimizer-inspector-web/src/components/GraphSettingsModal.test.tsx
git commit -m "feat(inspector-web): add graph page settings modal with draft and split restore"
```
---

### 任务 12：GraphSelectionPanel 扩展（Tag / 定位 / 聚焦）

**文件：**
- 修改：`packages/wechat-optimizer-inspector-web/src/components/GraphSelectionPanel.tsx`
- 测试：`packages/wechat-optimizer-inspector-web/src/components/GraphSelectionPanel.test.tsx`

右侧面板改为读取语义节点与完整关系索引（由父组件传入），不再依赖 Graph 当前可见子集；每条关系行提供“定位”，“查看源码”与“聚焦此节点”为独立操作。

- [ ] **步骤 1：编写失败的测试**

```tsx
// src/components/GraphSelectionPanel.test.tsx
// @vitest-environment happy-dom
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import GraphSelectionPanel from './GraphSelectionPanel'

function makeNode(id: string, overrides: Partial<SemanticGraphNode> = {}): SemanticGraphNode {
  return {
    id, path: id, label: id, source: 'source', fileType: 'vue', isEntry: false,
    sourceTags: ['SOURCE'], statusTags: ['ENTRY'], inDegree: 1, outDegree: 1, radius: 15, ...overrides,
  }
}

function makeEdge(source: string, target: string): SemanticGraphEdge {
  return { id: `${source}->${target}`, source, target }
}

const nodeIndex = new Map([
  ['app.vue', makeNode('app.vue', { isEntry: true })],
  ['child.vue', makeNode('child.vue', { subpackage: 'pagesA' })],
  ['lib.js', makeNode('lib.js', { packageName: 'lib' })],
])

const defaultProps = () => ({
  node: nodeIndex.get('app.vue'),
  relations: {
    inbound: [makeEdge('child.vue', 'app.vue')],
    outbound: [makeEdge('app.vue', 'lib.js')],
  },
  nodeIndex,
  stage: 'after',
  decisions: [],
  locatedNodeId: '',
  focusedNodeId: '',
})

describe('GraphSelectionPanel', () => {
  it('shows the empty hint without a pinned node', () => {
    const wrapper = mount(GraphSelectionPanel, { props: { ...defaultProps(), node: undefined } })
    expect(wrapper.text()).toContain('选择图中节点查看详情')
  })

  it('renders tags, degrees and relation rows with locate buttons', () => {
    const wrapper = mount(GraphSelectionPanel, { props: defaultProps() })
    const text = wrapper.text()
    expect(text).toContain('SOURCE')
    expect(text).toContain('ENTRY')
    expect(text).toContain('1 入 / 1 出')
    expect(wrapper.findAll('.locate-btn')).toHaveLength(2)
  })

  it('emits locate for the opposite node and keeps the pinned node untouched', async () => {
    const wrapper = mount(GraphSelectionPanel, { props: defaultProps() })
    const locateButtons = wrapper.findAll('.locate-btn')
    await locateButtons[0].trigger('click')
    expect(wrapper.emitted('locate')?.[0]).toEqual(['child.vue'])
    expect(wrapper.props('node')).toBe(nodeIndex.get('app.vue'))
    await locateButtons[1].trigger('click')
    expect(wrapper.emitted('locate')?.[1]).toEqual(['lib.js'])
  })

  it('disables locate for the already located target', () => {
    const wrapper = mount(GraphSelectionPanel, { props: { ...defaultProps(), locatedNodeId: 'child.vue' } })
    const disabled = wrapper.findAll('.locate-btn').find(button => button.attributes('disabled') !== undefined)
    expect(disabled).toBeDefined()
  })

  it('emits source and focus as independent actions', async () => {
    const wrapper = mount(GraphSelectionPanel, { props: defaultProps() })
    await wrapper.find('.source-action').trigger('click')
    expect(wrapper.emitted('source')?.[0]).toEqual(['app.vue'])
    await wrapper.findAll('button').find(button => button.text() === '聚焦此节点')!.trigger('click')
    expect(wrapper.emitted('focus')?.[0]).toEqual(['app.vue'])
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`pnpm vitest run src/components/GraphSelectionPanel.test.tsx`
预期：FAIL（props/emits 形状与旧组件不匹配）

- [ ] **步骤 3：重写组件**

```tsx
// src/components/GraphSelectionPanel.tsx
import type { PropType } from 'vue'
import type { SemanticGraphEdge, SemanticGraphNode } from '../lib/graph-adapter'
import type { NodeDecisionSummary } from '../lib/node-decisions'
import { defineComponent } from 'vue'
import { shortPath } from '../lib/format'

export interface PanelRelations {
  inbound: SemanticGraphEdge[]
  outbound: SemanticGraphEdge[]
}

export default defineComponent({
  name: 'GraphSelectionPanel',
  props: {
    node: { type: Object as PropType<SemanticGraphNode | undefined>, default: undefined },
    relations: { type: Object as PropType<PanelRelations>, required: true },
    nodeIndex: { type: Object as PropType<Map<string, SemanticGraphNode>>, required: true },
    stage: { type: String, required: true },
    decisions: { type: Array as PropType<NodeDecisionSummary[]>, required: true },
    locatedNodeId: { type: String, default: '' },
    focusedNodeId: { type: String, default: '' },
  },
  emits: {
    source: (nodeId: string) => typeof nodeId === 'string',
    locate: (nodeId: string) => typeof nodeId === 'string',
    focus: (nodeId: string) => typeof nodeId === 'string',
  },
  setup(props, { emit }) {
    const labelOf = (nodeId: string) => props.nodeIndex.get(nodeId)?.label ?? nodeId
    return () => {
      const node = props.node
      if (!node)
        return <aside class="selection-panel"><div class="selection-empty">选择图中节点查看详情</div></aside>
      const inbound = props.relations.inbound
      const outbound = props.relations.outbound
      const groups = [
        { kind: 'inbound', label: '被引用关系', emptyLabel: '当前节点没有被其他模块引用', links: inbound },
        { kind: 'outbound', label: '引用关系', emptyLabel: '当前节点没有引用其他模块', links: outbound },
      ]
      return (
        <aside class="selection-panel">
          <div class="panel-heading">
            <strong>固定选择</strong>
            <small>{node.subpackage ?? node.chunk ?? '主包'}</small>
          </div>
          <h2 title={node.path}>{shortPath(node.label, 48)}</h2>
          <div class="tag-row">
            {node.sourceTags.map(tag => <span key={tag} class={`tag source ${node.source}`}>{tag}</span>)}
            {node.statusTags.map(tag => <span key={tag} class={`tag status ${tag.toLowerCase()}`}>{tag}</span>)}
          </div>
          <dl class="selection-kv">
            <dt>阶段</dt>
            <dd>{props.stage}</dd>
            <dt>归属</dt>
            <dd>{node.subpackage ?? node.chunk ?? '主包'}</dd>
            <dt>npm 包</dt>
            <dd>{node.packageName ?? '-'}</dd>
            <dt>关系</dt>
            <dd>
              {inbound.length}
              {' '}
              入 /
              {' '}
              {outbound.length}
              {' '}
              出
            </dd>
          </dl>
          <section class="strategy-summary">
            <h3>策略决策</h3>
            {props.decisions.map(decision => (
              <article key={decision.key}>
                <div>
                  <b>{decision.strategyName}</b>
                  <span class={`badge ${decision.status}`}>{decision.status}</span>
                </div>
                <dl class="selection-kv">
                  <dt>目标</dt>
                  <dd>{decision.target}</dd>
                  <dt>原因</dt>
                  <dd>{decision.reason}</dd>
                </dl>
                <small>{decision.match === 'module' ? '当前模块' : `包级汇总 · ${decision.count} 个模块`}</small>
              </article>
            ))}
            {props.decisions.length === 0 && <span>当前节点没有策略决策</span>}
          </section>
          <div class="panel-actions">
            <button class="btn source-action" onClick={() => emit('source', node.id)}>查看源码</button>
            <button class="btn secondary" onClick={() => emit('focus', node.id)}>聚焦此节点</button>
          </div>
          {props.focusedNodeId !== '' && (
            <p class="focus-hint">
              已聚焦
              {shortPath(labelOf(props.focusedNodeId), 32)}
              的邻域
            </p>
          )}
          <section class="placement-timeline">
            <h3>Placement timeline</h3>
            <div>
              <i class="before" />
              <b>before</b>
              <p>记录构建前的原始依赖归属。</p>
            </div>
            <div>
              <i class="plan" />
              <b>plan</b>
              <p>按策略计算目标包和冲突结果。</p>
            </div>
            <div>
              <i class="after" />
              <b>after</b>
              <p>使用最终产物验证依赖位置。</p>
            </div>
          </section>
          <section class="relation-summary">
            {groups.map(group => (
              <div class={['relation-group', group.kind]} key={group.kind}>
                <h3>
                  <span>{group.label}</span>
                  <small>{group.links.length}</small>
                </h3>
                {group.links.map((edge) => {
                  const otherId = group.kind === 'inbound' ? edge.source : edge.target
                  return (
                    <div class="relation-row" key={edge.id}>
                      <code title={`${edge.source} → ${edge.target}`}>
                        {group.kind === 'inbound' ? '← ' : '→ '}
                        {shortPath(labelOf(otherId), 32)}
                      </code>
                      <button
                        class="locate-btn"
                        disabled={otherId === props.locatedNodeId}
                        onClick={() => emit('locate', otherId)}
                      >
                        定位
                      </button>
                    </div>
                  )
                })}
                {group.links.length === 0 && <span>{group.emptyLabel}</span>}
              </div>
            ))}
          </section>
        </aside>
      )
    }
  },
})
```

- [ ] **步骤 4：运行测试验证通过**

运行：`pnpm vitest run src/components/GraphSelectionPanel.test.tsx`
预期：PASS（5 个用例）

- [ ] **步骤 5：Commit（编排者统一执行）**

```bash
git add packages/wechat-optimizer-inspector-web/src/components/GraphSelectionPanel.tsx packages/wechat-optimizer-inspector-web/src/components/GraphSelectionPanel.test.tsx
git commit -m "feat(inspector-web): extend selection panel with tags, locate and focus actions"
```

---

### 任务 13：AnalysisView 接线、样式与旧组件下线

**文件：**
- 修改：`packages/wechat-optimizer-inspector-web/src/lib/graph-model.ts`（仅导出 `createExplorerGroups`）
- 修改：`packages/wechat-optimizer-inspector-web/src/pages/AnalysisView.tsx`（重写 Graph 数据流）
- 修改：`packages/wechat-optimizer-inspector-web/src/styles.css`（追加样式）
- 删除：`packages/wechat-optimizer-inspector-web/src/components/DependencyGraph.tsx`

**依赖：** 任务 1–12 全部完成。

- [ ] **步骤 1：导出 createExplorerGroups**

在 `src/lib/graph-model.ts` 中将 `function createExplorerGroups(` 改为 `export function createExplorerGroups(`。运行 `pnpm vitest run src/lib/graph-model.test.ts` 确认既有测试仍 PASS。

- [ ] **步骤 2：重写 AnalysisView.tsx**

```tsx
// src/pages/AnalysisView.tsx
import type { AnalysisStage, AnalysisStageBundle } from '@zero/wechat-optimizer-inspector/client'
import type { HoverPayload, PhysicsGraphExposed } from '../components/PhysicsGraph'
import type { DiagnosticRow } from '../components/DiagnosticsList'
import type { SemanticGraph } from '../lib/graph-adapter'
import type { GraphStageReport } from '../lib/graph-model'
import type { GraphPreferences } from '../lib/graph-preferences'
import type { StrategyDecisionInput } from '../lib/node-decisions'
import { loadAnalysisBundle } from '@zero/wechat-optimizer-inspector/client'
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import DiagnosticsList from '../components/DiagnosticsList'
import GraphSelectionPanel from '../components/GraphSelectionPanel'
import GraphSettingsModal from '../components/GraphSettingsModal'
import GraphTooltip from '../components/GraphTooltip'
import PackageExplorer from '../components/PackageExplorer'
import PhysicsGraph from '../components/PhysicsGraph'
import { applyMovedVerification, createSemanticGraph } from '../lib/graph-adapter'
import { buildSvgSnapshot, downloadBlob, exportCanvasPng } from '../lib/graph-export'
import { createGraphFocusController } from '../lib/graph-focus'
import { createRelationIndex } from '../lib/graph-index'
import { createExplorerGroups } from '../lib/graph-model'
import { getPhysicsOptions, resolveAnimation, toVisPhysicsOptions } from '../lib/graph-physics'
import {
  defaultGraphPreferences,
  deriveProjectKey,
  loadStoredPreferences,
  saveStoredPreferences,
} from '../lib/graph-preferences'
import { computeVisibleNodeIds, visibleEdges } from '../lib/graph-visibility'
import { createVisNetworkFactory } from '../lib/vis-network-factory'
import { selectNodeDecisions } from '../lib/node-decisions'
import { useBridge } from '../state/bridge'
import { useSourceModal } from '../state/source-modal'

const STAGE_LABELS: Record<string, string> = {
  before: '优化前',
  plan: '规划',
  after: '优化后',
}

export default defineComponent({
  name: 'AnalysisView',
  setup() {
    const bridge = useBridge()
    const modal = useSourceModal()
    const focus = createGraphFocusController()
    const networkFactory = createVisNetworkFactory()

    const stage = ref<AnalysisStage>('after')
    const bundle = ref<AnalysisStageBundle>()
    const semanticGraph = ref<SemanticGraph>()
    const loading = ref(false)
    const error = ref<string>()

    const explorerQuery = ref('')
    const selectedGroup = ref('')
    const prefs = ref<GraphPreferences>(defaultGraphPreferences())
    const projectKey = ref('default')
    const settingsOpen = ref(false)
    const hover = ref<HoverPayload>()
    const notice = ref<string>()
    const systemReducedMotion = ref(false)
    const physicsGraphRef = ref<InstanceType<typeof PhysicsGraph>>()
    const graphCardRef = ref<HTMLElement>()
    let refreshSequence = 0
    let noticeTimer: ReturnType<typeof setTimeout> | undefined

    const refresh = async () => {
      if (bridge.state.phase !== 'ready')
        return
      const sequence = ++refreshSequence
      const requestedStage = stage.value
      loading.value = true
      error.value = undefined
      try {
        const client = bridge.ensureApp().client
        const nextBundle = await loadAnalysisBundle(client, requestedStage)
        if (sequence !== refreshSequence || requestedStage !== stage.value)
          return
        let resolvedBundle = nextBundle
        if (!nextBundle.availableStages.includes(requestedStage) && nextBundle.availableStages.length > 0) {
          const fallbackStage = nextBundle.availableStages[nextBundle.availableStages.length - 1]
          const fallbackBundle = await loadAnalysisBundle(client, fallbackStage)
          if (sequence !== refreshSequence || stage.value !== requestedStage)
            return
          stage.value = fallbackStage
          resolvedBundle = fallbackBundle
        }
        bundle.value = resolvedBundle
        const report = resolvedBundle.report as unknown as GraphStageReport | undefined
        let before: GraphStageReport | undefined
        if (resolvedBundle.stage !== 'before') {
          const beforeBundle = await loadAnalysisBundle(client, 'before').catch(() => undefined)
          before = beforeBundle?.report as unknown as GraphStageReport | undefined
        }
        if (sequence !== refreshSequence)
          return
        if (!report || !Array.isArray(report.nodes) || !Array.isArray(report.links)) {
          semanticGraph.value = undefined
          return
        }
        const decisions = (resolvedBundle.decisions ?? []) as unknown as StrategyDecisionInput[]
        const graph = createSemanticGraph({ report, beforeReport: before, decisions })
        semanticGraph.value = graph
        void applyMovedVerification(graph, async (nodeId) => {
          try {
            const resolved = await client.resolveSource(nodeId) as { resolved: boolean }
            return resolved.resolved
          }
          catch {
            return false
          }
        }).then((verified) => {
          if (sequence === refreshSequence && semanticGraph.value === graph)
            semanticGraph.value = verified
        })
      }
      catch (refreshError) {
        if (sequence !== refreshSequence)
          return
        error.value = refreshError instanceof Error ? refreshError.message : '加载分析数据失败。'
      }
      finally {
        if (sequence === refreshSequence)
          loading.value = false
      }
    }

    const relationIndex = computed(() => createRelationIndex(semanticGraph.value?.edges ?? []))
    const animation = computed(() => resolveAnimation(prefs.value, systemReducedMotion.value))
    const physicsOptions = computed(() => toVisPhysicsOptions(getPhysicsOptions(prefs.value.physicsPreset)))
    const visibility = computed(() => {
      const graph = semanticGraph.value
      if (!graph)
        return { visibleNodeIds: new Set<string>(), truncated: false }
      return computeVisibleNodeIds({
        graph,
        index: relationIndex.value,
        selectedGroup: selectedGroup.value,
        query: explorerQuery.value,
        focusedNodeId: focus.state.value.focusedNodeId,
        pinnedNodeId: focus.state.value.pinnedNodeId,
        locatedNodeId: focus.state.value.locatedNodeId,
        maxVisibleNodes: prefs.value.maxVisibleNodes,
      })
    })
    const visibleNodes = computed(() =>
      (semanticGraph.value?.nodes ?? []).filter(node => visibility.value.visibleNodeIds.has(node.id)))
    const visibleEdgeList = computed(() => visibleEdges(semanticGraph.value?.edges ?? [], visibility.value.visibleNodeIds))
    const pinnedNode = computed(() => semanticGraph.value?.nodeIndex.get(focus.state.value.pinnedNodeId))
    const hoveredNode = computed(() => semanticGraph.value?.nodeIndex.get(hover.value?.nodeId ?? ''))
    const pinnedDecisions = computed(() => selectNodeDecisions(
      pinnedNode.value,
      (bundle.value?.decisions ?? []) as unknown as StrategyDecisionInput[],
    ))
    const explorerGroups = computed(() => {
      const report = bundle.value?.report as unknown as GraphStageReport | undefined
      return report && Array.isArray(report.nodes) ? createExplorerGroups(report.nodes) : []
    })
    const relations = computed(() => ({
      inbound: relationIndex.value.inboundOf(focus.state.value.pinnedNodeId),
      outbound: relationIndex.value.outboundOf(focus.state.value.pinnedNodeId),
    }))

    const showNotice = (message: string) => {
      notice.value = message
      if (noticeTimer)
        clearTimeout(noticeTimer)
      noticeTimer = setTimeout(() => { notice.value = undefined }, 4000)
    }
    const graphApi = () => physicsGraphRef.value as unknown as PhysicsGraphExposed | undefined

    const onPin = (nodeId: string) => {
      focus.dispatch({ type: 'pin', nodeId })
    }
    const onHover = (payload: HoverPayload | undefined) => {
      hover.value = payload
      if (payload)
        focus.dispatch({ type: 'hover', nodeId: payload.nodeId })
      else
        focus.dispatch({ type: 'clear-hover' })
    }
    const onLocate = (nodeId: string) => {
      const graph = semanticGraph.value
      if (!graph || !graph.nodeIndex.has(nodeId)) {
        showNotice('定位目标在当前阶段不存在。')
        return
      }
      focus.dispatch({ type: 'locate', nodeId })
      graphApi()?.focusNode(nodeId)
    }
    const onFocusNode = (nodeId: string) => {
      focus.dispatch({ type: 'focus', nodeId })
    }
    const onSaveSettings = (next: GraphPreferences) => {
      prefs.value = next
      saveStoredPreferences(window.localStorage, projectKey.value, next)
      settingsOpen.value = false
    }
    const onExportPng = async () => {
      const canvas = graphApi()?.getCanvas()
      if (!canvas) {
        showNotice('当前无法导出 Canvas 截图。')
        return
      }
      const exported = await exportCanvasPng(canvas, `dependency-graph-${stage.value}.png`)
      if (!exported)
        showNotice('PNG 导出失败。')
    }
    const onExportSvg = () => {
      const graph = semanticGraph.value
      if (!graph) {
        showNotice('当前阶段没有可导出的 Graph 数据。')
        return
      }
      const svg = buildSvgSnapshot({ graph, positions: graphApi()?.getPositions() ?? {}, palette: prefs.value.palette })
      downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `dependency-graph-${stage.value}.svg`)
    }
    const toggleFullscreen = async () => {
      if (document.fullscreenElement)
        await document.exitFullscreen()
      else
        await graphCardRef.value?.requestFullscreen?.()
    }

    const loadProjectKey = async () => {
      try {
        const manifest = await bridge.ensureApp().client.manifest() as unknown
        projectKey.value = deriveProjectKey(manifest)
      }
      catch {
        projectKey.value = 'default'
      }
      prefs.value = loadStoredPreferences(window.localStorage, projectKey.value)
    }

    let motionQuery: MediaQueryList | undefined
    const onMotionChange = (event: MediaQueryListEvent) => {
      systemReducedMotion.value = event.matches
    }

    onMounted(() => {
      void refresh()
      void loadProjectKey()
      if (typeof window.matchMedia === 'function') {
        motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
        systemReducedMotion.value = motionQuery.matches
        motionQuery.addEventListener('change', onMotionChange)
      }
    })
    onBeforeUnmount(() => {
      motionQuery?.removeEventListener('change', onMotionChange)
      if (noticeTimer)
        clearTimeout(noticeTimer)
    })
    watch(() => bridge.state.lastLiveAt, () => {
      void refresh()
    })
    watch(() => bridge.state.phase, (phase) => {
      if (phase === 'ready')
        void refresh()
    })

    return () => {
      if (bridge.state.phase !== 'ready') {
        return (
          <div class="analysis-view">
            <div class="placeholder graph-placeholder">
              {error.value ?? '正在连接 Bridge…'}
            </div>
          </div>
        )
      }
      const graphReady = Boolean(semanticGraph.value)
      return (
        <div class="analysis-view">
          <div class="analysis-toolbar" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <div class="stage-tabs">
              {(['before', 'plan', 'after'] as AnalysisStage[]).map(item => (
                <button
                  key={item}
                  class={stage.value === item ? 'active' : ''}
                  disabled={loading.value}
                  onClick={() => {
                    stage.value = item
                    void refresh()
                  }}
                >
                  {STAGE_LABELS[item] ?? item}
                </button>
              ))}
            </div>
            <span class="analysis-title">
              依赖 Graph ·
              {visibleNodes.value.length}
              {' '}
              可见节点
            </span>
            <span style="flex:1" />
            <button class="btn secondary" style="margin:4px 0" onClick={() => { settingsOpen.value = true }}>页面配置</button>
            <button class="btn secondary" style="margin:4px 0" disabled={!graphReady} onClick={() => onExportSvg()}>导出 SVG</button>
            <button class="btn secondary" style="margin:4px 0" disabled={!graphReady} onClick={() => void onExportPng()}>截图 PNG</button>
            <button class="btn secondary" style="margin:4px 0" onClick={() => void toggleFullscreen()}>全屏</button>
            <button class="btn secondary" style="margin:4px 0" disabled={loading.value} onClick={() => void refresh()}>
              {loading.value ? '刷新中…' : '刷新'}
            </button>
          </div>

          {graphReady
            ? (
                <section class="analysis-workspace">
                  <PackageExplorer
                    groups={explorerGroups.value}
                    selected={selectedGroup.value}
                    query={explorerQuery.value}
                    onSelect={(key: string) => {
                      selectedGroup.value = key
                    }}
                    onUpdate:query={(value: string) => { explorerQuery.value = value }}
                  />
                  <div class="graph-card" ref={graphCardRef}>
                    <div class="graph-canvas-wrap">
                      <PhysicsGraph
                        ref={physicsGraphRef}
                        key={prefs.value.physicsPreset}
                        nodes={visibleNodes.value}
                        edges={visibleEdgeList.value}
                        pinnedNodeId={focus.state.value.pinnedNodeId}
                        locatedNodeId={focus.state.value.locatedNodeId}
                        physicsOptions={physicsOptions.value}
                        palette={prefs.value.palette}
                        labelVisibility={prefs.value.labelVisibility}
                        edgeFlowEnabled={animation.value.edgeFlowEnabled}
                        edgeFlowMode={animation.value.edgeFlowMode}
                        reduceMotion={animation.value.reduceMotion}
                        factory={networkFactory}
                        onPin={onPin}
                        onHover={onHover}
                      />
                      <GraphTooltip node={hoveredNode.value} x={hover.value?.x ?? 0} y={hover.value?.y ?? 0} />
                    </div>
                    {visibility.value.truncated && (
                      <p class="graph-truncation-note">
                        节点数超过上限，当前按度数展示前
                        {visibility.value.visibleNodeIds.size}
                        个节点；可在页面配置中调高上限。
                      </p>
                    )}
                  </div>
                  <GraphSelectionPanel
                    node={pinnedNode.value}
                    relations={relations.value}
                    nodeIndex={semanticGraph.value?.nodeIndex ?? new Map()}
                    stage={stage.value}
                    decisions={pinnedDecisions.value}
                    locatedNodeId={focus.state.value.locatedNodeId}
                    focusedNodeId={focus.state.value.focusedNodeId}
                    onSource={(nodeId: string) => void modal.open(nodeId)}
                    onLocate={onLocate}
                    onFocus={onFocusNode}
                  />
                </section>
              )
            : <div class="placeholder graph-placeholder">当前阶段没有标准化 Graph 数据</div>}

          <div class="analysis-details">
            <div class="section">
              <h2>
                诊断（
                {(bundle.value?.diagnostics ?? []).length}
                ）
              </h2>
              <DiagnosticsList diagnostics={(bundle.value?.diagnostics ?? []) as DiagnosticRow[]} />
            </div>
          </div>

          <GraphSettingsModal
            open={settingsOpen.value}
            prefs={prefs.value}
            onSave={onSaveSettings}
            onClose={() => { settingsOpen.value = false }}
          />
          {notice.value && <div class="graph-notice" role="status">{notice.value}</div>}
        </div>
      )
    }
  },
})
```

注意：`PhysicsGraphExposed` 接口在任务 9 的 `PhysicsGraph.tsx` 中导出；若任务 9 未导出该接口，请在其 `expose` 附近补充：

```ts
export interface PhysicsGraphExposed {
  focusNode(nodeId: string): void
  getPositions(): Record<string, NetworkPosition>
  getCanvas(): HTMLCanvasElement | undefined
}
```

- [ ] **步骤 3：删除旧组件**

```bash
git rm packages/wechat-optimizer-inspector-web/src/components/DependencyGraph.tsx
```

确认 `rg "DependencyGraph" packages/wechat-optimizer-inspector-web/src` 无残留引用。

- [ ] **步骤 4：追加样式到 src/styles.css 末尾**

```css
/* ===== Flexible dependency graph ===== */
.physics-graph { position: relative; flex: 1; min-width: 0; min-height: 420px; overflow: hidden; background: #101821; }
.physics-graph-canvas { position: absolute; inset: 0; }
.physics-graph-overlay { position: absolute; inset: 0; pointer-events: none; }
.graph-card { display: flex; flex-direction: column; flex: 1; min-width: 0; overflow: hidden; border: 1px solid #243544; border-radius: 8px; }
.graph-canvas-wrap { position: relative; display: flex; flex: 1; min-height: 420px; }
.graph-truncation-note { margin: 0; padding: 6px 12px; font-size: 12px; color: #d7a84d; background: #182431; border-top: 1px solid #243544; }
.graph-notice { position: fixed; right: 16px; bottom: 16px; z-index: 60; padding: 8px 12px; font-size: 12px; color: #e4edf5; background: #1c3040; border: 1px solid #44586c; border-radius: 6px; }

.graph-tooltip { position: absolute; z-index: 30; max-width: 280px; padding: 8px 10px; font-size: 12px; color: #e4edf5; pointer-events: none; background: #182431; border: 1px solid #44586c; border-radius: 6px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35); }
.graph-tooltip dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; margin: 6px 0; }
.graph-tooltip dt { color: #91a2b3; }
.graph-tooltip dd { margin: 0; }
.graph-tooltip-tags { display: flex; flex-wrap: wrap; gap: 4px; }

.tag { display: inline-flex; align-items: center; padding: 1px 6px; font-size: 10px; color: #e4edf5; background: #1c3040; border: 1px solid #44586c; border-radius: 999px; }
.tag.source.source { color: #5aa7ff; border-color: #5aa7ff; }
.tag.source.npm { color: #e57373; border-color: #e57373; }
.tag.source.chunk { color: #b48cff; border-color: #b48cff; }
.tag.source.virtual { color: #9aa7b4; border-color: #9aa7b4; }
.tag.source.asset { color: #f0a05a; border-color: #f0a05a; }
.tag.source.unresolved { color: #8b98a5; border-color: #8b98a5; border-style: dashed; }
.tag.status.conflict { color: #e57373; border-color: #e57373; }
.tag.status.moved { color: #b48cff; border-color: #b48cff; }
.tag.status.duplicate { color: #d7a84d; border-color: #d7a84d; }
.tag.status.entry { color: #4bd28a; border-color: #4bd28a; }
.tag.status.retained { color: #91a2b3; border-color: #91a2b3; }
.tag.status.skipped { color: #8b98a5; border-color: #8b98a5; }
.tag-row { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; }

.settings-modal-backdrop { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(8, 12, 17, 0.66); }
.settings-modal { display: flex; flex-direction: column; width: min(640px, 100%); max-height: calc(100vh - 48px); padding: 20px 24px; overflow: auto; background: #141e29; border: 1px solid #2c3f52; border-radius: 10px; }
.settings-modal header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.settings-tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.settings-tabs button { padding: 6px 14px; color: #91a2b3; cursor: pointer; background: transparent; border: 1px solid transparent; border-radius: 6px; }
.settings-tabs button.active { color: #e4edf5; background: #1c3040; border-color: #44586c; }
.settings-pane { display: flex; flex-direction: column; gap: 12px; min-height: 180px; }
.settings-pane label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: #91a2b3; }
.settings-pane input[type="number"], .settings-pane select { padding: 6px 8px; color: #e4edf5; background: #101821; border: 1px solid #2c3f52; border-radius: 6px; }
.settings-pane .check-row { flex-direction: row; align-items: center; gap: 8px; }
.palette-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.palette-grid label { flex-direction: row; align-items: center; justify-content: space-between; }
.palette-grid input[type="color"] { width: 42px; height: 26px; padding: 0; background: transparent; border: 1px solid #2c3f52; border-radius: 4px; }
.settings-warning { margin: 0; font-size: 12px; color: #d7a84d; }
.settings-modal footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 18px; }
.settings-modal .flex-gap { flex: 1; }
.split-button { position: relative; display: inline-flex; }
.split-button > button { padding: 6px 10px; color: #e4edf5; cursor: pointer; background: #1c3040; border: 1px solid #44586c; }
.split-button > button:first-child { border-radius: 6px 0 0 6px; }
.split-button > button:nth-child(2) { border-left: none; border-radius: 0 6px 6px 0; }
.split-menu { position: absolute; bottom: calc(100% + 6px); left: 0; z-index: 10; margin: 0; padding: 4px; list-style: none; background: #182431; border: 1px solid #44586c; border-radius: 6px; }
.split-menu button { width: 100%; padding: 6px 10px; text-align: left; cursor: pointer; background: transparent; border: none; border-radius: 4px; color: #e4edf5; }
.split-menu button:hover { background: #1c3040; }
.confirm-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; font-size: 12px; background: #2a1f14; border: 1px solid #d99a2b; border-radius: 6px; }
.confirm-strip button { padding: 4px 10px; color: #f6c453; cursor: pointer; background: transparent; border: 1px solid #d99a2b; border-radius: 4px; }
.confirm-strip button.secondary { color: #91a2b3; border-color: #44586c; }

.panel-actions { display: flex; gap: 8px; margin: 10px 0; }
.relation-row { display: flex; align-items: center; gap: 6px; }
.relation-row code { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.locate-btn { flex: none; padding: 2px 8px; font-size: 11px; color: #e4edf5; cursor: pointer; background: #1c3040; border: 1px solid #44586c; border-radius: 4px; }
.locate-btn:disabled { cursor: default; opacity: 0.5; }
.focus-hint { font-size: 12px; color: #91a2b3; }

@media (prefers-reduced-motion: reduce) {
  .physics-graph * { animation: none !important; transition: none !important; }
}
```

- [ ] **步骤 5：全量验证**

```bash
cd packages/wechat-optimizer-inspector-web
pnpm vitest run
pnpm build
cd ../.. && pnpm typecheck:web
```

预期：全部测试 PASS，构建与类型检查成功。

- [ ] **步骤 6：Commit（编排者统一执行）**

```bash
git add -A packages/wechat-optimizer-inspector-web
git commit -m "feat(inspector-web): wire flexible dependency graph into analysis view"
```
---

### 任务 14：整体验证与验收走查

**依赖：** 任务 13 完成。

- [ ] **步骤 1：全量测试与构建**

```bash
cd packages/wechat-optimizer-inspector-web
pnpm vitest run
pnpm build
cd ../..
pnpm typecheck:web
pnpm lint
```

预期：测试全部 PASS；构建成功；类型检查通过；lint 无错误（如有 antfu 风格告警，运行 `pnpm lint` 自动修复后重新跑测试）。

- [ ] **步骤 2：验收标准逐项走查（代码级证据）**

对照规格 §12 逐项确认实现位置：

1. vis-network 力导向布局 + 稳定后停止 → `vis-network-factory.ts`（Network + stabilization）与 `graph-physics.ts`（iterations 200）。
2. 画布节点为来源外圈 + 文件类型图标，不常驻 Tag → `PhysicsGraph.tsx` 的 `toVisNode`（glyph/颜色由数据携带，label 受 `labelVisibility` 控制）。
3. Tooltip 关键摘要，右侧全部详情 → `GraphTooltip.tsx` + `GraphSelectionPanel.tsx`。
4. 右侧关系来自完整报告 + 每行“定位” + 定位不替换固定节点 → `graph-index.ts`（完整索引）+ `graph-focus.ts`（locate 保留 pinned）+ 面板 `locate` emit。
5. “查看源码”与“聚焦此节点”分离 → 面板两个独立按钮与 `source`/`focus` emit。
6. 流光方向（入蓝/出绿）、默认焦点模式、可切换全部/关闭 → `PhysicsGraph.tsx` 的 `isAnimatedEdge`/`flowColor` + 配置 `animation`。
7. 定位金色脉冲与金色流光 → `drawLocatedPulse` + `isLocatedEdge`。
8. 页面配置弹窗（居中、≤640px、Tabs、当前 Tab/全部恢复）→ `GraphSettingsModal.tsx` + `styles.css .settings-modal`（`width: min(640px, 100%)`）。
9. PNG / SVG 导出保留 → `graph-export.ts` + AnalysisView 工具栏按钮。
10. 概览页、源码授权流程、策略决策、关系分组不回归 → HomeView/SourceModalHost/node-decisions/node-relations 未修改；`pnpm vitest run` 覆盖既有测试。

- [ ] **步骤 3：运行时人工验证清单（需 Bridge 环境，交付给用户执行）**

以下项目无法在纯单测中覆盖，需在连接真实 Bridge 后人工确认（启动方式见包 README：`pnpm dev` 或 bridge 的 `inspector` 命令）：

- 力导向手感与 Vue DevTools 基线接近，稳定后不再晃动。
- 悬停 Tooltip 跟随节点、移出关闭。
- 点击节点右侧详情更新；关系行“定位”平滑居中且右侧固定节点不变。
- 流光默认仅固定节点一跳，切换“全部”生效，关闭生效。
- `prefers-reduced-motion` 系统设置下无流光、无物理过渡。
- 页面配置保存后刷新页面仍生效；切换项目（不同 manifest）配置隔离。
- PNG/SVG 导出文件可打开，含节点编码与箭头、无动画残留。

- [ ] **步骤 4：Commit（编排者统一执行）**

```bash
git add -A
git commit -m "chore: complete flexible dependency graph verification"
```

---

## 自检记录（计划作者）

**1. 规格覆盖度：**
- §3 责任边界 → 任务 1（Adapter）、9（PhysicsGraph）、10（Tooltip）、12（Panel）、3（FocusController）、11（SettingsModal）✓
- §4 状态与流程 → 任务 3、4、13 ✓（pinned/located/focused/hovered/visibleNodeIds 与六条流程）
- §5 节点视觉/Tooltip/Tag 模型 → 任务 1、9、10 ✓（MOVED 保守判定 + 源码映射校验见任务 1 与 13）
- §6 连线与流光 → 任务 9 ✓
- §7 右侧详情与定位 → 任务 2、12、13 ✓
- §8 配置模型与弹窗 → 任务 5、8、11 ✓（版本化 localStorage、项目隔离、20–500 钳制、>200 警告、草稿/恢复/二次确认）
- §9 物理与性能 → 任务 6、4、13 ✓（基线参数、160 默认、500 上限、聚焦/截断避免全量物理）
- §10 导出与降级 → 任务 7、13 ✓（UNRESOLVED 虚线、定位失败非阻塞提示、导出禁用提示、配置损坏回退）
- §11 测试策略 → §11.1 全部为自动化单测（任务 1–8）；§11.2 可自动化部分为组件测试（任务 9–12）；vis-network 真实 Canvas 行为与 §11.3 性能/可访问性列入任务 14 人工清单（happy-dom 无 Canvas/物理，属明确的验证边界）
- §12 验收标准 → 任务 14 步骤 2 逐项映射 ✓
- §13 非目标 → 未触碰 Bridge 协议、未实现无上限渲染、未在 Canvas 复制详情、未永久摇曳 ✓

**2. 占位符扫描：** 无 TODO/待定；所有代码步骤均含完整代码块。

**3. 类型一致性：**
- `SemanticGraphNode/Edge/Graph`（任务 1）被任务 2、4、7、9、10、12、13 一致引用。
- `RelationIndex`（任务 2）与 `computeVisibleNodeIds`（任务 4）签名一致。
- `GraphFocusState/Event`（任务 3）与任务 13 dispatch 调用一致。
- `GraphPreferences`（任务 5）与任务 6、8、11、13 一致；`PhysicsOptions/toVisPhysicsOptions`（任务 6）与任务 13 一致。
- `SettingsDraft/SettingsTab`（任务 8）与任务 11 一致。
- `NetworkFactory/NetworkLike/NetworkPosition/HoverPayload/PhysicsGraphExposed`（任务 9）与任务 13 一致。
- `PanelRelations`（任务 12）与任务 13 `relations` computed 一致。

**已知验证边界：** vis-network 的真实渲染（custom shape/glyph）与物理手感只能在浏览器中确认；`vis-network-factory.ts` 不参与单测，仅由 `pnpm build`/`typecheck:web` 覆盖。若 vis-network 当前版本不支持 `shape: 'custom'` 的 `ctxRenderer`，运行时降级为 `dot` 形状不影响数据流与交互，仅影响节点内图标呈现（在任务 14 人工清单中确认）。
