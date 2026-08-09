import { describe, expect, it } from 'vitest'
import { createVisualizationHtml, createVisualizationModel } from './index'

describe('createVisualizationHtml', () => {
  it('uses a grouped inspector layout instead of an unreadable full-canvas graph', () => {
    const html = createVisualizationHtml(createVisualizationModel({
      reportDir: '/tmp/report',
      after: {
        stage: 'after',
        nodes: [{
          id: 'main.js',
          normalizedId: 'main.js',
          scope: 'main',
          isEntry: true,
        }],
        links: [],
      },
    }))

    expect(html).toContain('package-tree')
    expect(html).toContain('relations-mode')
    expect(html).toContain('node-inspector')
    expect(html).toContain('graph-svg')
    expect(html).toContain('size-overview')
    expect(html).toContain('Package size impact')
    expect(html).toContain('Focused dependency path')
    expect(html).toContain('package-filter')
    expect(html).toContain('size-bar-chart')
    expect(html).toContain('size-doughnut-chart')
    expect(html).toContain('data-chart-export-open="size"')
    expect(html).toContain('data-chart-export-open="share"')
    expect(html).not.toContain('data-export-type="png"')
    expect(html).not.toContain('data-export-type="svg"')
    expect(html).toContain('<dialog id="chart-export-modal"')
    expect(html).toContain('id="chart-export-name"')
    expect(html).toContain('type="text" id="chart-export-name"')
    expect(html).toContain('File name')
    expect(html).not.toContain('<option value="size">Package size comparison</option>')
    expect(html).not.toContain('<option value="share">Package share</option>')
    expect(html).toContain('id="chart-export-type"')
    expect(html).toContain('data-chart-export-cancel')
    expect(html).toContain('data-chart-export-submit')
    expect(html).toContain('openChartExportModal')
    expect(html).toContain('submitChartExport')
    expect(html).toContain('chartExportModal.dataset.chartKey')
    expect(html).toContain('normalizeExportFilename')
    expect(html).toContain('.replace(/\\s+/g, \'-\')')
    expect(html).toContain('dialog.chart-export-modal[open]')
    expect(html).toContain('inset: auto; top: 50%; left: 50%;')
    expect(html).toContain('bundleThresholds')
    expect(html).toContain('indexAxis: \'y\'')
    expect(html).toContain('chart-scroll')
    expect(html).toContain('bar-chart-stage')
    expect(html).toContain('barThickness: 8')
    expect(html).toContain('bar-chart-legend')
    expect(html).toContain('legend: { display: false }')
    expect(html).toContain('interaction: { mode: \'index\', intersect: false }')
    expect(html).toContain('tooltip: {\n            mode: \'index\',\n            intersect: false,')
    expect(html).toContain('const getVolumeChange = item =>')
    expect(html).toContain('const arrow = change < 0 ? \'↓\' : change > 0 ? \'↑\' : \'→\'')
    expect(html).toContain('title: contexts =>')
    expect(html).toContain('titleColor: contexts =>')
    expect(html).toContain('\' \' + context.dataset.label + \': \' + formatBytes(context.raw)')
    expect(html).toContain('labelTextColor: context =>')
    expect(html).toContain('return change < 0 ? colors.green : change > 0 ? colors.red : \'#8d97a8\'')
    expect(html).toContain('beforeDatasetsDraw(chart)')
    expect(html).toContain('chart.chartArea.top - 4')
    expect(html).toContain('context.textAlign = \'center\'')
    expect(html).toContain('barHoverBand')
    expect(html).toContain('context.fillStyle = \'#ffffff12\'')
    expect(html).not.toContain('id: \'barTrack\'')
    expect(html).toContain('doughnut-legend')
    expect(html).toContain('.doughnut-canvas-wrap canvas')
    expect(html).toContain('chart-center-total')
    expect(html).toContain('data-chart-fullscreen="size"')
    expect(html).toContain('data-chart-fullscreen="share"')
    expect(html).toContain('legend: { display: false }')
    expect(html).toContain('data-panel-toggle="sidebar"')
    expect(html).toContain('data-panel-toggle="inspector"')
    expect(html).toContain('sidebar-collapsed')
    expect(html).toContain('inspector-collapsed')
    expect(html).toContain('package-count-rail')
    expect(html).toContain('inspector-count-rail')
    expect(html).toContain('inspector-summary-count')
    expect(html).toContain('.charts-grid { min-width: 0; overflow: hidden;')
    expect(html).toContain('grid-template-columns: repeat(2, minmax(0, 1fr));')
    expect(html).toContain('.graph-panel { min-width: 0; min-height: 0; overflow: hidden;')
  })

  it('ships the package, group, and module explorer contracts', () => {
    const html = createVisualizationHtml(createVisualizationModel({
      reportDir: '/tmp/report',
      final: {
        stage: 'final',
        nodes: [{
          id: 'packages/demo/src/index.ts',
          normalizedId: 'packages/demo/src/index.ts',
          scope: 'main',
          isEntry: true,
        }],
        links: [],
      },
    }))

    expect(html).toContain('tree-package-toggle')
    expect(html).toContain('tree-group-toggle')
    expect(html).toContain('data-module-id')
    expect(html).toContain('module-name-clamp')
    expect(html).toContain('tree-group-children')
    expect(html).toContain('-webkit-line-clamp: 2')
    expect(html).toContain('two-line-label')
    expect(html).toContain('data-two-line-label')
  })

  it('ships the reusable modules inspector modal contract', () => {
    const html = createVisualizationHtml(createVisualizationModel({
      reportDir: '/tmp/report',
      after: {
        stage: 'after',
        nodes: [
          {
            id: 'pages/home/index.ts',
            normalizedId: 'pages/home/index.ts',
            scope: 'main',
            isEntry: true,
          },
          {
            id: 'pages/home/components/hero.ts',
            normalizedId: 'pages/home/components/hero.ts',
            scope: 'main',
          },
        ],
        links: [{ source: 'pages/home/index.ts', target: 'pages/home/components/hero.ts' }],
      },
    }))

    expect(html).toContain('<dialog id="inspector-modal"')
    expect(html).toContain('data-modal-close')
    expect(html).toContain('data-modal-kind="modules"')
    expect(html).toContain('modal-content-scroll')
    expect(html).toContain('id="inspector-modal-search"')
    expect(html).toContain('data-module-id')
    expect(html).toContain('pages/home/index.ts')
    expect(html).toContain('pages/home/components/hero.ts')
    expect(html).toContain('state.modal')
    expect(html).toContain('explicitSelectedModuleId')
    expect(html).toContain('explicitSelectedAggregateId')
    expect(html).toContain('No modules in this package')
    expect(html).toContain('No modules match "')
    expect(html).toContain('openInspectorModal')
    expect(html).toContain('closeInspectorModal')
    expect(html).toContain('renderModulesModal')
    expect(html).toContain('inspectorModalSearch.setAttribute(\'aria-label\', \'Search modules in modal\')')
    expect(html).toContain('inspectorModalSearch.placeholder = \'Search modules...\'')
  })

  it('ships the relations inspector modal with module and package tabs', () => {
    const model = createVisualizationModel({
      reportDir: '/tmp/report',
      after: {
        stage: 'after',
        nodes: [
          {
            id: 'src/app.ts',
            normalizedId: 'src/app.ts',
            scope: 'main',
            isEntry: true,
          },
          {
            id: 'pages-client/card.ts',
            normalizedId: 'pages-client/card.ts',
            scope: 'subpackage',
            subpackageRoot: 'pages-client',
          },
        ],
        links: [{
          source: 'src/app.ts',
          target: 'pages-client/card.ts',
          type: 'runtime',
          referenceType: 'import',
          request: './card',
        }],
      },
    })
    const unresolvedRelation = {
      key: 'static:require:src/missing.ts->pages-client/card.ts:./missing',
      source: 'src/missing.ts',
      target: 'pages-client/card.ts',
      sourcePackage: 'main',
      targetPackage: 'pages-client',
      type: 'static',
      referenceType: 'require',
      request: './missing',
      unresolved: true,
    }
    const moduleIndex = model.moduleIndexes.after!
    moduleIndex.unresolvedRelations.push(unresolvedRelation)
    moduleIndex.crossPackageRelations['main->pages-client'].push(unresolvedRelation)
    const html = createVisualizationHtml(model)

    expect(html).toContain('data-modal-kind="relations"')
    expect(html).toContain('data-modal-tab="')
    expect(html).toContain('tab === \'module\' ? \'Module\' : \'Package\'')
    expect(html).toContain('state.modal.tab === \'module\'')
    expect(html).toContain('\'Package\'')
    expect(html).toContain('data-relation-key="\' + escapeHtml(relation.key)')
    expect(html).toContain('data-relation-source="\' + escapeHtml(relation.source)')
    expect(html).toContain('data-relation-target="\' + escapeHtml(relation.target)')
    expect(html).toContain('relation-source two-line-clamp')
    expect(html).toContain('relation-target two-line-clamp')
    expect(html).toContain('title="\' + escapeHtml(source) + \'"')
    expect(html).toContain('Resolved')
    expect(html).toContain('Unresolved')
    expect(html).toContain('No relations match "')
    expect(html).toContain('if (!relation || relation.unresolved)')
    expect(html).toContain('state.focusedRelationKey = relationKey')
  })

  it('keeps Package Tab cross-package-only and clears focus for unresolved rows', () => {
    const model = createVisualizationModel({
      reportDir: '/tmp/report',
      after: {
        stage: 'after',
        nodes: [
          {
            id: 'src/app.ts',
            normalizedId: 'src/app.ts',
            scope: 'main',
            isEntry: true,
          },
          {
            id: 'src/shared.ts',
            normalizedId: 'src/shared.ts',
            scope: 'main',
          },
          {
            id: 'pages-client/card.ts',
            normalizedId: 'pages-client/card.ts',
            scope: 'subpackage',
            subpackageRoot: 'pages-client',
          },
        ],
        links: [{ source: 'src/app.ts', target: 'pages-client/card.ts' }],
      },
    })
    const moduleIndex = model.moduleIndexes.after!
    const samePackageRelation = {
      key: 'static:import:src/app.ts->src/shared.ts:./shared',
      source: 'src/app.ts',
      target: 'src/shared.ts',
      sourcePackage: 'main',
      targetPackage: 'main',
      type: 'static',
      referenceType: 'import',
      request: './shared',
      unresolved: false,
    }
    const unresolvedRelation = {
      key: 'static:require:src/app.ts->missing.ts:./missing',
      source: 'src/app.ts',
      target: 'missing.ts',
      sourcePackage: 'main',
      targetPackage: 'main',
      type: 'static',
      referenceType: 'require',
      request: './missing',
      unresolved: true,
    }
    moduleIndex.outboundByModule['src/app.ts'].push(samePackageRelation, unresolvedRelation)
    moduleIndex.inboundByModule['src/shared.ts'].push(samePackageRelation)
    moduleIndex.unresolvedRelations.push(unresolvedRelation)
    const html = createVisualizationHtml(model)

    expect(moduleIndex.outboundByModule['src/app.ts']).toEqual(expect.arrayContaining([
      samePackageRelation,
      unresolvedRelation,
    ]))
    expect(html).toMatch(/relation\.sourcePackage !== relation\.targetPackage\s*&& \(relation\.sourcePackage === packageName \|\| relation\.targetPackage === packageName\)/)
    expect(html).toMatch(/if \(!relation \|\| relation\.unresolved\) \{\s*state\.focusedRelationKey = null;\s*closeInspectorModal\(\);\s*render\(\);/)
  })

  it('keeps all relations, aggregate paths, and issue names inspectable', () => {
    const longSourcePath = 'pages-client/components/very-long-name-that-must-remain-visible-in-svg-tooltip/feature-a.ts'
    const duplicateAggregatePath = 'pages-client/components/very-long-name-that-must-remain-visible-in-svg-tooltip/nested/feature-a-helper.ts'
    const longTargetPath = 'marketing/pages/another-very-long-name-that-must-remain-visible-in-reference-title/feature-b.ts'
    const packageModulePath = 'marketing/node_modules/@demo/very-long-package-name-for-all-relations/index.js'
    const model = createVisualizationModel({
      reportDir: '/tmp/report',
      after: {
        stage: 'after',
        nodes: [
          {
            id: longSourcePath,
            normalizedId: longSourcePath,
            scope: 'subpackage',
            subpackageRoot: 'pages-client',
          },
          {
            id: duplicateAggregatePath,
            normalizedId: duplicateAggregatePath,
            scope: 'subpackage',
            subpackageRoot: 'pages-client',
          },
          {
            id: longTargetPath,
            normalizedId: longTargetPath,
            scope: 'subpackage',
            subpackageRoot: 'marketing',
          },
          {
            id: packageModulePath,
            normalizedId: packageModulePath,
            packageName: '@demo/very-long-package-name-for-all-relations',
            scope: 'node-modules',
            subpackageRoot: 'marketing',
          },
        ],
        links: [
          { source: longSourcePath, target: longTargetPath },
          { source: longTargetPath, target: packageModulePath },
          { source: packageModulePath, target: duplicateAggregatePath },
        ],
      },
      decisions: [{ strategyName: 'Long strategy name', packageName: longSourcePath }],
    })
    const html = createVisualizationHtml(model)

    expect(model.crossSubpackageReferences).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: longSourcePath, target: longTargetPath }),
    ]))

    expect(html).toContain(longSourcePath)
    expect(html).toContain(duplicateAggregatePath)
    expect(html).toContain(longTargetPath)
    expect(html).toContain(packageModulePath)
    expect(html).toContain('(node.moduleLabels || [node.label]).join(\'\\n\')')
    expect(html).toContain('state.mode === \'all\'')
    expect(html).toContain('renderAllRelationsGraph(graph)')
    expect(html).toMatch(/for \(const relation of graph\.relations\)|graph\.relations\.map\(relation =>/)
    expect(html).toContain('buildFocusedGraph(graph)')
    expect(html).toContain('focused.relations.map(relation =>')
    expect(html).toContain('<title>\' + escapeHtml(moduleTitle) + \'</title>')
    expect(html).toContain('issue-reference-name two-line-clamp')
    expect(html).toContain('issue-decision-name two-line-clamp')
    expect(html).toContain('data-issue-full-title')
  })
})
