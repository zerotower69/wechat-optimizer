# Package Explorer 与关系导航实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans` 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 为 `@zero/wechat-optimizer-inspector` 增加可展开的三级 Package Explorer、模块/关系通用弹窗，以及从模块和关系列表到依赖图的定位能力。

**架构：** 在服务端生成可视化模型时，针对 `before`、`plan`、`after` 各阶段预先构建可 JSON 序列化的 `ModuleIndex`。浏览器端只读取该索引管理三级树、模块弹窗和关系弹窗；现有依赖图仍保留聚合渲染，但用单独的 `selectedModuleId` 与 `focusedRelationKey` 将真实模块和关系映射到聚合图节点。

**技术栈：** TypeScript、Vitest、静态 HTML 模板字符串、原生 DOM/`<dialog>`、现有 Chart.js 与 Inspector 可视化运行时。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| 创建 `packages/wechat-optimizer-inspector/src/module-index.ts` | 从 `VisualizationStage` 构建 package、目录组、真实模块、模块关系和跨 package 关系的阶段索引。 |
| 创建 `packages/wechat-optimizer-inspector/src/module-index.test.ts` | 验证索引结构、关系分组、缺失端点和阶段隔离。 |
| 修改 `packages/wechat-optimizer-inspector/src/report.ts` | 扩展 `VisualizationModel` 并在创建模型时缓存每个阶段的 `ModuleIndex`。 |
| 修改 `packages/wechat-optimizer-inspector/src/report.test.ts` | 断言创建的模型携带稳定、可序列化的阶段索引。 |
| 修改 `packages/wechat-optimizer-inspector/src/visualize.ts` | 渲染三级树、两行名称、`InspectorModal`、关系 Tab、图谱聚焦和所有事件处理。 |
| 修改 `packages/wechat-optimizer-inspector/src/visualize.test.ts` | 覆盖新 HTML 契约、弹窗、Tab、两行截断样式和运行时入口标记。 |

不修改：

```text
/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/
packages/wechat-optimizer/src/
```

## 任务 1：建立可序列化的 ModuleIndex

**文件：**
- 创建：`packages/wechat-optimizer-inspector/src/module-index.ts`
- 测试：`packages/wechat-optimizer-inspector/src/module-index.test.ts`

- [ ] **步骤 1：编写失败的索引测试**

在 `packages/wechat-optimizer-inspector/src/module-index.test.ts` 创建一个包含 `main`、`pages-client`、两个目录组、三条正常关系和一条缺失端点关系的 `VisualizationStage` fixture；测试必须验证：

```ts
import { describe, expect, it } from 'vitest'
import { createModuleIndex } from './module-index'

it('groups raw modules, indexes direct links, and preserves unresolved links', () => {
  const index = createModuleIndex(stage)

  expect(index.packages['pages-client'].groups.components.moduleIds)
    .toEqual(['pages-client/components/bannedPage.js'])
  expect(index.inboundByModule['pages-client/components/bannedPage.js'])
    .toHaveLength(1)
  expect(index.outboundByModule['pages-client/components/bannedPage.js'])
    .toHaveLength(1)
  expect(index.crossPackageRelations['pages-client->main']).toHaveLength(1)
  expect(index.unresolvedRelations).toEqual([
    expect.objectContaining({ source: 'missing.js' }),
  ])
})
```

- [ ] **步骤 2：运行测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- module-index.test.ts
```

预期：测试失败，报错 `Failed to resolve import "./module-index"`。

- [ ] **步骤 3：实现索引类型和构建函数**

在 `packages/wechat-optimizer-inspector/src/module-index.ts` 定义仅由对象和数组组成的类型，避免 `Map`/`Set` 出现在返回值中：

```ts
import type { VisualizationLink, VisualizationNode, VisualizationStage } from './report'

export interface IndexedModule extends VisualizationNode {
  packageRoot: string
  groupKey: string
  relationCount: number
}

export interface ModuleGroup {
  key: string
  label: string
  moduleIds: string[]
}

export interface IndexedPackage {
  key: string
  moduleIds: string[]
  groups: Record<string, ModuleGroup>
}

export interface IndexedRelation extends VisualizationLink {
  key: string
  sourcePackage: string
  targetPackage: string
  unresolved?: boolean
}

export interface ModuleIndex {
  packages: Record<string, IndexedPackage>
  modulesById: Record<string, IndexedModule>
  inboundByModule: Record<string, IndexedRelation[]>
  outboundByModule: Record<string, IndexedRelation[]>
  crossPackageRelations: Record<string, IndexedRelation[]>
  unresolvedRelations: IndexedRelation[]
}

export function createModuleIndex(stage: VisualizationStage): ModuleIndex {
  const packages: Record<string, IndexedPackage> = {}
  const modulesById: Record<string, IndexedModule> = {}
  const inboundByModule: Record<string, IndexedRelation[]> = {}
  const outboundByModule: Record<string, IndexedRelation[]> = {}
  const crossPackageRelations: Record<string, IndexedRelation[]> = {}
  const unresolvedRelations: IndexedRelation[] = []

  for (const node of stage.nodes) {
    const packageRoot = node.subpackage ?? 'main'
    const relativePath = node.label.replace(/\\/g, '/').replace(new RegExp(`^${packageRoot}/?`), '')
    const groupKey = node.packageName ?? relativePath.split('/').filter(Boolean)[0] ?? 'application'
    const group = packages[packageRoot]?.groups[groupKey] ?? { key: groupKey, label: groupKey, moduleIds: [] }
    packages[packageRoot] ??= { key: packageRoot, moduleIds: [], groups: {} }
    packages[packageRoot].groups[groupKey] = group
    packages[packageRoot].moduleIds.push(node.id)
    group.moduleIds.push(node.id)
    modulesById[node.id] = { ...node, packageRoot, groupKey, relationCount: 0 }
    inboundByModule[node.id] = []
    outboundByModule[node.id] = []
  }

  for (const link of stage.links) {
    const source = modulesById[link.source]
    const target = modulesById[link.target]
    const relation: IndexedRelation = {
      ...link,
      key: `${link.type ?? 'static'}:${link.referenceType ?? 'unknown'}:${link.source}->${link.target}:${link.request ?? ''}`,
      sourcePackage: source?.packageRoot ?? 'main',
      targetPackage: target?.packageRoot ?? 'main',
      unresolved: !source || !target,
    }
    if (!source || !target) { unresolvedRelations.push(relation); continue }
    outboundByModule[source.id].push(relation)
    inboundByModule[target.id].push(relation)
    if (source.packageRoot !== target.packageRoot) {
      const packageKey = `${source.packageRoot}->${target.packageRoot}`
      ;(crossPackageRelations[packageKey] ??= []).push(relation)
    }
  }

  for (const module of Object.values(modulesById)) {
    module.relationCount = inboundByModule[module.id].length + outboundByModule[module.id].length
  }
  return { packages, modulesById, inboundByModule, outboundByModule, crossPackageRelations, unresolvedRelations }
}
```

实现时遵循以下确定性规则：

1. `packageRoot = node.subpackage ?? 'main'`。
2. 非 node_modules 模块的 `groupKey` 为相对路径的第一段；路径没有 `/` 时使用 `application`。
3. node_modules 模块的 `groupKey` 为 `node.packageName ?? 'node_modules'`。
4. `IndexedRelation.key` 固定为 `${type ?? 'static'}:${referenceType ?? 'unknown'}:${source}->${target}:${request ?? ''}`。
5. 只要源/目标 package 不同，就写入 `crossPackageRelations[`${sourcePackage}->${targetPackage}`]`。
6. 在构建全部入站/出站索引后回填每个 `relationCount`。

- [ ] **步骤 4：运行索引测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- module-index.test.ts
```

预期：`module-index.test.ts` 全部通过。

- [ ] **步骤 5：补充阶段隔离与空数据测试**

在同一测试文件追加：

```ts
it('returns empty serializable collections for a stage without nodes or links', () => {
  expect(createModuleIndex({
    stage: 'after', nodes: [], links: [], diagnostics: [],
    summary: { nodes: 0, links: 0, packages: 0, subpackages: 0, duplicatePackages: 0 },
  }))
    .toMatchObject({ packages: {}, modulesById: {}, unresolvedRelations: [] })
})
```

并断言 `JSON.stringify(createModuleIndex(stage))` 不抛异常。

## 任务 2：把阶段索引加入 VisualizationModel

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/report.ts:45-109`
- 修改：`packages/wechat-optimizer-inspector/src/report.ts:329-344`
- 测试：`packages/wechat-optimizer-inspector/src/report.test.ts`

- [ ] **步骤 1：编写失败的模型测试**

在 `packages/wechat-optimizer-inspector/src/report.test.ts` 使用已有带 `main`/subpackage 节点的 fixture，新增：

```ts
expect(createVisualizationModel(reports).moduleIndexes.after).toMatchObject({
  packages: expect.objectContaining({ main: expect.any(Object) }),
  modulesById: expect.any(Object),
})
```

- [ ] **步骤 2：运行测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- report.test.ts
```

预期：测试失败，报错 `Property 'moduleIndexes' does not exist`。

- [ ] **步骤 3：扩展模型并复用 ModuleIndex**

在 `packages/wechat-optimizer-inspector/src/report.ts` 添加类型导入，并在模型中写入阶段索引：

```ts
import { createModuleIndex, type ModuleIndex } from './module-index'

export interface VisualizationModel {
  schemaVersion: 1
  reportDir: string
  stages: Partial<Record<OptimizerReportStage, VisualizationStage>>
  moduleIndexes: Partial<Record<OptimizerReportStage, ModuleIndex>>
  decisions: unknown[]
  crossSubpackageReferences: CrossSubpackageReference[]
  wechat?: unknown
  sizeComparison?: PackageSizeComparison
}

export function createVisualizationModel(reports: OptimizerReports): VisualizationModel {
  const stages: Partial<Record<OptimizerReportStage, VisualizationStage>> = {}
  const moduleIndexes: Partial<Record<OptimizerReportStage, ModuleIndex>> = {}
  for (const stage of ['before', 'plan', 'after'] as const) {
    const report = reports[stage]
    if (!report) continue
    const visualizationStage = createVisualizationStage(report, stage)
    stages[stage] = visualizationStage
    moduleIndexes[stage] = createModuleIndex(visualizationStage)
  }
  return {
    schemaVersion: 1,
    reportDir: reports.reportDir,
    stages,
    moduleIndexes,
    decisions: reports.decisions ?? [],
    crossSubpackageReferences: findCrossSubpackageReferences(reports),
    wechat: reports.wechatAfter,
    sizeComparison: createPackageSizeComparison(reports),
  }
}
```

只使用 `import type` 从 `module-index.ts` 引用 report 类型，避免新增运行时循环依赖。

- [ ] **步骤 4：运行 report 测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- report.test.ts
```

预期：`report.test.ts` 全部通过，并且 `JSON.stringify(createVisualizationModel(reports))` 可执行。

## 任务 3：重构 Package Explorer 为三级树

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts:263-315`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts:465-735`
- 测试：`packages/wechat-optimizer-inspector/src/visualize.test.ts`

- [ ] **步骤 1：编写失败的 HTML 契约测试**

在 `packages/wechat-optimizer-inspector/src/visualize.test.ts` 增加：

```ts
expect(html).toContain('tree-package-toggle')
expect(html).toContain('tree-group-toggle')
expect(html).toContain('data-module-id')
expect(html).toContain('module-name-clamp')
expect(html).toContain('tree-group-children')
```

- [ ] **步骤 2：运行测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- visualize.test.ts
```

预期：测试失败，缺少上述 HTML 标记。

- [ ] **步骤 3：扩展浏览器状态和阶段索引读取**

在 `visualize.ts` 的浏览器脚本中，用以下状态替换仅有的 `selectedId` 状态；保留既有 `mode`、`packageQuery`：

```js
const state = {
  selectedId: null,
  selectedModuleId: null,
  selectedPackage: null,
  selectedGroup: null,
  expandedPackages: new Set(),
  expandedGroups: new Set(),
  focusedRelationKey: null,
  mode: 'focus',
  packageQuery: '',
  modal: { kind: null, relationTab: 'module', query: '', returnFocusSelector: null },
};

function currentModuleIndex() {
  return model.moduleIndexes?.[stageSelect.value] || {
    packages: {}, modulesById: {}, inboundByModule: {}, outboundByModule: {},
    crossPackageRelations: {}, unresolvedRelations: [],
  };
}
```

- [ ] **步骤 4：实现三级树渲染和搜索展开**

替换 `renderTree(graph)`，改为读取 `currentModuleIndex()`。实现以下函数并以事件委托绑定：

```js
function matchingModuleIds(index, query) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return new Set(Object.keys(index.modulesById));
  return new Set(Object.values(index.modulesById)
    .filter(module => [module.packageRoot, module.groupKey, module.label]
      .some(value => value.toLowerCase().includes(normalizedQuery)))
    .map(module => module.id));
}

function selectPackage(packageKey) {
  const module = Object.values(currentModuleIndex().modulesById)
    .find(item => item.packageRoot === packageKey);
  state.selectedPackage = packageKey;
  state.selectedGroup = null;
  state.selectedModuleId = null;
  state.focusedRelationKey = null;
  state.selectedId = module ? aggregateKey(module) : null;
  render();
}

function selectModule(moduleId) {
  const module = currentModuleIndex().modulesById[moduleId];
  if (!module) return;
  state.selectedPackage = module.packageRoot;
  state.selectedGroup = module.groupKey;
  state.selectedModuleId = module.id;
  state.focusedRelationKey = null;
  state.selectedId = aggregateKey(module);
  render();
}
```

树 HTML 必须遵循：

```html
<button class="tree-package-toggle" data-package-key="pages-client" aria-expanded="true">…</button>
<button class="tree-group-toggle" data-group-key="pages-client:components" aria-expanded="true">…</button>
<button class="tree-module-item" data-module-id="pages-client/components/bannedPage.js">
  <span class="module-name-clamp" title="pages-client/components/bannedPage.js">…</span>
  <span class="tree-item-count">4</span>
</button>
```

搜索命中真实模块时，将其 package/group 自动加入 `expandedPackages`、`expandedGroups`；清空搜索后保留用户手动展开状态。

- [ ] **步骤 5：加入两行名称样式**

在 CSS 添加共享规则，并应用到树、详情、弹窗和图节点文本容器：

```css
.two-line-clamp {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow-wrap: anywhere;
}

.tree-module-item .module-name-clamp,
.relation-name,
.modal-module-name {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow-wrap: anywhere;
}
```

所有上述名称元素都要保留 `title` 属性，静态 CSS 中不得使用 Sass 语法。

- [ ] **步骤 6：运行树与 HTML 测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- visualize.test.ts module-index.test.ts report.test.ts
```

预期：三个测试文件全部通过。

## 任务 4：实现 InspectorModal 和 Modules 导航

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts:360-450`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts:640-735`
- 测试：`packages/wechat-optimizer-inspector/src/visualize.test.ts`

- [ ] **步骤 1：编写失败的弹窗 HTML 契约测试**

在 `visualize.test.ts` 增加：

```ts
expect(html).toContain('id="inspector-modal"')
expect(html).toContain('data-modal-close')
expect(html).toContain('data-modal-kind="modules"')
expect(html).toContain('data-module-id')
expect(html).toContain('modal-content-scroll')
```

- [ ] **步骤 2：运行测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- visualize.test.ts
```

预期：测试失败，缺少 `inspector-modal`。

- [ ] **步骤 3：添加可复用弹窗骨架和无障碍样式**

在页面 body 末尾添加原生 dialog：

```html
<dialog id="inspector-modal" class="inspector-modal" aria-labelledby="inspector-modal-title">
  <div class="modal-header">
    <div><strong id="inspector-modal-title"></strong><span id="inspector-modal-subtitle"></span></div>
    <button type="button" data-modal-close aria-label="Close inspector dialog">×</button>
  </div>
  <div id="inspector-modal-tabs"></div>
  <label class="modal-search"><span>Search</span><input id="inspector-modal-search" type="search"></label>
  <div class="modal-content-scroll" id="inspector-modal-content"></div>
</dialog>
```

添加 `showModal()`、`close()`、`cancel` 事件、关闭按钮和 backdrop 点击处理。打开前保存触发元素选择器，关闭后调用该元素的 `focus()`。

- [ ] **步骤 4：使 Modules 卡可操作**

将 `renderSelection()` 里的 Modules 数值卡替换为按钮：

```html
<button type="button" class="detail-card detail-card-action" data-modal-kind="modules">
  <span class="detail-card-label">Modules</span>
  <strong class="detail-card-value">46</strong>
</button>
```

添加 `openModulesModal()`：

1. 若 `state.selectedPackage` 为空，则从当前聚合节点 `selected.group` 推导 package；无法推导时显示空状态 `Select a package first`。
2. 使用 `currentModuleIndex().packages[packageKey]` 渲染 group 和真实模块。
3. 模块点击调用 `selectModule(moduleId)`、`closeInspectorModal()`、`render()`。
4. `modal.query` 只过滤模块和它们的 group，不改变主树的 `packageQuery`。

- [ ] **步骤 5：运行测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- visualize.test.ts
```

预期：测试通过，且输出 HTML 中只有一个 `id="inspector-modal"`。

## 任务 5：实现 Relations Modal、Tab 与图谱边聚焦

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts:500-735`
- 测试：`packages/wechat-optimizer-inspector/src/visualize.test.ts`
- 测试：`packages/wechat-optimizer-inspector/src/module-index.test.ts`

- [ ] **步骤 1：编写失败的关系数据与 HTML 测试**

在 `module-index.test.ts` 验证 package 关系按 `pages-client->main` 分组；在 `visualize.test.ts` 添加：

```ts
expect(html).toContain('data-modal-kind="relations"')
expect(html).toContain('data-relation-tab="module"')
expect(html).toContain('data-relation-tab="package"')
expect(html).toContain('data-relation-key')
expect(html).toContain('focusedRelationKey')
```

- [ ] **步骤 2：运行测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- module-index.test.ts visualize.test.ts
```

预期：HTML 测试失败，缺少关系 Tab 和关系 key 标记。

- [ ] **步骤 3：将 Relations 卡改为弹窗触发器**

把 `renderSelection()` 中 Relations 数值卡改为：

```html
<button type="button" class="detail-card detail-card-action" data-modal-kind="relations">
  <span class="detail-card-label">Relations</span>
  <strong class="detail-card-value">4</strong>
</button>
```

`openRelationsModal()` 必须默认设置：

```js
state.modal.kind = 'relations';
state.modal.relationTab = 'module';
state.modal.query = '';
```

- [ ] **步骤 4：渲染 Module 与 Package Tab**

实现以下函数：

```js
function renderRelationTabs() {
  return ['module', 'package'].map(tab =>
    '<button type="button" data-relation-tab="' + tab + '" class="' +
    (state.modal.relationTab === tab ? 'active' : '') + '">' +
    (tab === 'module' ? 'Module' : 'Package') + '</button>').join('');
}

function renderRelationRow(relation) {
  const index = currentModuleIndex();
  const source = index.modulesById[relation.source]?.label ?? relation.source;
  const target = index.modulesById[relation.target]?.label ?? relation.target;
  return '<button type="button" class="relation-row" data-relation-key="' + escapeHtml(relation.key) + '">' +
    '<span class="relation-name" title="' + escapeHtml(source) + '">' + escapeHtml(source) + '</span>' +
    '<span class="relation-arrow">→</span>' +
    '<span class="relation-name" title="' + escapeHtml(target) + '">' + escapeHtml(target) + '</span>' +
    '<small>' + escapeHtml([relation.type, relation.referenceType].filter(Boolean).join(' · ') || 'unknown') + '</small></button>';
}
```

`Module` Tab 的边界：

- `state.selectedModuleId` 缺失时输出 `Select a real module to inspect direct relations`。
- 存在但没有边时输出 `No direct relations`。

`Package` Tab 的边界：

- `state.selectedPackage` 缺失时输出 `Select a package first`。
- 过滤所有 `crossPackageRelations` key 中含 `state.selectedPackage` 的组。
- 为空时输出 `No cross-package relations`。

- [ ] **步骤 5：实现图谱关系高亮**

为状态添加关系 key 后，修改聚合图构建和 SVG 渲染：

```js
function focusRelation(relation) {
  const sourceNode = currentStage().nodes.find(node => node.id === relation.source);
  if (!sourceNode || relation.unresolved) {
    state.focusedRelationKey = relation.key;
    render();
    return;
  }
  state.focusedRelationKey = relation.key;
  state.selectedModuleId = relation.source;
  state.selectedPackage = sourceNode.subpackage ?? 'main';
  state.selectedGroup = currentModuleIndex().modulesById[relation.source]?.groupKey ?? null;
  state.selectedId = aggregateKey(sourceNode);
  render();
}

function isFocusedGraphLink(link, stage) {
  const relation = relationByKey(currentModuleIndex(), state.focusedRelationKey);
  return relation && link.source === aggregateKey(nodeById.get(relation.source))
    && link.target === aggregateKey(nodeById.get(relation.target));
}
```

处理 source 或 target 缺失的 unresolved 关系：列表可显示标记，但不得尝试调用 `aggregateKey(undefined)`；点击时仅在弹窗内高亮，不更新图谱选择。

- [ ] **步骤 6：运行关系测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- module-index.test.ts visualize.test.ts
```

预期：两份测试通过。

## 任务 6：完成真实报告回归验证

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/visualize.test.ts`
- 不修改：`/Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni/`

- [ ] **步骤 1：补充最终 HTML 契约断言**

在 `visualize.test.ts` 确保下列契约持续存在：

```ts
expect(html).toContain('module-name-clamp')
expect(html).toContain('data-module-id')
expect(html).toContain('data-relation-key')
expect(html).toContain('data-relation-tab="module"')
expect(html).toContain('data-relation-tab="package"')
expect(html).toContain('id="inspector-modal"')
```

- [ ] **步骤 2：运行全部 Inspector 自动验证**

运行：

```bash
pnpm test:inspector
pnpm typecheck:inspector
pnpm build:inspector
```

预期：Vitest 全部通过，TypeScript 无错误，`tsdown` 生成 ESM、CJS 和声明文件。

- [ ] **步骤 3：用真实小程序报告启动 Inspector**

运行：

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
pid=$(lsof -tiTCP:4173 -sTCP:LISTEN | head -1)
if [ -n "$pid" ]; then kill "$pid"; fi
npx --no-install wechat-inspector-legacy run --host 127.0.0.1 --port 4173
```

预期：输出 `Visualization available at http://127.0.0.1:4173/`。

- [ ] **步骤 4：执行浏览器人工回归**

在 `http://127.0.0.1:4173/` 验证：

1. 展开 package、目录、真实模块，选择模块后中间图聚焦。
2. 长名称最多显示两行，完整路径可通过 tooltip 查看。
3. 点击 Modules 卡，搜索并选择模块，弹窗关闭后图谱更新。
4. 点击 Relations 卡，Module Tab 显示直接边，Package Tab 显示跨包边。
5. 点击正常关系，图谱高亮对应聚合边；点击 unresolved 关系不会抛出异常。
6. `Esc`、遮罩和关闭按钮均能关闭弹窗并将焦点返还给触发卡。
7. 左右侧栏折叠、图表滚动、图表全屏和依赖图导出仍可用。
8. 浏览器控制台除 `favicon.ico` 外没有错误。

## 计划自检

### 规格覆盖度

| 规格需求 | 对应任务 |
| --- | --- |
| 三级 Package Explorer | 任务 1、任务 3 |
| 两行名称与 tooltip | 任务 3、任务 4、任务 5 |
| Modules 通用弹窗 | 任务 4 |
| Relations Module/Package Tab | 任务 5 |
| 关系到图谱定位 | 任务 5 |
| 阶段缓存与可序列化数据 | 任务 1、任务 2 |
| 空数据、缺失端点与键盘关闭 | 任务 1、任务 4、任务 5 |
| 自动化与真实报告回归 | 任务 6 |

### 占位符检查

- 本计划不包含 `TODO`、`TBD`、待定实施项或未定义的函数名。
- 所有新函数、类型、数据属性和运行命令均在对应任务中定义。
- 本仓库当前分支没有历史提交；为遵守当前工作约束，计划未包含 Git 提交步骤。
