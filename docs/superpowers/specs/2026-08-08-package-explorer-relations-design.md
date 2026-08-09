# Package Explorer 与关系导航设计

## 1. 背景

`@zero/wechat-optimizer-inspector` 已能展示聚焦依赖图、包体积图表和右侧节点摘要，但当前交互存在两个缺口：

1. 左侧 `Package explorer` 只展示可选的聚合节点，无法继续查看 package 内的目录和真实模块。
2. 右侧 `Modules`、`Relations` 数值卡没有可执行动作，用户无法通过它们定位模块或检查关系。

本设计为 Inspector 增加可浏览的三级包树、模块/关系详情弹窗，以及从列表到依赖图的双向定位能力。

## 2. 目标与非目标

### 2.1 目标

- 支持从 package 展开至聚合目录，再展开至真实模块路径。
- 让 `Modules` 卡打开模块浏览弹窗。
- 让 `Relations` 卡打开关系浏览弹窗，并支持模块级和 package 级关系。
- 所有模块、关系和图节点均可定位到中间依赖图。
- 统一支持最多两行名称显示、超出省略和完整路径 tooltip。
- 使用阶段缓存，避免每次树展开和弹窗打开时遍历完整图。

### 2.2 非目标

- 不修改 uni-app 小程序业务代码、构建产物或分包策略。
- 不新增服务端接口；全部数据来自现有 `before`、`plan`、`after` 优化报告。
- 不在本次实现中增加任意深度的文件系统目录浏览器。
- 不改变现有包体积图、依赖图导出和侧栏折叠行为。

## 3. 信息架构

### 3.1 Package Explorer 三级树

```text
Package
└── Aggregated group
    └── Real module
```

示例：

```text
pages-client
├── components
│   ├── components/bannedPage.js
│   └── components/user-card.vue
├── pages
│   └── pages/index.json
└── common
    └── common/vendor.js
```

- **Package**：按 `subpackageRoot` 或 `main` 归类。
- **Aggregated group**：由模块相对路径的首段或前两段组成，例如 `components`、`pages`、`common`；node_modules 模块按 package 名聚合。
- **Real module**：报告中原始节点对应的真实构建产物路径。

每一层显示数量：

| 层级 | 数量含义 |
| --- | --- |
| Package | 该 package 的真实模块总数 |
| Aggregated group | 该组内真实模块数 |
| Real module | 当前阶段直接入站和出站关系总数 |

### 3.2 名称排版

以下位置使用同一条规则：中间依赖图节点、Package Explorer、Modules 弹窗、Relations 弹窗。

- 名称最多显示两行。
- 超过两行使用文本省略号。
- 鼠标悬停或键盘聚焦时，通过 `title` 或 tooltip 显示完整名称。
- 依赖图节点根据单行/双行内容调整高度；边从节点外缘连接，不遮挡文本。

## 4. 交互设计

### 4.1 左侧树

| 操作 | 行为 |
| --- | --- |
| 点击折叠箭头 | 仅展开或收起当前层级，不改变当前选中对象 |
| 点击 Package | 选中该 package，更新右侧 package 摘要，并聚焦对应 package 图谱 |
| 点击 Aggregated group | 展开其真实模块列表 |
| 点击 Real module | 设置当前模块，更新右侧摘要，并聚焦其直接依赖关系 |
| 搜索 | 同时匹配 package、聚合目录和真实模块；命中模块时自动展开其祖先层级 |

### 4.2 Modules 卡

点击右侧 `Modules` 数值卡后，打开 `InspectorModal`：

```text
Modules in pages-client

[Search modules]

components
  components/bannedPage.js       4 relations
  components/user-card.vue       2 relations

pages
  pages/index.json               1 relation
```

- 弹窗内使用相同的三级树，但仅展示当前 package。
- 点击真实模块后，更新 `selectedId`、聚焦中间依赖图并关闭弹窗。
- 搜索结果沿用两行名称和完整 tooltip 规则。
- 没有模块时显示 `No modules in this package`。

### 4.3 Relations 卡

点击右侧 `Relations` 数值卡后，打开同一个 `InspectorModal`，默认选中 `Module` Tab：

```text
[Module] [Package]
```

#### Module Tab

- 展示当前真实模块的直接 `Inbound` 和 `Outbound` 关系。
- 每条关系显示：源模块、目标模块、`static`/`dynamic` 类型和引用方式（若报告提供）。
- 点击关系后：
  1. 将图谱聚焦到关系两端与该边；
  2. 在弹窗内高亮该关系；
  3. 保持弹窗打开，允许连续查看。
- 当前选中对象不是真实模块时，提示用户先从包树或 Modules 弹窗选择模块。

#### Package Tab

- 展示当前 package 与其他 package 的全部跨包关系。
- 按 `source package → target package` 分组。
- 每个分组内列出真实模块边。
- 点击关系后，聚焦中间图的两端节点及对应关系。
- 没有跨包关系时显示 `No cross-package relations`。

## 5. 通用弹窗组件

新增内部通用组件/渲染单元 `InspectorModal`，不对外发布独立 API。

```text
InspectorModal
├── Header
│   ├── title
│   ├── subtitle
│   └── close button
├── Tabs (optional)
├── Search (optional)
├── Scrollable content
└── Empty state
```

行为要求：

- `Esc`、遮罩点击和右上角按钮均可关闭。
- 打开/关闭不重置当前 stage、图表筛选、依赖图动画或侧栏折叠状态。
- 弹窗内容独立滚动，不能扩大主页面高度。
- 打开时聚焦关闭按钮；关闭后将焦点返还给触发卡片。

## 6. 数据模型与缓存

在 Inspector 数据层从原始 `VisualizationStage.nodes` 和 `VisualizationStage.links` 构建阶段索引。

```text
ModuleIndex
├── packages
├── groupsByPackage
├── modulesByPackage
├── modulesByGroup
├── moduleById
├── inboundByModule
├── outboundByModule
└── crossPackageRelations
```

### 6.1 缓存规则

- 缓存键为 stage：`before`、`plan`、`after`。
- 同一 stage 首次访问时创建索引，后续树展开、搜索、弹窗和关系筛选直接复用。
- stage 切换后读取对应缓存；不存在时创建，不清空其他阶段缓存。
- 纯 UI 状态（展开路径、激活 Tab、弹窗搜索词）不写入优化报告文件。

### 6.2 关系归属

- 模块级关系：以 `link.source` 或 `link.target` 等于模块 ID 为准。
- package 级跨包关系：源模块 package 与目标模块 package 不同时纳入；无法识别 package 的端点归类为 `main`。
- 缺失端点保留原始 ID 并标记 `unresolved`，不丢弃关系。

## 7. 状态模型

```ts
interface InspectorUiState {
  selectedPackage: string | null
  selectedGroup: string | null
  selectedId: string | null
  expandedPackages: Set<string>
  expandedGroups: Set<string>
  modal: {
    kind: 'modules' | 'relations' | null
    relationTab: 'module' | 'package'
    query: string
    focusedRelationKey: string | null
    returnFocusSelector: string | null
  }
}
```

状态更新原则：

- Package 选择不能隐式选中任一真实模块。
- 模块选择必须同步 `selectedPackage` 和 `selectedGroup`。
- 关系选择仅高亮关系，不替换 `selectedId`；用户点击关系端点时才切换模块。

## 8. 异常与边界

| 场景 | 处理 |
| --- | --- |
| stage 没有报告 | 禁用卡片动作并展示报告不可用说明 |
| package 不存在 | 回退至未选中状态，显示空摘要 |
| 模块不存在 | 回退到所属 package 视图 |
| 模块无直接关系 | 显示 `No direct relations` |
| package 无跨包关系 | 显示 `No cross-package relations` |
| 缺失关系端点 | 显示原始 ID 与 `unresolved` 标记 |
| 超长路径 | 两行省略并提供完整 tooltip |

## 9. 测试与验证

### 9.1 单元测试

- 从原始节点和链接构建 `ModuleIndex`。
- package、聚合目录和真实模块三级结构。
- 按 stage 缓存索引。
- 模块级入站/出站关系索引。
- package 级跨包关系分组。
- 缺失端点和空关系。

### 9.2 渲染与交互测试

- 包树的三级展开、收起和搜索。
- Modules 卡打开弹窗，模块点击后更新 `selectedId` 并关闭弹窗。
- Relations 卡默认进入 Module Tab。
- Module/Package Tab 切换。
- 关系点击后图谱关系聚焦。
- `Esc`、遮罩和关闭按钮。
- 名称两行显示、溢出省略和完整 tooltip。

### 9.3 真实报告验证

使用原小程序项目生成的报告启动：

```bash
cd /Users/zerotower/Desktop/xiaoe-code/心理行业工程/wechat-app/psy-sdk-uni
npx --no-install wechat-inspector-legacy run --host 127.0.0.1 --port 4173
```

浏览器人工验证：

- 包树展开不会造成图表和依赖图布局错位。
- 模块和关系弹窗在长路径、长列表下保持可读。
- Module/Package 关系都能定位到中间依赖图。
- 控制台没有新的运行时错误。

## 10. 实施边界

变更限定在：

```text
packages/wechat-optimizer-inspector/src/
packages/wechat-optimizer-inspector/src/*.test.ts
```

不修改：

```text
wechat-app/psy-sdk-uni/
packages/wechat-optimizer/src/
```
