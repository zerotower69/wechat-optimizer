# @kaitow/dsh-plugin-wechat-optimizer

Read-only DSH tools for layered WeChat optimizer reports.

The Host reads canonical reports through `@kaitow/wechat-optimizer-core` or delegates bounded queries to a Bridge provider. The Client entry is browser-safe and accepts only canonical JSON and render descriptors. The plugin never scans a business project, runs a build, changes placement, or exposes mutation tools.

```ts
import { createDshHost } from '@kaitow/dsh-plugin-wechat-optimizer'

const dsh = createDshHost({ root: process.cwd() })
const summary = await dsh.call('experiment-summary')
const graph = await dsh.call('bounded-graph-query', { stage: 'after', maxNodes: 100 })
```

Available tools are `experiment-summary`, `compare-runs`, `hotspots`, `bounded-graph-query`, `trace`, `diagnostics`, and `render-graph-descriptor`. Every graph operation is bounded and returns evidence IDs, fingerprint, totals, and continuation state.

`compare-runs` compares historical builds from one project cache with `baselineRun` and `comparisonRun`. The run ids are the task ids under `node_modules/.cache/zero-wechat-optimizer/runs/`; `baselineRoot` and `comparisonRoot` remain available for comparing reports from different project roots.

Example prompt in DSH:

```text
比较当前项目最近两次构建，使用较早的 run 作为 baseline，比较新的 run 作为 comparison；
说明包体积、source/bundle/artifact 图谱覆盖率和新增 unresolved 原因，并引用 evidence。
```

## Standalone development

```sh
cd plugin/dsh-plugin-wechat-optimizer
pnpm install --ignore-workspace
pnpm build
pnpm test
```

The published package depends on `@kaitow/wechat-optimizer-core@^1.0.0-alpha.3`. When an older Core release is installed, the Host uses a compatible read-only query fallback; newer Core releases are used automatically when the layered query API is available.
