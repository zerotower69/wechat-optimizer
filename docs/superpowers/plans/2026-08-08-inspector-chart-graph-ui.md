# Inspector Chart.js 图表与依赖图导出实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 在 `@zero/wechat-optimizer-inspector` 中交付按需加载的 Chart.js 包体积柱状图与环形图，以及可全屏、可导出的 SVG 依赖图。

**架构：** 保持 `report.ts` 作为唯一报告读取层；新增纯数据转换模块供图表使用。Chart.js 通过独立浏览器 IIFE 资源按需加载，显式注册所需控制器和元素；依赖图继续由 SVG 负责布局、缩放与导出。`visualize.ts` 只组装 HTML 壳、状态与资源加载，不重新计算报告数据。

**技术栈：** TypeScript、Vitest、tsdown、Chart.js、原生 SVG/Canvas、Node `http` server。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| 修改：`packages/wechat-optimizer-inspector/package.json` | 增加 Chart.js、浏览器资源构建和图表测试命令。 |
| 创建：`packages/wechat-optimizer-inspector/tsdown.config.ts` | 分开构建 Node library/CLI 与浏览器图表 IIFE，并将 Chart.js 打进浏览器资源。 |
| 创建：`packages/wechat-optimizer-inspector/src/chart-data.ts` | 将 `PackageSizeComparison` 转为柱状图、环形图的纯数据与颜色状态。 |
| 测试：`packages/wechat-optimizer-inspector/src/chart-data.test.ts` | 断言阈值、颜色、精确体积和占比计算。 |
| 创建：`packages/wechat-optimizer-inspector/src/chart-runtime.ts` | 显式注册 Chart.js 所需模块，在浏览器中挂载/更新/销毁两张图表。 |
| 创建：`packages/wechat-optimizer-inspector/src/chart-runtime.test.ts` | mock Chart.js 模块，断言只注册所需组件与销毁语义。 |
| 修改：`packages/wechat-optimizer-inspector/src/visualize.ts` | 输出图表容器、tooltip 文案、动态加载器、静态 SVG 依赖图、全屏和导出状态。 |
| 测试：`packages/wechat-optimizer-inspector/src/visualize.test.ts` | 断言 HTML 合约、资源 URL、导出控件和 Motion 语义。 |
| 修改：`packages/wechat-optimizer-inspector/src/server.ts` | 提供浏览器 IIFE 静态资源、正确 MIME、禁止未知资源。 |
| 测试：`packages/wechat-optimizer-inspector/src/server.test.ts` | 断言 HTML、图表资源、`HEAD`、未知资源和方法限制。 |
| 修改：`packages/wechat-optimizer-inspector/README.md` | 添加图表、全屏和导出使用说明。 |

本计划不包含 git commit 步骤：当前工作区尚有未跟踪初始化文件，且用户未请求提交。

### 任务 1：建立图表数据与颜色语义

**文件：**
- 创建：`packages/wechat-optimizer-inspector/src/chart-data.ts`
- 测试：`packages/wechat-optimizer-inspector/src/chart-data.test.ts`

- [ ] **步骤 1：编写失败的阈值与颜色测试**

```ts
import { describe, expect, it } from 'vitest'
import { createPackageSizeChartData } from './chart-data'

describe('createPackageSizeChartData', () => {
  it('marks a before package above two mebibytes as over-limit red', () => {
    const result = createPackageSizeChartData({
      baselineTotalSize: 3_000_000,
      optimizedTotalSize: 2_000_000,
      totalDelta: -1_000_000,
      baselineFileCount: 10,
      optimizedFileCount: 8,
      packages: [{ root: 'main', baselineSize: 2_097_153, optimizedSize: 1_500_000, delta: -597_153, baselineFileCount: 6, optimizedFileCount: 4 }],
    })

    expect(result.rows[0]).toMatchObject({
      packageName: 'main',
      beforeColor: 'red',
      afterColor: 'green',
      beforeBytes: 2_097_153,
      afterBytes: 1_500_000,
    })
  })

  it('marks an after package that did not decrease as yellow', () => {
    const result = createPackageSizeChartData({
      baselineTotalSize: 100,
      optimizedTotalSize: 120,
      totalDelta: 20,
      baselineFileCount: 1,
      optimizedFileCount: 1,
      packages: [{ root: 'pages-client', baselineSize: 40, optimizedSize: 60, delta: 20, baselineFileCount: 1, optimizedFileCount: 1 }],
    })

    expect(result.rows[0].afterColor).toBe('yellow')
  })
})
```

- [ ] **步骤 2：运行测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/chart-data.test.ts
```

预期：FAIL，报错找不到 `./chart-data` 或 `createPackageSizeChartData`。

- [ ] **步骤 3：实现最小纯数据转换模块**

```ts
import type { PackageSizeComparison } from './report'

export const TWO_MEBIBYTES = 2 * 1024 * 1024

export type PackageChartColor = 'blue' | 'red' | 'green' | 'yellow'

export interface PackageSizeChartRow {
  packageName: string
  beforeBytes: number
  afterBytes: number
  deltaBytes: number
  beforeColor: Extract<PackageChartColor, 'blue' | 'red'>
  afterColor: Extract<PackageChartColor, 'green' | 'yellow'>
}

export function createPackageSizeChartData(comparison: PackageSizeComparison) {
  const rows = comparison.packages.map(item => ({
    packageName: item.root,
    beforeBytes: item.baselineSize,
    afterBytes: item.optimizedSize,
    deltaBytes: item.delta,
    beforeColor: item.baselineSize > TWO_MEBIBYTES ? 'red' : 'blue',
    afterColor: item.optimizedSize < item.baselineSize ? 'green' : 'yellow',
  }))
  return { rows, axisMaximum: Math.max(TWO_MEBIBYTES, ...rows.flatMap(row => [row.beforeBytes, row.afterBytes])) }
}
```

补充两个测试：空 package 列表的 `axisMaximum` 等于 `TWO_MEBIBYTES`；相等体积的 after 颜色为黄色。

- [ ] **步骤 4：运行图表数据测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/chart-data.test.ts
```

预期：PASS，四个用例全部通过。

### 任务 2：构建按需加载的 Chart.js 浏览器资源

**文件：**
- 修改：`packages/wechat-optimizer-inspector/package.json`
- 创建：`packages/wechat-optimizer-inspector/tsdown.config.ts`
- 创建：`packages/wechat-optimizer-inspector/src/chart-runtime.ts`
- 测试：`packages/wechat-optimizer-inspector/src/chart-runtime.test.ts`

- [ ] **步骤 1：编写失败的 Chart.js 注册测试**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'

const register = vi.fn()
vi.mock('chart.js', () => ({
  Chart: { register },
  ArcElement: 'ArcElement',
  BarController: 'BarController',
  BarElement: 'BarElement',
  CategoryScale: 'CategoryScale',
  DoughnutController: 'DoughnutController',
  Legend: 'Legend',
  LinearScale: 'LinearScale',
  Tooltip: 'Tooltip',
}))

describe('registerInspectorCharts', () => {
  beforeEach(() => register.mockClear())

  it('registers only bar and doughnut chart components', async () => {
    const { registerInspectorCharts } = await import('./chart-runtime')
    registerInspectorCharts()
    expect(register).toHaveBeenCalledWith(
      'ArcElement', 'BarController', 'BarElement', 'CategoryScale',
      'DoughnutController', 'Legend', 'LinearScale', 'Tooltip',
    )
  })
})
```

- [ ] **步骤 2：运行测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/chart-runtime.test.ts
```

预期：FAIL，报错找不到 `chart-runtime`。

- [ ] **步骤 3：安装依赖并实现显式注册运行时**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector add chart.js
```

实现：

```ts
import {
  ArcElement, BarController, BarElement, CategoryScale, Chart,
  DoughnutController, Legend, LinearScale, Tooltip,
} from 'chart.js'

let registered = false

export function registerInspectorCharts() {
  if (registered) return
  Chart.register(ArcElement, BarController, BarElement, CategoryScale, DoughnutController, Legend, LinearScale, Tooltip)
  registered = true
}
```

在同一模块增加 `mountPackageSizeChart`、`mountSizeShareChart`、`destroyInspectorCharts`；每个挂载函数在复用同一 canvas 时先更新已有实例，canvas 被替换时先调用旧实例 `destroy()`。

- [ ] **步骤 4：配置浏览器 IIFE 构建**

创建 `tsdown.config.ts`，保留 Node ESM/CJS/DTS library 构建，并新增如下浏览器资源构建：

```ts
{
  entry: ['src/chart-runtime.ts'],
  format: ['iife'],
  platform: 'browser',
  outDir: 'dist/assets',
  minify: true,
  dts: false,
  treeshake: true,
}
```

将浏览器入口暴露为 `window.ZeroUniappInspectorCharts`，只导出 `mountPackageSizeChart`、`mountSizeShareChart` 与 `destroyInspectorCharts`。`package.json` 的 `build` 改为使用该配置；`files` 增加 `dist/assets`。

- [ ] **步骤 5：运行模块和构建验证**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/chart-runtime.test.ts
pnpm --filter @zero/wechat-optimizer-inspector build
test -f packages/wechat-optimizer-inspector/dist/assets/chart-runtime.iife.js
```

预期：测试 PASS；浏览器 IIFE 存在，且其输出中不包含 `chart.js/auto`。

### 任务 3：以 TDD 更新图表容器、tooltip 与 Motion 状态

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.test.ts`

- [ ] **步骤 1：扩展失败的 HTML 合约测试**

```ts
expect(html).toContain('data-chart="package-size"')
expect(html).toContain('data-chart="size-share"')
expect(html).toContain('0.5 M')
expect(html).toContain('1 M')
expect(html).toContain('1.5 M')
expect(html).toContain('2 M')
expect(html).toContain('Motion on')
expect(html).toContain('Export PNG')
expect(html).toContain('Export SVG')
expect(html).toContain('/assets/chart-runtime.iife.js')
```

- [ ] **步骤 2：运行可视化测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/visualize.test.ts
```

预期：FAIL，缺少新的 chart/export contract 文本。

- [ ] **步骤 3：实现图表容器和惰性加载器**

在 `createVisualizationHtml` 中添加：

```html
<section class="analysis-card" data-chart="package-size">
  <div class="chart-card-header"><strong>Package size impact</strong><button data-export="package-size">Export</button></div>
  <div class="chart-scale" aria-label="Package size thresholds"><span>0.5 M</span><span>1 M</span><span>1.5 M</span><span>2 M</span></div>
  <canvas id="package-size-chart"></canvas>
</section>
```

并在内联状态脚本中实现：

```js
let chartRuntimePromise
function loadChartRuntime() {
  if (window.ZeroUniappInspectorCharts) return Promise.resolve(window.ZeroUniappInspectorCharts)
  if (chartRuntimePromise) return chartRuntimePromise
  chartRuntimePromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = '/assets/chart-runtime.iife.js'
    script.onload = () => resolve(window.ZeroUniappInspectorCharts)
    script.onerror = () => reject(new Error('Unable to load chart runtime'))
    document.head.append(script)
  })
  return chartRuntimePromise
}
```

仅在用户进入 `Compare`/`Overview` 或图表区首次可见时调用。加载失败时显示现有静态数据表，不影响 `Explore` 与依赖图。

`Motion off` 必须传入 `animation: false`；关闭时销毁图表重建为静态最终状态，不能暂停已有动画。

- [ ] **步骤 4：运行可视化测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/visualize.test.ts
```

预期：PASS；原有三栏布局断言仍通过。

### 任务 4：实现 SVG 依赖图全屏、静态连线与导出

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/visualize.ts`
- 修改：`packages/wechat-optimizer-inspector/src/visualize.test.ts`

- [ ] **步骤 1：编写失败的依赖图交互合约测试**

```ts
expect(html).toContain('id="graph-fullscreen"')
expect(html).toContain('data-action="open-graph-fullscreen"')
expect(html).toContain('data-action="export-graph-png"')
expect(html).toContain('data-action="export-graph-svg"')
expect(html).toContain('class="relation-edge static"')
expect(html).toContain('class="relation-edge motion"')
```

- [ ] **步骤 2：运行测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/visualize.test.ts
```

预期：FAIL，缺少全屏与导出 DOM contract。

- [ ] **步骤 3：实现静态边、独立动效层和全屏对话框**

每条关系输出两层路径：

```ts
const edge = `<path class="relation-edge static" d="${path}" />`
const motion = state.motion ? `<path class="relation-edge motion" d="${path}" />` : ''
```

新增全屏容器 `#graph-fullscreen`，打开时将同一份 SVG graph model 复制到全屏 viewport；不要重新读取报告。实现 `pointerdown/pointermove/pointerup` 平移与 `wheel` 缩放，缩放范围固定为 `0.5` 至 `2.5`。

- [ ] **步骤 4：实现独立导出格式**

为两个 Chart.js 图表只提供 `PNG` 和 `SVG`；依赖图提供 `PNG`、`SVG`、`JSON`。

```js
const exportName = `dependency-graph-${selectedPackage}-${stage}`
downloadBlob(`${exportName}.svg`, new Blob([svgMarkup], { type: 'image/svg+xml' }))
```

PNG 导出必须克隆当前 SVG、内联计算后的样式、等待图片加载完毕后绘制到 canvas。导出过程不得包含 tooltip、按钮、侧栏或 active hover 状态。

- [ ] **步骤 5：运行可视化测试确认通过**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/visualize.test.ts
```

预期：PASS；静态边与动效层同时存在于 Motion on HTML，关闭 Motion 时仅移除 motion class/path。

### 任务 5：提供资源路由与端到端 HTTP 测试

**文件：**
- 修改：`packages/wechat-optimizer-inspector/src/server.ts`
- 修改：`packages/wechat-optimizer-inspector/src/server.test.ts`

- [ ] **步骤 1：编写失败的静态资源 HTTP 测试**

```ts
const chartResponse = await fetch(`${server.url}assets/chart-runtime.iife.js`)
expect(chartResponse.status).toBe(200)
expect(chartResponse.headers.get('content-type')).toContain('text/javascript')
expect(await chartResponse.text()).toContain('ZeroUniappInspectorCharts')

const headResponse = await fetch(`${server.url}assets/chart-runtime.iife.js`, { method: 'HEAD' })
expect(headResponse.status).toBe(200)
expect(await headResponse.text()).toBe('')
```

- [ ] **步骤 2：运行 server 测试确认失败**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test -- src/server.test.ts
```

预期：FAIL，当前 server 对 `/assets/*` 返回 404。

- [ ] **步骤 3：实现白名单静态资源响应**

在 `server.ts` 增加固定资产表：

```ts
const assets = new Map([
  ['/assets/chart-runtime.iife.js', { filename: 'chart-runtime.iife.js', contentType: 'text/javascript; charset=utf-8' }],
])
```

仅允许资产表中的路径；从已发布的 `dist/assets` 读取文件。资源不存在时返回 `500` 并包含资产名，未知路径保持 `404`，非 `GET/HEAD` 保持 `405`。

- [ ] **步骤 4：运行 server 测试和 package build**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector build
pnpm --filter @zero/wechat-optimizer-inspector test -- src/server.test.ts
```

预期：PASS；首页、浏览器 IIFE、`HEAD`、404、405 均符合预期。

### 任务 6：补齐使用说明并执行完整验证

**文件：**
- 修改：`packages/wechat-optimizer-inspector/README.md`

- [ ] **步骤 1：更新 README 的功能与导出说明**

增加以下说明：

```md
### 图表与导出

- `Compare` / `Overview` 首次打开时才加载 Chart.js。
- 包体积柱状图与占比环形图可导出 PNG 或 SVG。
- 依赖图支持全屏、PNG、SVG 和 JSON 导出。
- `Motion off` 隐藏所有动态层，保留静态图表与依赖边。
```

- [ ] **步骤 2：运行完整测试、类型检查和构建**

运行：

```bash
pnpm --filter @zero/wechat-optimizer-inspector test
pnpm --dir . typecheck:inspector
pnpm --filter @zero/wechat-optimizer-inspector build
```

预期：三条命令均以退出码 `0` 完成。

- [ ] **步骤 3：浏览器人工验收**

运行：

```bash
wechat-inspector-legacy run --port 4173
```

验证：首次 `Explore` 不请求 `/assets/chart-runtime.iife.js`；进入 `Compare` 后只请求一次；柱图具有四条阈值线和精确 tooltip；环图动画结束后占比正确；关闭 Motion 后没有图表/连线动态层；全屏依赖图可平移缩放；PNG/SVG/JSON 文件可打开。
