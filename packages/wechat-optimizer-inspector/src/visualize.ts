import type { VisualizationModel } from './report'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { createVisualizationModel, loadOptimizerReports } from './report'

const require = createRequire(import.meta.url)

function loadChartJsBrowserSource() {
  const chartEntry = require.resolve('chart.js')
  return fs.readFileSync(path.join(path.dirname(chartEntry), 'chart.umd.js'), 'utf8')
}

function createChartRuntimeSource() {
  return `
    (() => {
      const chartModel = window.__ZERO_INSPECTOR_MODEL__;
      const comparison = chartModel && chartModel.sizeComparison;
      if (!comparison || !window.Chart) return;
      const chartData = comparison.packages || [];
      let activeFilter = 'all';
      const getVisibleData = () => chartData.filter(item => activeFilter === 'all' || (activeFilter === 'main' ? item.root === 'main' : item.root !== 'main'));
      const chartInstances = new Map();
      const limitBytes = 2 * 1024 * 1024;
      const colors = { blue: '#7aa2f7', red: '#f7768e', green: '#42b883', yellow: '#e8a85c' };
      const formatBytes = value => {
        if (!Number.isFinite(value) || value <= 0) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB'];
        let size = value;
        let unit = 0;
        while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
        return (size >= 10 || unit === 0 ? size.toFixed(0) : size.toFixed(2)) + ' ' + units[unit];
      };
      const getVolumeChange = item => {
        if (!item || !Number.isFinite(item.baselineSize) || item.baselineSize <= 0 || !Number.isFinite(item.optimizedSize)) return null;
        return ((item.optimizedSize - item.baselineSize) / item.baselineSize) * 100;
      };
      const chartOptions = {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 700, easing: 'easeOutQuart' },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false, labels: { color: '#aeb7c5', boxWidth: 8, usePointStyle: true, padding: 8, font: { size: 9 } } },
          tooltip: {
            mode: 'index',
            intersect: false,
            callbacks: {
              title: contexts => {
                const context = contexts[0];
                const item = context ? getVisibleData()[context.dataIndex] : null;
                if (!context || !item) return context?.label || '';
                const change = getVolumeChange(item) ?? 0;
                const arrow = change < 0 ? '↓' : change > 0 ? '↑' : '→';
                return context.label + ' ' + arrow + ' ' + Math.abs(change).toFixed(1) + '%';
              },
              titleColor: contexts => {
                const context = contexts[0];
                const item = context ? getVisibleData()[context.dataIndex] : null;
                const change = getVolumeChange(item) ?? 0;
                return change < 0 ? colors.green : change > 0 ? colors.red : '#8d97a8';
              },
              label: context => ' ' + context.dataset.label + ': ' + formatBytes(context.raw),
              labelTextColor: context => {
                if (context.dataset.label !== 'After') return '#e7eaf0';
                const volumeChange = getVolumeChange(getVisibleData()[context.dataIndex]);
                const change = volumeChange ?? 0;
                return change < 0 ? colors.green : change > 0 ? colors.red : '#8d97a8';
              },
              afterLabel: context => {
                const item = getVisibleData()[context.dataIndex];
                return item ? ' Files: ' + (context.dataset.label === 'Before' ? item.baselineFileCount : item.optimizedFileCount) : '';
              }
            }
          }
        },
        scales: {
          x: { beginAtZero: true, suggestedMax: Math.max(limitBytes, ...getVisibleData().flatMap(item => [item.baselineSize, item.optimizedSize])), ticks: { color: '#8d97a8', callback: value => formatBytes(Number(value)), font: { size: 10 } }, grid: { color: '#2b3342', borderDash: [4, 4] } },
          y: { ticks: { color: '#c4cfdb', autoSkip: false, font: { size: 10 } }, grid: { display: false } }
        }
      };
      const thresholdPlugin = {
        id: 'bundleThresholds',
        beforeDatasetsDraw(chart) {
          const scale = chart.scales.x;
          if (!scale) return;
          const context = chart.ctx;
          context.save();
          [0.5, 1, 1.5, 2].forEach(megabytes => {
            const value = megabytes * 1024 * 1024;
            const x = scale.getPixelForValue(value);
            if (x < chart.chartArea.left || x > chart.chartArea.right) return;
            context.strokeStyle = megabytes === 2 ? '#f7768e99' : '#65748a99';
            context.setLineDash([5, 5]);
            context.beginPath();
            context.moveTo(x, chart.chartArea.top);
            context.lineTo(x, chart.chartArea.bottom);
            context.stroke();
            context.setLineDash([]);
            context.fillStyle = '#8d97a8';
            context.font = '9px sans-serif';
            context.textAlign = 'center';
            context.fillText(megabytes + ' M', x, chart.chartArea.top - 4);
          });
          context.restore();
        }
      };
      const barHoverBandPlugin = {
        id: 'barHoverBand',
        beforeDatasetsDraw(chart) {
          const activeIndexes = [...new Set((chart.getActiveElements?.() || []).map(element => element.index))];
          if (activeIndexes.length === 0) return;
          const scale = chart.scales.y;
          if (!scale) return;
          const context = chart.ctx;
          context.save();
          context.fillStyle = '#ffffff12';
          activeIndexes.forEach(index => {
            const y = scale.getPixelForValue(index);
            context.fillRect(chart.chartArea.left, y - 14, chart.chartArea.right - chart.chartArea.left, 28);
          });
          context.restore();
        }
      };
      const createBarChart = () => {
        const canvas = document.querySelector('#size-bar-chart');
        if (!canvas) return;
        chartInstances.get('size')?.destroy();
        const visible = getVisibleData();
        const stage = document.querySelector('#bar-chart-stage');
        if (stage) stage.style.height = Math.max(176, visible.length * 28 + 40) + 'px';
        const chart = new Chart(canvas, {
          type: 'bar',
          data: {
            labels: visible.map(item => item.root),
            datasets: [
              { label: 'Before', data: visible.map(item => item.baselineSize), backgroundColor: visible.map(item => item.baselineSize > limitBytes ? colors.red : colors.blue), borderRadius: 4, borderSkipped: false, barThickness: 8, maxBarThickness: 8 },
              { label: 'After', data: visible.map(item => item.optimizedSize), backgroundColor: visible.map(item => item.optimizedSize < item.baselineSize ? colors.green : colors.yellow), borderRadius: 4, borderSkipped: false, barThickness: 8, maxBarThickness: 8 }
            ]
          },
          options: { ...chartOptions, indexAxis: 'y', layout: { padding: { top: 14, right: 8, bottom: 2, left: 0 } } },
          plugins: [barHoverBandPlugin, thresholdPlugin]
        });
        chartInstances.set('size', chart);
      };
      const createDoughnutChart = stage => {
        const canvas = document.querySelector('#size-doughnut-chart');
        if (!canvas) return;
        chartInstances.get('share')?.destroy();
        const visible = getVisibleData();
        const values = visible.map(item => stage === 'before' ? item.baselineSize : item.optimizedSize);
        const chart = new Chart(canvas, {
          type: 'doughnut',
          data: { labels: visible.map(item => item.root), datasets: [{ label: stage === 'before' ? 'Before' : 'After', data: values, backgroundColor: ['#7aa2f7', '#42b883', '#e8a85c', '#bb9af7', '#f7768e', '#73daca', '#ff9e64', '#7dcfff'], borderColor: '#151922', borderWidth: 2, hoverOffset: 6 }] },
          options: { ...chartOptions, cutout: '68%', scales: undefined, plugins: { ...chartOptions.plugins, legend: { display: false }, tooltip: { callbacks: { label: context => ' ' + context.label + ': ' + formatBytes(context.raw) } } } }
        });
        chartInstances.set('share', chart);
        const total = values.reduce((sum, value) => sum + value, 0);
        const totalNode = document.querySelector('#doughnut-total');
        if (totalNode) totalNode.textContent = formatBytes(total);
        document.querySelector('#doughnut-stage').textContent = stage === 'before' ? 'Before' : 'After';
        const legend = document.querySelector('#doughnut-legend');
        if (legend) legend.innerHTML = visible.map((item, index) => '<div class="doughnut-legend-item"><i style="background:' + ['#7aa2f7', '#42b883', '#e8a85c', '#bb9af7', '#f7768e', '#73daca', '#ff9e64', '#7dcfff'][index % 8] + '"></i><span title="' + item.root + '">' + item.root + '</span><strong>' + formatBytes(values[index]) + '</strong></div>').join('');
      };
      const download = (blob, filename) => { const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 0); };
      const exportPng = (key, filename) => { const chart = chartInstances.get(key); if (!chart) return; chart.canvas.toBlob(blob => blob && download(blob, filename), 'image/png'); };
      const escapeSvg = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character] || character);
      const exportBarSvg = () => {
        const width = 1180;
        const height = Math.max(420, 150 + chartData.length * 28);
        const left = 220;
        const right = 80;
        const top = 62;
        const bottom = 40;
        const plotWidth = width - left - right;
        const plotHeight = height - top - bottom;
        const maximum = Math.max(limitBytes, ...chartData.flatMap(item => [item.baselineSize, item.optimizedSize]));
        const x = value => left + (value / maximum) * plotWidth;
        const rows = chartData.map((item, index) => {
          const y = top + index * (plotHeight / Math.max(1, chartData.length));
          const rowHeight = Math.min(20, plotHeight / Math.max(1, chartData.length) - 5);
          const beforeWidth = (item.baselineSize / maximum) * plotWidth;
          const afterWidth = (item.optimizedSize / maximum) * plotWidth;
          const beforeColor = item.baselineSize > limitBytes ? colors.red : colors.blue;
          const afterColor = item.optimizedSize < item.baselineSize ? colors.green : colors.yellow;
          return '<text x="' + (left - 10) + '" y="' + (y + rowHeight + 1) + '" text-anchor="end" fill="#aeb7c5" font-family="sans-serif" font-size="12">' + escapeSvg(item.root) + '</text><rect x="' + left + '" y="' + y + '" width="' + beforeWidth + '" height="' + rowHeight / 2 + '" rx="3" fill="' + beforeColor + '"/><rect x="' + left + '" y="' + (y + rowHeight / 2 + 3) + '" width="' + afterWidth + '" height="' + rowHeight / 2 + '" rx="3" fill="' + afterColor + '"/><text x="' + Math.min(width - right, left + Math.max(beforeWidth, afterWidth) + 8) + '" y="' + (y + rowHeight) + '" fill="#8d97a8" font-family="sans-serif" font-size="11">' + escapeSvg(formatBytes(item.baselineSize)) + ' → ' + escapeSvg(formatBytes(item.optimizedSize)) + '</text>';
        }).join('');
        const grid = [0.5, 1, 1.5, 2].map(megabytes => {
          const position = x(megabytes * 1024 * 1024);
          return '<line x1="' + position + '" y1="' + top + '" x2="' + position + '" y2="' + (height - bottom) + '" stroke="' + (megabytes === 2 ? '#f7768e99' : '#65748a99') + '" stroke-dasharray="5 5"/><text x="' + (position + 4) + '" y="' + (top - 10) + '" fill="#8d97a8" font-family="sans-serif" font-size="11">' + megabytes + ' M</text>';
        }).join('');
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '"><rect width="100%" height="100%" fill="#151922"/><text x="24" y="30" fill="#e7eaf0" font-family="sans-serif" font-size="18" font-weight="700">Package size comparison</text><text x="24" y="48" fill="#8d97a8" font-family="sans-serif" font-size="11">Blue/red = before · green/yellow = after</text>' + grid + rows + '</svg>';
      };
      const exportDoughnutSvg = () => {
        const width = 760;
        const height = 420;
        const centerX = 220;
        const centerY = 220;
        const radius = 130;
        const innerRadius = 84;
        const stage = document.querySelector('#doughnut-stage').textContent === 'Before' ? 'before' : 'after';
        const values = chartData.map(item => stage === 'before' ? item.baselineSize : item.optimizedSize);
        const total = values.reduce((sum, value) => sum + value, 0) || 1;
        let angle = -Math.PI / 2;
        const arcs = values.map((value, index) => {
          const next = angle + (value / total) * Math.PI * 2;
          const largeArc = next - angle > Math.PI ? 1 : 0;
          const startX = centerX + Math.cos(angle) * radius;
          const startY = centerY + Math.sin(angle) * radius;
          const endX = centerX + Math.cos(next) * radius;
          const endY = centerY + Math.sin(next) * radius;
          const innerEndX = centerX + Math.cos(next) * innerRadius;
          const innerEndY = centerY + Math.sin(next) * innerRadius;
          const innerStartX = centerX + Math.cos(angle) * innerRadius;
          const innerStartY = centerY + Math.sin(angle) * innerRadius;
          const path = 'M ' + startX + ' ' + startY + ' A ' + radius + ' ' + radius + ' 0 ' + largeArc + ' 1 ' + endX + ' ' + endY + ' L ' + innerEndX + ' ' + innerEndY + ' A ' + innerRadius + ' ' + innerRadius + ' 0 ' + largeArc + ' 0 ' + innerStartX + ' ' + innerStartY + ' Z';
          angle = next;
          return '<path d="' + path + '" fill="' + ['#7aa2f7', '#42b883', '#e8a85c', '#bb9af7', '#f7768e', '#73daca', '#ff9e64', '#7dcfff'][index % 8] + '" stroke="#151922" stroke-width="2"><title>' + escapeSvg(chartData[index].root) + ': ' + escapeSvg(formatBytes(value)) + '</title></path>';
        }).join('');
        const legend = chartData.map((item, index) => '<rect x="430" y="' + (76 + index * 30) + '" width="10" height="10" rx="2" fill="' + ['#7aa2f7', '#42b883', '#e8a85c', '#bb9af7', '#f7768e', '#73daca', '#ff9e64', '#7dcfff'][index % 8] + '"/><text x="448" y="' + (86 + index * 30) + '" fill="#aeb7c5" font-family="sans-serif" font-size="12">' + escapeSvg(item.root) + ' · ' + escapeSvg(formatBytes(values[index])) + '</text>').join('');
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '"><rect width="100%" height="100%" fill="#151922"/><text x="24" y="30" fill="#e7eaf0" font-family="sans-serif" font-size="18" font-weight="700">Package share · ' + stage + '</text><text x="24" y="52" fill="#8d97a8" font-family="sans-serif" font-size="11">Total: ' + escapeSvg(formatBytes(total)) + '</text>' + arcs + '<text x="' + centerX + '" y="' + (centerY - 2) + '" text-anchor="middle" fill="#e7eaf0" font-family="sans-serif" font-size="18" font-weight="700">' + escapeSvg(formatBytes(total)) + '</text><text x="' + centerX + '" y="' + (centerY + 18) + '" text-anchor="middle" fill="#8d97a8" font-family="sans-serif" font-size="11">' + stage + '</text>' + legend + '</svg>';
      };
      const exportSvg = (key, filename) => download(new Blob([key === 'size' ? exportBarSvg() : exportDoughnutSvg()], { type: 'image/svg+xml' }), filename);
      const normalizeExportFilename = (value, fallback, extension) => {
        const name = String(value || '').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\\s+/g, '-').replace(new RegExp('\\.' + extension + '$', 'i'), '').replace(/^-+|-+$/g, '');
        return (name || fallback) + '.' + extension;
      };
      const chartExportModal = document.querySelector('#chart-export-modal');
      const chartExportName = document.querySelector('#chart-export-name');
      const chartExportType = document.querySelector('#chart-export-type');
      const closeChartExportModal = () => { if (chartExportModal?.open) chartExportModal.close(); };
      const openChartExportModal = key => {
        if (!chartExportModal || !chartExportName || !chartExportType) return;
        const chartKey = key === 'share' ? 'share' : 'size';
        const chartLabel = chartKey === 'share' ? 'Package share' : 'Package size comparison';
        chartExportModal.dataset.chartKey = chartKey;
        chartExportName.value = chartKey === 'share' ? 'package-share' : 'package-size-comparison';
        chartExportType.value = 'png';
        document.querySelector('#chart-export-modal-title').textContent = 'Export ' + chartLabel;
        document.querySelector('#chart-export-modal-subtitle').textContent = 'Set a file name and export format.';
        if (typeof chartExportModal.showModal === 'function') chartExportModal.showModal();
        else chartExportModal.setAttribute('open', '');
        chartExportName.focus();
      };
      const submitChartExport = () => {
        const key = chartExportModal?.dataset.chartKey;
        const type = chartExportType?.value;
        if (!key || !type) return;
        const fallback = key === 'share' ? 'package-share' : 'package-size-comparison';
        const filename = normalizeExportFilename(chartExportName?.value, fallback, type);
        if (type === 'png') exportPng(key, filename);
        if (type === 'svg') exportSvg(key, filename);
        closeChartExportModal();
      };
      document.querySelectorAll('[data-chart-export-open]').forEach(button => button.addEventListener('click', () => openChartExportModal(button.dataset.chartExportOpen)));
      chartExportModal?.addEventListener('click', event => { if (event.target === chartExportModal || event.target.closest('[data-chart-export-cancel]')) closeChartExportModal(); });
      chartExportModal?.addEventListener('cancel', event => { event.preventDefault(); closeChartExportModal(); });
      chartExportModal?.querySelector('[data-chart-export-submit]')?.addEventListener('click', submitChartExport);
      document.querySelectorAll('[data-chart-fullscreen]').forEach(button => button.addEventListener('click', async () => {
        const card = button.closest('.chart-card');
        if (!card) return;
        try {
          if (document.fullscreenElement === card) await document.exitFullscreen?.();
          else await card.requestFullscreen?.();
        } catch (error) {
          console.warn('[wechat-inspector-legacy] Unable to toggle chart fullscreen', error);
        }
      }));
      document.addEventListener('fullscreenchange', () => { chartInstances.forEach(chart => chart.resize()); });
      document.querySelectorAll('[data-doughnut-stage]').forEach(button => button.addEventListener('click', () => { document.querySelectorAll('[data-doughnut-stage]').forEach(item => item.classList.toggle('active', item === button)); createDoughnutChart(button.dataset.doughnutStage); }));
      window.addEventListener('zero-inspector-chart-filter', event => { activeFilter = event.detail || 'all'; createBarChart(); createDoughnutChart(document.querySelector('#doughnut-stage').textContent === 'Before' ? 'before' : 'after'); });
      createBarChart();
      createDoughnutChart('after');
    })();
  `
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&#39;',
  })[character] ?? character)
}

export function createVisualizationHtml(model: VisualizationModel) {
  const serializedModel = JSON.stringify(model).replace(/</g, '\\u003c')
  const chartJsSource = loadChartJsBrowserSource()
  const chartRuntimeSource = createChartRuntimeSource()
  const title = escapeHtml('uni-app Bundle Optimizer Inspector')
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    :root {
      color-scheme: dark;
      font-family: Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #0f1117;
      color: #e7eaf0;
      --bg: #0f1117;
      --panel: #151922;
      --panel-raised: #1b202b;
      --panel-hover: #232a38;
      --border: #2b3342;
      --border-strong: #3b4659;
      --text: #e7eaf0;
      --muted: #8d97a8;
      --subtle: #5d687a;
      --green: #42b883;
      --blue: #7aa2f7;
      --orange: #e8a85c;
      --red: #f7768e;
    }
    * { box-sizing: border-box; }
    html, body { width: 100%; height: 100%; }
    body { margin: 0; min-width: 0; overflow: hidden; background: var(--bg); }
    button, input, select { font: inherit; }
    button { color: inherit; }
    .app-shell { height: 100vh; display: grid; grid-template-rows: 58px minmax(0, 1fr) 28px; }
    .topbar { display: flex; align-items: center; gap: 16px; padding: 0 18px; border-bottom: 1px solid var(--border); background: #12151d; }
    .brand { display: flex; align-items: center; gap: 10px; min-width: 220px; }
    .brand-mark { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 5px; background: var(--green); color: #082317; font-size: 16px; font-weight: 800; }
    .brand-title { font-size: 14px; font-weight: 700; letter-spacing: .01em; }
    .brand-subtitle { margin-top: 2px; color: var(--muted); font-size: 11px; }
    .topbar-control { display: flex; align-items: center; gap: 8px; }
    .control-label { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .08em; }
    select, input { height: 32px; color: var(--text); border: 1px solid var(--border); border-radius: 6px; background: var(--panel-raised); outline: none; }
    select { min-width: 100px; padding: 0 9px; }
    input { width: min(340px, 28vw); padding: 0 11px; }
    select:focus, input:focus { border-color: var(--blue); box-shadow: 0 0 0 2px #7aa2f733; }
    .topbar-spacer { flex: 1; }
    .mode-toggle { display: inline-flex; padding: 2px; border: 1px solid var(--border); border-radius: 7px; background: #10131a; }
    .mode-toggle button { height: 27px; padding: 0 10px; border: 0; border-radius: 5px; background: transparent; color: var(--muted); cursor: pointer; font-size: 11px; }
    .mode-toggle button.active { background: var(--green); color: #07130e; font-weight: 700; }
    .motion-toggle { display: inline-flex; align-items: center; gap: 7px; padding: 4px 6px 4px 9px; border: 1px solid var(--border); border-radius: 6px; color: #c7d2df; font-size: 10px; }
    .motion-toggle button { width: 29px; height: 16px; padding: 2px; border: 0; border-radius: 99px; background: #2c9b68; cursor: pointer; }
    .motion-toggle button i { display: block; width: 12px; height: 12px; margin-left: 11px; border-radius: 50%; background: #fff; transition: margin .2s ease; }
    .motion-toggle button[aria-pressed="false"] { background: #3b4659; }
    .motion-toggle button[aria-pressed="false"] i { margin-left: 0; }
    .workspace { --sidebar-width: 218px; --inspector-width: 280px; min-height: 0; display: grid; grid-template-columns: var(--sidebar-width) minmax(520px, 1fr) var(--inspector-width); transition: grid-template-columns .22s ease; }
    .workspace.sidebar-collapsed { --sidebar-width: 42px; }
    .workspace.inspector-collapsed { --inspector-width: 42px; }
    .sidebar, .inspector { min-height: 0; overflow: auto; background: var(--panel); }
    .sidebar { border-right: 1px solid var(--border); }
    .inspector { border-left: 1px solid var(--border); }
    .panel-heading { display: flex; align-items: center; justify-content: space-between; padding: 17px 15px 11px; }
    .panel-heading-main { min-width: 0; display: flex; align-items: center; gap: 8px; }
    .panel-collapse-button { width: 22px; height: 22px; flex: 0 0 auto; padding: 0; border: 1px solid var(--border); border-radius: 5px; background: var(--panel-raised); color: var(--muted); cursor: pointer; font-size: 13px; line-height: 20px; }
    .panel-collapse-button:hover { border-color: var(--green); color: var(--text); }
    .panel-title { color: var(--text); font-size: 12px; font-weight: 700; letter-spacing: .03em; }
    .panel-count { color: var(--subtle); font-size: 11px; }
    .panel-rail { display: none; }
    .sidebar.collapsed, .inspector.collapsed { overflow: hidden; }
    .sidebar.collapsed > :not(.panel-rail), .inspector.collapsed > :not(.panel-rail) { display: none; }
    .sidebar.collapsed .panel-rail, .inspector.collapsed .panel-rail { display: flex; }
    .panel-rail { height: 100%; align-items: center; flex-direction: column; gap: 11px; padding-top: 12px; }
    .panel-rail-label { color: var(--muted); font-size: 10px; writing-mode: vertical-rl; letter-spacing: .08em; }
    .panel-rail .panel-count { color: var(--text); font-size: 10px; font-variant-numeric: tabular-nums; }
    .tree { padding: 0 9px 18px; }
    .package-filter-wrap { padding: 0 12px 9px; }
    .package-filter-wrap input { width: 100%; height: 32px; }
    .tree-package { margin: 8px 0; }
    .tree-row { display: flex; align-items: stretch; gap: 2px; }
    .tree-toggle { width: 24px; flex: 0 0 auto; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--muted); cursor: pointer; font-size: 14px; }
    .tree-toggle:hover { background: var(--panel-hover); color: var(--text); }
    .tree-package-select, .tree-group-select, .tree-item { min-width: 0; flex: 1; display: flex; align-items: center; gap: 7px; padding: 7px 8px; border: 0; border-radius: 6px; background: transparent; color: #b8c0ce; text-align: left; cursor: pointer; font-size: 12px; }
    .tree-package-select { color: var(--text); font-weight: 700; }
    .tree-group { margin: 3px 0 3px 12px; }
    .tree-group-children { margin: 2px 0 5px 15px; padding-left: 7px; border-left: 1px solid var(--border); }
    .tree-group-select { color: #c5cedb; font-size: 11px; }
    .tree-package-select:hover, .tree-package-select.active, .tree-group-select:hover, .tree-group-select.active, .tree-item:hover, .tree-item.active { background: var(--panel-hover); color: var(--text); }
    .tree-package-select.active, .tree-group-select.active, .tree-item.active { box-shadow: inset 2px 0 var(--green); }
    .tree-item-icon { width: 6px; height: 6px; border-radius: 50%; background: var(--orange); flex: 0 0 auto; }
    .tree-item.source .tree-item-icon { background: var(--blue); }
    .tree-group-select .tree-item-icon { border-radius: 2px; background: var(--green); }
    .tree-item-label { min-width: 0; flex: 1; }
    .tree-item-count { color: var(--subtle); font-size: 10px; }
    .module-name-clamp, .two-line-clamp { min-width: 0; display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; text-overflow: ellipsis; word-break: break-word; line-height: 1.35; }
    .graph-panel { min-width: 0; min-height: 0; overflow: hidden; display: grid; grid-template-rows: 54px auto auto minmax(0, 1fr); background: #131923; }
    .graph-toolbar { display: flex; align-items: center; gap: 12px; padding: 0 16px; border-bottom: 1px solid var(--border); }
    .graph-title { font-size: 12px; font-weight: 700; }
    .graph-hint { color: var(--muted); font-size: 11px; }
    .size-overview { min-height: 0; padding: 12px 14px 9px; border-bottom: 0; background: #151c26; }
    .size-overview-header { display: flex; align-items: center; gap: 10px; margin-bottom: 0; }
    .size-overview-title { color: var(--text); font-size: 12px; font-weight: 700; }
    .size-overview-subtitle { color: var(--muted); font-size: 10px; }
    .size-overview-filters { display: flex; gap: 5px; margin-left: auto; }
    .size-overview-filter { padding: 5px 9px; border: 1px solid var(--border); border-radius: 5px; background: #10151c; color: var(--muted); cursor: pointer; font-size: 10px; }
    .size-overview-filter.active, .size-overview-filter:hover { border-color: #35775a; background: #193727; color: #a9e7c7; }
    .help { display: inline-grid; place-items: center; width: 13px; height: 13px; border: 1px solid #506174; border-radius: 50%; color: #bbcad9; font-size: 8px; cursor: help; vertical-align: 1px; }
    .size-overview-metrics { display: grid; grid-template-columns: repeat(5, minmax(90px, 1fr)); gap: 7px; }
    .size-metric { min-width: 0; padding: 7px 9px; border: 1px solid var(--border); border-radius: 6px; background: var(--panel-raised); }
    .size-metric-label { display: block; color: var(--muted); font-size: 9px; text-transform: uppercase; letter-spacing: .06em; }
    .size-metric-value { display: block; margin-top: 3px; color: var(--text); font-size: 13px; font-weight: 700; }
    .size-metric-value.good { color: var(--green); }
    .size-metric-value.bad { color: var(--red); }
    .size-comparison-list { display: none; }
    .size-row { display: grid; grid-template-columns: minmax(125px, 1.1fr) minmax(130px, 2fr) minmax(105px, .9fr) 72px; align-items: center; gap: 9px; min-height: 24px; color: #bfc7d4; font-size: 10px; }
    .size-row-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .size-bars { display: grid; gap: 3px; }
    .size-bar-track { height: 5px; border-radius: 3px; background: #252d3a; overflow: hidden; }
    .size-bar { height: 100%; border-radius: inherit; }
    .size-bar.before { background: #6f7b8e; }
    .size-bar.after { background: var(--green); }
    .size-values { color: var(--muted); text-align: right; white-space: nowrap; }
    .size-delta { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .size-delta.good { color: var(--green); }
    .size-delta.bad { color: var(--red); }
    .size-empty { padding: 3px 0; color: var(--muted); font-size: 10px; }
    .graph-viewport { min-height: 0; overflow: auto; background-color: #111923; background-image: linear-gradient(#22303d 1px, transparent 1px), linear-gradient(90deg, #22303d 1px, transparent 1px); background-size: 24px 24px; }
    .graph-section-heading { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 8px; border-bottom: 1px solid #2b3a4a; background: #151f2b; }
    .graph-section-heading strong { font-size: 12px; }
    .graph-section-heading span { display: block; margin-top: 3px; color: var(--muted); font-size: 10px; }
    .graph-actions { display: flex; gap: 6px; }
    .graph-actions button { padding: 5px 9px; border: 1px solid #316b50; border-radius: 5px; background: #152b21; color: #a9e7c7; cursor: pointer; font-size: 10px; }
    .graph-canvas { min-width: 100%; min-height: calc(100% - 54px); padding: 16px 22px 22px; }
    .graph-svg { display: block; min-width: 760px; }
    .lane { fill: #151b25; stroke: #283140; stroke-width: 1; }
    .lane-header { fill: #1a212d; }
    .lane-title { fill: #bfc7d4; font-size: 12px; font-weight: 700; }
    .lane-meta { fill: #6f7b8e; font-size: 10px; }
    .relation { fill: none; stroke: #71859a; stroke-width: 1.5; stroke-opacity: .7; }
    .relation.focused { stroke: var(--green); stroke-width: 2.2; stroke-opacity: 1; filter: url(#edge-glow); }
    .relation-flow { fill: none; stroke: #8df0bf; stroke-width: 1.4; stroke-dasharray: 8 12; stroke-linecap: round; animation: dependency-flow 1.45s linear infinite; }
    .motion-off .relation-flow { display: none; }
    @keyframes dependency-flow { to { stroke-dashoffset: -40; } }
    .relation-label { fill: #8490a2; font-size: 10px; }
    .graph-node { cursor: pointer; }
    .graph-node rect { fill: #172331; stroke: #455a70; stroke-width: 1.2; transition: fill .15s, stroke .15s, opacity .15s; }
    .graph-node:hover rect, .graph-node.selected rect { fill: #1b2d3d; stroke: var(--green); stroke-width: 1.6; }
    .graph-node.selected rect { filter: url(#node-glow); }
    .graph-node.relation-focused rect { stroke: #a9e7c7; stroke-width: 2; filter: url(#node-glow); }
    .graph-node.dim { opacity: .35; }
    .graph-node text { pointer-events: none; }
    .node-label { fill: #e7eaf0; font-size: 12px; font-weight: 650; }
    .node-meta { fill: #96a6b8; font-size: 10px; }
    .node-dot.main { fill: var(--blue); }
    .node-dot.subpackage { fill: var(--green); }
    .node-dot.node-modules { fill: var(--orange); }
    .empty-graph { fill: #7c8798; font-size: 13px; }
    .inspector-section { padding: 0 15px 17px; border-bottom: 1px solid var(--border); }
    .inspector-section + .inspector-section { padding-top: 17px; }
    .selected-name { margin: 3px 0 8px; color: var(--text); font-size: 14px; font-weight: 700; }
    .selected-kind { color: var(--green); font-size: 11px; }
    .detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-top: 12px; }
    .detail-card { padding: 9px; border: 1px solid var(--border); border-radius: 6px; background: var(--panel-raised); }
    .detail-card-button { width: 100%; color: inherit; text-align: left; cursor: pointer; }
    .detail-card-button:hover, .detail-card-button:focus-visible { border-color: var(--green); background: var(--panel-hover); outline: none; }
    .detail-card-label { display: block; color: var(--muted); font-size: 10px; }
    .detail-card-value { display: block; margin-top: 4px; color: var(--text); font-size: 14px; font-weight: 700; }
    .detail-list { margin: 8px 0 0; padding: 0; list-style: none; }
    .detail-list li { padding: 6px 0; border-bottom: 1px solid #252c39; color: #aeb7c5; font-size: 11px; line-height: 1.45; word-break: break-word; }
    .detail-list li:last-child { border-bottom: 0; }
    .detail-list .empty { color: var(--subtle); }
    .issue { padding: 7px 0; border-bottom: 1px solid #252c39; color: #aeb7c5; font-size: 11px; line-height: 1.4; }
    .issue strong { color: var(--orange); font-weight: 600; }
    .issue-kind, .issue-reference-name, .issue-decision-name { display: block; }
    .issue-reference-name, .issue-decision-name { margin-top: 3px; }
    dialog.inspector-modal { width: min(720px, calc(100vw - 32px)); max-width: 720px; height: min(620px, calc(100vh - 32px)); max-height: 620px; padding: 0; border: 1px solid var(--border-strong); border-radius: 10px; background: var(--panel); color: var(--text); box-shadow: 0 24px 80px #00000088; }
    dialog.inspector-modal::backdrop { background: #06080dcc; backdrop-filter: blur(2px); }
    .modal-shell { display: grid; grid-template-rows: auto auto auto minmax(0, 1fr); height: 100%; min-height: 0; }
    .modal-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 18px 20px 14px; border-bottom: 1px solid var(--border); }
    .modal-title { min-width: 0; max-width: 80%; margin: 0; color: var(--text); font-size: 16px; font-weight: 700; line-height: 1.35; }
    .modal-subtitle { max-width: 100%; margin: 5px 0 0; color: var(--muted); font-size: 11px; line-height: 1.45; }
    .modal-close { flex: 0 0 auto; padding: 5px 9px; border: 1px solid var(--border); border-radius: 5px; background: var(--panel-raised); color: var(--muted); cursor: pointer; font-size: 11px; }
    .modal-close:hover, .modal-close:focus-visible { border-color: var(--green); color: var(--text); outline: none; }
    .modal-tabs { display: flex; gap: 6px; min-height: 0; padding: 10px 20px 0; }
    .modal-tabs[hidden] { display: none; }
    .modal-tab { padding: 6px 10px; border: 1px solid var(--border); border-radius: 5px; background: var(--panel-raised); color: var(--muted); cursor: pointer; font-size: 11px; }
    .modal-tab.active, .modal-tab:hover, .modal-tab:focus-visible { border-color: #35775a; background: #193727; color: #a9e7c7; outline: none; }
    .modal-toolbar { display: flex; align-items: center; gap: 10px; padding: 12px 20px; }
    .modal-toolbar input { width: 100%; }
    .modal-content-scroll { min-height: 0; overflow-y: auto; padding: 0 20px 20px; }
    .modal-package { padding-top: 4px; }
    .modal-package + .modal-package { margin-top: 18px; }
    .modal-group-title { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 0 6px; border-bottom: 1px solid var(--border); color: var(--green); font-size: 11px; font-weight: 700; }
    .modal-group-count { color: var(--subtle); font-weight: 400; }
    .modal-module-list { display: grid; gap: 6px; padding-top: 7px; }
    .modal-module { display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--panel-raised); color: var(--text); text-align: left; cursor: pointer; }
    .modal-module:hover, .modal-module:focus-visible { border-color: var(--green); background: var(--panel-hover); outline: none; }
    .modal-module-name { min-width: 0; flex: 1; font-size: 11px; }
    .modal-module-count { flex: 0 0 auto; color: var(--muted); font-size: 10px; }
    .modal-relation-list { display: grid; gap: 7px; padding-top: 4px; }
    .modal-relation { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 8px; width: 100%; padding: 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--panel-raised); color: var(--text); text-align: left; cursor: pointer; }
    .modal-relation:hover, .modal-relation:focus-visible { border-color: var(--green); background: var(--panel-hover); outline: none; }
    .relation-endpoint { min-width: 0; }
    .relation-endpoint-label { display: block; color: var(--muted); font-size: 9px; text-transform: uppercase; letter-spacing: .05em; }
    .relation-source, .relation-target { display: block; margin-top: 3px; color: var(--text); font-size: 11px; }
    .relation-arrow { align-self: center; color: var(--green); font-size: 12px; }
    .relation-meta { grid-column: 1 / -1; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; color: var(--muted); font-size: 10px; }
    .relation-status { padding: 2px 5px; border-radius: 4px; background: #243348; color: #b9c9df; }
    .relation-status.unresolved { background: #493127; color: #ffc895; }
    .modal-empty { padding: 28px 4px; color: var(--muted); font-size: 12px; line-height: 1.6; text-align: center; }
    .statusbar { display: flex; align-items: center; gap: 16px; padding: 0 14px; border-top: 1px solid var(--border); background: #0d1016; color: var(--muted); font-size: 10px; }
    .status-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--green); }
    .status-path { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .legend { display: flex; gap: 10px; flex-wrap: wrap; color: var(--muted); font-size: 10px; }
    .legend-item { display: inline-flex; align-items: center; gap: 5px; }
    .legend-dot { width: 7px; height: 7px; border-radius: 50%; }
    .charts-grid { min-width: 0; overflow: hidden; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; padding: 0 14px 12px; border-bottom: 1px solid var(--border); background: #151c26; }
    .chart-card { min-width: 0; height: 252px; overflow: hidden; border: 1px solid #2a3544; border-radius: 7px; background: #19222d; padding: 10px; }
    .chart-card-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
    .chart-card-title { font-size: 12px; font-weight: 700; }
    .chart-card-subtitle { color: var(--muted); font-size: 10px; }
    .chart-actions { display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex-wrap: wrap; }
    .chart-actions button { padding: 4px 7px; border: 1px solid var(--border); border-radius: 5px; background: var(--panel-raised); color: var(--muted); cursor: pointer; font-size: 10px; }
    .chart-actions button:hover, .chart-actions button.active { border-color: var(--green); color: var(--text); }
    dialog.chart-export-modal { inset: auto; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(420px, calc(100vw - 32px)); height: auto; max-height: calc(100vh - 32px); margin: 0; }
    dialog.chart-export-modal[open] { display: block; }
    .chart-export-modal .modal-shell { display: block; height: auto; min-height: 0; }
    .chart-export-form { display: grid; gap: 16px; padding: 20px; }
    .chart-export-field { display: grid; gap: 7px; }
    .chart-export-field label { color: var(--muted); font-size: 11px; }
    .chart-export-field input, .chart-export-field select { width: 100%; }
    .chart-export-actions { display: flex; justify-content: flex-end; gap: 8px; padding-top: 4px; }
    .chart-export-actions button { padding: 7px 12px; border: 1px solid var(--border); border-radius: 5px; background: var(--panel-raised); color: var(--muted); cursor: pointer; font-size: 11px; }
    .chart-export-actions button:hover, .chart-export-actions button:focus-visible { border-color: var(--green); color: var(--text); outline: none; }
    .chart-export-actions button.primary { border-color: #316b50; background: #193727; color: #a9e7c7; }
    .bar-chart-legend { display: flex; align-items: center; gap: 12px; margin: 0 0 6px; color: var(--muted); font-size: 9px; line-height: 1; }
    .bar-chart-legend-item { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
    .bar-chart-legend-dot { width: 8px; height: 8px; border-radius: 50%; }
    .bar-chart-legend-dot.before { background: var(--blue); }
    .bar-chart-legend-dot.after { background: var(--green); }
    .bar-chart-legend-dot.threshold { width: 10px; height: 0; border-top: 1px dashed var(--red); border-radius: 0; }
    .chart-canvas-wrap { position: relative; height: 160px; overflow: hidden; }
    .chart-canvas-wrap.chart-scroll { overflow-x: hidden; overflow-y: auto; }
    .bar-chart-stage { min-width: 0; min-height: 176px; }
    .bar-chart-stage canvas { width: 100% !important; }
    .chart-canvas-wrap.doughnut { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; height: 160px; overflow: hidden; }
    .doughnut-canvas-wrap { position: relative; min-width: 0; height: 160px; }
    .doughnut-canvas-wrap canvas { width: 100% !important; height: 100% !important; }
    .doughnut-legend { min-width: 0; max-height: 148px; overflow-y: auto; padding: 4px 2px; }
    .doughnut-legend-item { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; align-items: center; gap: 5px; min-height: 24px; color: #aeb7c5; font-size: 9px; }
    .doughnut-legend-item i { width: 8px; height: 8px; border-radius: 2px; }
    .doughnut-legend-item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .doughnut-legend-item strong { color: #d7e1ed; font-size: 9px; font-weight: 600; }
    .chart-center-total { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); pointer-events: none; text-align: center; }
    .chart-center-total strong { display: block; color: var(--text); font-size: 16px; }
    .chart-center-total span { color: var(--muted); font-size: 10px; }
    .chart-card:fullscreen { width: 100vw; height: 100vh; padding: 24px; background: #151922; }
    .chart-card:fullscreen .chart-canvas-wrap { height: calc(100vh - 112px); }
    .chart-card:fullscreen .bar-chart-stage { height: calc(100vh - 100px) !important; }
    .chart-card:fullscreen .chart-canvas-wrap.doughnut { height: calc(100vh - 100px); }
    .chart-card:fullscreen .doughnut-canvas-wrap { height: calc(100vh - 112px); }
    .chart-card:fullscreen .doughnut-legend { max-height: calc(100vh - 142px); }
    @media (max-width: 1100px) { .charts-grid { grid-template-columns: 1fr; } }
    @media (max-width: 1000px) {
      .topbar { gap: 10px; padding: 0 10px; }
      .brand { min-width: 205px; }
      .brand-subtitle, .control-label { display: none; }
      input { width: 210px; }
      .workspace { grid-template-columns: 205px minmax(350px, 1fr) 270px; }
    }
  </style>
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">⌘</span>
        <div><div class="brand-title">Bundle Optimizer Inspector</div><div class="brand-subtitle">uni-app dependency workspace</div></div>
      </div>
      <div class="topbar-control"><span class="control-label">Stage</span><select id="stage" aria-label="Stage"><option value="before">before</option><option value="plan">plan</option><option value="after">after</option></select></div>
      <div class="topbar-control"><span class="control-label">Search</span><input id="search" aria-label="Search module or package" placeholder="Search module or package"></div>
      <div class="topbar-spacer"></div>
      <div class="mode-toggle" id="relations-mode" aria-label="Relations mode"><button type="button" data-mode="focus" class="active">Focus relations</button><button type="button" data-mode="all">All relations</button></div>
      <div class="motion-toggle"><span>Motion on</span><button type="button" id="motion-toggle" aria-pressed="true"><i></i></button></div>
    </header>
    <main class="workspace">
      <aside class="sidebar">
        <div class="panel-rail" aria-label="Collapsed package explorer"><button type="button" class="panel-collapse-button" data-panel-toggle="sidebar" aria-expanded="false" title="Expand package explorer">›</button><span class="panel-rail-label">Packages</span><span class="panel-count" id="package-count-rail"></span></div>
        <div class="panel-heading"><div class="panel-heading-main"><button type="button" class="panel-collapse-button" data-panel-toggle="sidebar" aria-expanded="true" title="Collapse package explorer">‹</button><span class="panel-title">Package explorer</span></div><span class="panel-count" id="package-count"></span></div>
        <div class="package-filter-wrap"><input id="package-filter" aria-label="Filter packages" placeholder="Filter packages..."></div>
        <div class="tree" id="package-tree"></div>
      </aside>
      <section class="graph-panel">
        <div class="graph-toolbar"><span class="graph-title" id="graph-title">Dependency map</span><span class="graph-hint">Selected subpackage · bundle impact and local dependency path</span></div>
        <section class="size-overview" id="size-overview"><span class="size-overview-title">Package size impact</span></section>
        <section class="charts-grid" aria-label="Package size charts">
          <article class="chart-card">
            <div class="chart-card-header"><div><div class="chart-card-title">Before → After</div><div class="chart-card-subtitle">Blue: normal · red: over 2 MiB · green: reduced · yellow: increased</div></div><div class="chart-actions"><button type="button" data-chart-fullscreen="size">Fullscreen</button><button type="button" data-chart-export-open="size">Export</button></div></div>
            <div class="bar-chart-legend" aria-label="Bar chart legend"><span class="bar-chart-legend-item"><i class="bar-chart-legend-dot before"></i>Before</span><span class="bar-chart-legend-item"><i class="bar-chart-legend-dot after"></i>After</span><span class="bar-chart-legend-item"><i class="bar-chart-legend-dot threshold"></i>2 MiB limit</span></div><div class="chart-canvas-wrap chart-scroll"><div class="bar-chart-stage" id="bar-chart-stage"><canvas id="size-bar-chart" aria-label="Package size comparison chart"></canvas></div></div>
          </article>
          <article class="chart-card">
            <div class="chart-card-header"><div><div class="chart-card-title">Package share</div><div class="chart-card-subtitle">Distribution of total bundle size</div></div><div class="chart-actions"><button type="button" class="active" data-doughnut-stage="after">After</button><button type="button" data-doughnut-stage="before">Before</button><button type="button" data-chart-fullscreen="share">Fullscreen</button><button type="button" data-chart-export-open="share">Export</button></div></div>
            <div class="chart-canvas-wrap doughnut"><div class="doughnut-canvas-wrap"><canvas id="size-doughnut-chart" aria-label="Package share chart"></canvas><div class="chart-center-total"><strong id="doughnut-total">-</strong><span id="doughnut-stage">After</span></div></div><div class="doughnut-legend" id="doughnut-legend" aria-label="Package share legend"></div></div>
          </article>
        </section>
        <div class="graph-viewport"><div class="graph-section-heading"><div><strong>Focused dependency path</strong><span>Readable local path with visible placement edges.</span></div><div class="graph-actions"><button type="button" id="graph-fullscreen">Fullscreen</button><button type="button" id="graph-export">Export graph</button></div></div><div class="graph-canvas" id="graph-canvas"></div></div>
      </section>
      <aside class="inspector" id="node-inspector">
        <div class="panel-rail" aria-label="Collapsed inspector"><button type="button" class="panel-collapse-button" data-panel-toggle="inspector" aria-expanded="false" title="Expand inspector">‹</button><span class="panel-rail-label">Inspector</span><span class="panel-count" id="inspector-count-rail"></span></div>
        <div class="panel-heading inspector-heading"><div class="panel-heading-main"><button type="button" class="panel-collapse-button" data-panel-toggle="inspector" aria-expanded="true" title="Collapse inspector">›</button><span class="panel-title">Inspector</span></div><span class="panel-count" id="inspector-summary-count"></span></div>
        <section class="inspector-section" id="selection-panel"></section>
        <section class="inspector-section"><div class="panel-heading" style="padding:0 0 5px"><div class="panel-heading-main"><span class="panel-title">Cross-subpackage references</span></div><span class="panel-count" id="reference-count"></span></div><div id="reference-list"></div></section>
        <section class="inspector-section"><div class="panel-heading" style="padding:0 0 5px"><div class="panel-heading-main"><span class="panel-title">Strategy decisions</span></div><span class="panel-count" id="decision-count"></span></div><div id="decision-list"></div></section>
      </aside>
    </main>
    <footer class="statusbar"><span class="status-dot"></span><span>Local report</span><span class="status-path" id="report-dir"></span><span id="artifact-summary"></span><div class="legend"><span class="legend-item"><i class="legend-dot" style="background:#7aa2f7"></i>main</span><span class="legend-item"><i class="legend-dot" style="background:#42b883"></i>subpackage</span><span class="legend-item"><i class="legend-dot" style="background:#e8a85c"></i>node_modules</span></div></footer>
  </div>
  <dialog id="inspector-modal" class="inspector-modal" aria-labelledby="inspector-modal-title">
    <div class="modal-shell">
      <header class="modal-header">
        <div><h2 class="modal-title" id="inspector-modal-title">Modules</h2><p class="modal-subtitle" id="inspector-modal-subtitle"></p></div>
        <button type="button" class="modal-close" data-modal-close>Close</button>
      </header>
      <div class="modal-tabs" id="inspector-modal-tabs" hidden></div>
      <div class="modal-toolbar">
        <input id="inspector-modal-search" aria-label="Search modules in modal" placeholder="Search modules...">
      </div>
      <div class="modal-content-scroll" id="inspector-modal-content"></div>
    </div>
  </dialog>
  <dialog id="chart-export-modal" class="inspector-modal chart-export-modal" aria-labelledby="chart-export-modal-title">
    <div class="modal-shell">
      <header class="modal-header">
        <div><h2 class="modal-title" id="chart-export-modal-title">Export chart</h2><p class="modal-subtitle" id="chart-export-modal-subtitle">Set a file name and export format.</p></div>
        <button type="button" class="modal-close" data-chart-export-cancel>Close</button>
      </header>
      <div class="chart-export-form">
        <div class="chart-export-field"><label for="chart-export-name">File name</label><input type="text" id="chart-export-name" autocomplete="off" spellcheck="false" aria-label="Export file name"></div>
        <div class="chart-export-field"><label for="chart-export-type">Format</label><select id="chart-export-type"><option value="png">PNG</option><option value="svg">SVG</option></select></div>
        <div class="chart-export-actions"><button type="button" data-chart-export-cancel>Cancel</button><button type="button" class="primary" data-chart-export-submit>Export</button></div>
      </div>
    </div>
  </dialog>
  <script>window.__ZERO_INSPECTOR_MODEL__ = ${serializedModel};</script>
  <script>${chartJsSource}</script>
  <script>${chartRuntimeSource}</script>
  <script>
    const model = ${serializedModel};
    const stageSelect = document.querySelector('#stage');
    const searchInput = document.querySelector('#search');
    const packageFilterInput = document.querySelector('#package-filter');
    const packageTree = document.querySelector('#package-tree');
    const graphCanvas = document.querySelector('#graph-canvas');
    const sizeOverview = document.querySelector('#size-overview');
    const selectionPanel = document.querySelector('#selection-panel');
    const referenceList = document.querySelector('#reference-list');
    const decisionList = document.querySelector('#decision-list');
    const workspace = document.querySelector('.workspace');
    const sidebar = document.querySelector('.sidebar');
    const inspector = document.querySelector('#node-inspector');
    const inspectorModal = document.querySelector('#inspector-modal');
    const inspectorModalSearch = document.querySelector('#inspector-modal-search');
    const inspectorModalContent = document.querySelector('#inspector-modal-content');
    const state = { selectedId: null, selectedModuleId: null, selectedPackage: null, selectedGroup: null, expandedPackages: new Set(), expandedGroups: new Set(), focusedRelationKey: null, mode: 'focus', packageQuery: '', modal: { kind: null, tab: 'module', query: '', returnFocusSelector: '', packageName: null } };
    const scopeColors = { main: '#7aa2f7', subpackage: '#42b883', 'node-modules': '#e8a85c' };
    const emptySummary = { nodes: 0, links: 0, packages: 0, subpackages: 0, duplicatePackages: 0 };
    const emptyModuleIndex = { packages: {}, modulesById: {}, inboundByModule: {}, outboundByModule: {}, crossPackageRelations: {}, unresolvedRelations: [] };

    function escapeHtml(value) {
      return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] || character);
    }
    function formatBytes(value) {
      if (!Number.isFinite(value)) return '—';
      if (value < 1024) return value + ' B';
      if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
      return (value / (1024 * 1024)).toFixed(2) + ' MB';
    }
    function currentStage() {
      return model.stages[stageSelect.value] || { stage: stageSelect.value, nodes: [], links: [], diagnostics: [], summary: emptySummary };
    }
    function currentModuleIndex() {
      return (model.moduleIndexes && model.moduleIndexes[stageSelect.value]) || emptyModuleIndex;
    }
    function groupKey(node) { return node.subpackage || 'main'; }
    function sourceBucket(node) {
      const group = groupKey(node);
      const normalized = String(node.label || node.id || '').replace(/\\\\/g, '/').replace(/\\?.*$/, '');
      const relative = normalized.startsWith(group + '/') ? normalized.slice(group.length + 1) : normalized;
      const parts = relative.split('/').filter(Boolean);
      if (parts[0] === 'src') parts.shift();
      if (parts.length === 0) return 'application entry';
      if (parts.length === 1) return parts[0];
      return parts.slice(0, 2).join('/');
    }
    function aggregateKey(node) {
      const group = groupKey(node);
      if (node.packageName) return 'package:' + group + ':' + node.packageName;
      if (node.isEntry) return 'entry:' + group + ':' + node.id;
      return 'source:' + group + ':' + sourceBucket(node);
    }
    function aggregateLabel(node) {
      if (node.packageName) return node.packageName;
      if (node.isEntry) return node.label.split('/').pop();
      return sourceBucket(node);
    }
    function moduleMatches(node, query) {
      if (!query) return true;
      const haystack = [node.label, node.packageName, node.subpackage, node.scope].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(query);
    }
    function relationKeyForLink(link) {
      return (link.type || 'static') + ':' + (link.referenceType || 'unknown') + ':' + link.source + '->' + link.target + ':' + (link.request || '');
    }
    function buildGraph(stage) {
      const query = searchInput.value.trim().toLowerCase();
      const explicitSelectedModuleId = state.selectedModuleId;
      const aggregateMap = new Map();
      const moduleToAggregate = new Map();
      for (const node of stage.nodes || []) {
        const key = aggregateKey(node);
        moduleToAggregate.set(node.id, key);
        const aggregate = aggregateMap.get(key) || { id: key, label: aggregateLabel(node), group: groupKey(node), packageName: node.packageName, scope: node.packageName ? 'node-modules' : (groupKey(node) === 'main' ? 'main' : 'subpackage'), count: 0, matched: false, moduleLabels: [] };
        aggregate.count += 1;
        aggregate.matched = aggregate.matched || moduleMatches(node, query);
        aggregate.moduleLabels.push(node.label || node.id);
        aggregateMap.set(key, aggregate);
      }
      const explicitSelectedAggregateId = explicitSelectedModuleId
        ? moduleToAggregate.get(explicitSelectedModuleId)
        : null;
      const nodes = [...aggregateMap.values()].filter(node => node.matched || node.id === explicitSelectedAggregateId);
      const visibleIds = new Set(nodes.map(node => node.id));
      const relationMap = new Map();
      for (const link of stage.links || []) {
        const source = moduleToAggregate.get(link.source);
        const target = moduleToAggregate.get(link.target);
        if (!source || !target || source === target || !visibleIds.has(source) || !visibleIds.has(target)) continue;
        const key = source + '→' + target;
        const relation = relationMap.get(key) || { source, target, count: 0, types: new Set(), keys: [] };
        relation.count += 1;
        relation.keys.push(relationKeyForLink(link));
        if (link.referenceType || link.type) relation.types.add(link.referenceType || link.type);
        relationMap.set(key, relation);
      }
      return { nodes, relations: [...relationMap.values()] };
    }
    function pickDefaultNode(graph) {
      return graph.nodes.find(node => node.group === 'pages-client' && node.scope === 'subpackage')
        || graph.nodes.find(node => node.scope === 'subpackage')
        || graph.nodes.find(node => node.scope === 'node-modules')
        || graph.nodes[0];
    }
    function buildFocusedGraph(graph) {
      const selectedModule = state.selectedModuleId ? currentModuleIndex().modulesById[state.selectedModuleId] : null;
      const explicitSelectedAggregateId = selectedModule ? aggregateKey(selectedModule) : null;
      if (explicitSelectedAggregateId) state.selectedId = explicitSelectedAggregateId;
      else if (state.selectedId && !graph.nodes.some(node => node.id === state.selectedId)) state.selectedId = null;
      if (!state.selectedId) state.selectedId = pickDefaultNode(graph)?.id || null;
      const selected = graph.nodes.find(node => node.id === state.selectedId);
      if (!selected) return { selected: null, nodes: [], relations: [] };
      const inbound = graph.relations.filter(relation => relation.target === selected.id).slice(0, 5);
      const outbound = graph.relations.filter(relation => relation.source === selected.id).slice(0, 5);
      const relationMap = new Map([...inbound, ...outbound].map(relation => [relation.source + '→' + relation.target, relation]));
      const relatedIds = new Set([selected.id, ...[...relationMap.values()].flatMap(relation => [relation.source, relation.target])]);
      const nodes = graph.nodes.filter(node => relatedIds.has(node.id));
      return { selected, nodes, relations: [...relationMap.values()] };
    }
    function buildFocusedLayout(focusGraph) {
      const selected = focusGraph.selected;
      const inboundIds = new Set(focusGraph.relations.filter(relation => relation.target === selected.id).map(relation => relation.source));
      const outboundIds = new Set(focusGraph.relations.filter(relation => relation.source === selected.id).map(relation => relation.target));
      const columns = [
        focusGraph.nodes.filter(node => inboundIds.has(node.id) && node.id !== selected.id),
        [selected],
        focusGraph.nodes.filter(node => outboundIds.has(node.id) && node.id !== selected.id),
      ];
      const width = 980;
      const nodeWidth = 218;
      const nodeHeight = 68;
      const columnX = [92, (width - nodeWidth) / 2, width - nodeWidth - 92];
      const maxColumn = Math.max(1, ...columns.map(column => column.length));
      const height = Math.max(360, 110 + maxColumn * 92);
      const positions = new Map();
      columns.forEach((column, columnIndex) => {
        const spacing = 92;
        const startY = Math.max(58, (height - column.length * spacing) / 2);
        column.forEach((node, index) => positions.set(node.id, { x: columnX[columnIndex], y: startY + index * spacing, width: nodeWidth, height: nodeHeight }));
      });
      return { width, height, positions };
    }
    function pathForFocusedRelation(source, target) {
      const startX = source.x + source.width;
      const endX = target.x;
      const startY = source.y + source.height / 2;
      const endY = target.y + target.height / 2;
      const control = Math.max(70, Math.abs(endX - startX) * .42);
      return 'M ' + startX + ' ' + startY + ' C ' + (startX + control) + ' ' + startY + ', ' + (endX - control) + ' ' + endY + ', ' + endX + ' ' + endY;
    }
    function splitGraphLabelSegment(value, maxLength) {
      if (value.length <= maxLength) return [value, ''];
      const boundaries = [' ', '/', '-', '_', '.'];
      const boundary = Math.max(...boundaries.map(character => value.lastIndexOf(character, maxLength)));
      const splitAt = boundary > Math.floor(maxLength * .55) ? boundary + 1 : maxLength;
      return [value.slice(0, splitAt).trimEnd(), value.slice(splitAt).trimStart()];
    }
    function splitGraphLabel(value) {
      const text = String(value || 'module');
      const first = splitGraphLabelSegment(text, 28);
      if (!first[1]) return [first[0]];
      const second = splitGraphLabelSegment(first[1], 28);
      return [first[0], second[1] ? second[0].trimEnd() + '…' : second[0]];
    }
    function renderGraphNode(node, position, selectedId, focusedNodeIds = new Set()) {
      const labelLines = splitGraphLabel(node.label);
      const label = labelLines.map((line, index) => '<tspan x="31" dy="' + (index === 0 ? 0 : 14) + '">' + escapeHtml(line) + '</tspan>').join('');
      const meta = node.group + ' · ' + node.count + ' modules';
      const moduleTitle = (node.moduleLabels || [node.label]).join('\\n');
      return '<g class="graph-node ' + (node.id === selectedId ? 'selected ' : '') + (focusedNodeIds.has(node.id) ? 'relation-focused' : '') + '" data-node-id="' + escapeHtml(node.id) + '" transform="translate(' + position.x + ',' + position.y + ')"><title>' + escapeHtml(moduleTitle) + '</title><rect width="' + position.width + '" height="' + position.height + '" rx="8"></rect><circle class="node-dot ' + node.scope + '" cx="17" cy="25" r="5"></circle><text class="node-label two-line-label" data-two-line-label="true" x="31" y="22">' + label + '</text><text class="node-meta" x="31" y="55">' + escapeHtml(meta) + '</text></g>';
    }
    function graphDefs() {
      return '<defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 Z" fill="#72dca4"></path></marker><filter id="edge-glow"><feGaussianBlur stdDeviation="2" result="blur"></feGaussianBlur><feMerge><feMergeNode in="blur"></feMergeNode><feMergeNode in="SourceGraphic"></feMergeNode></feMerge></filter><filter id="node-glow"><feDropShadow dx="0" dy="0" stdDeviation="3" flood-color="#42b883" flood-opacity=".45"></feDropShadow></filter></defs>';
    }
    function buildAllRelationsLayout(graph) {
      const nodeWidth = 218;
      const nodeHeight = 68;
      const columns = Math.max(2, Math.min(5, Math.ceil(Math.sqrt(Math.max(graph.nodes.length, 1)))));
      const rows = Math.max(1, Math.ceil(graph.nodes.length / columns));
      const width = Math.max(980, 120 + columns * 272);
      const height = Math.max(360, 100 + rows * 92);
      const positions = new Map();
      graph.nodes.forEach((node, index) => {
        positions.set(node.id, { x: 60 + (index % columns) * 272, y: 56 + Math.floor(index / columns) * 92, width: nodeWidth, height: nodeHeight });
      });
      return { width, height, positions };
    }
    function pathForAllRelation(source, target) {
      const sourceCenterX = source.x + source.width / 2;
      const sourceCenterY = source.y + source.height / 2;
      const targetCenterX = target.x + target.width / 2;
      const targetCenterY = target.y + target.height / 2;
      const deltaX = targetCenterX - sourceCenterX;
      const deltaY = targetCenterY - sourceCenterY;
      if (deltaX === 0 && deltaY === 0) return '';
      const sourceScale = 1 / Math.max(Math.abs(deltaX) / (source.width / 2), Math.abs(deltaY) / (source.height / 2));
      const targetScale = 1 / Math.max(Math.abs(deltaX) / (target.width / 2), Math.abs(deltaY) / (target.height / 2));
      return 'M ' + (sourceCenterX + deltaX * sourceScale) + ' ' + (sourceCenterY + deltaY * sourceScale) + ' L ' + (targetCenterX - deltaX * targetScale) + ' ' + (targetCenterY - deltaY * targetScale);
    }
    function renderAllRelationsGraph(graph) {
      if (graph.nodes.length === 0) {
        graphCanvas.innerHTML = '<svg id="graph-svg" class="graph-svg" width="760" height="300" viewBox="0 0 760 300" role="img" aria-label="All dependency relations"><text class="empty-graph" x="32" y="48">No matching packages or modules</text></svg>';
        return;
      }
      if (!state.selectedId || !graph.nodes.some(node => node.id === state.selectedId)) state.selectedId = pickDefaultNode(graph)?.id || null;
      const layout = buildAllRelationsLayout(graph);
      const focusedRelation = state.focusedRelationKey;
      const focusedNodeIds = new Set(
        focusedRelation
          ? graph.relations.filter(relation => relation.keys.includes(focusedRelation)).flatMap(relation => [relation.source, relation.target])
          : [],
      );
      const relationSvg = graph.relations.map(relation => {
        const source = layout.positions.get(relation.source);
        const target = layout.positions.get(relation.target);
        if (!source || !target) return '';
        const path = pathForAllRelation(source, target);
        if (!path) return '';
        const focusedClass = focusedRelation && relation.keys.includes(focusedRelation) ? ' focused' : '';
        return '<path class="relation all' + focusedClass + '" d="' + path + '" marker-end="url(#arrow)"><title>' + relation.count + ' references</title></path>';
      }).join('');
      const nodeSvg = graph.nodes.map(node => renderGraphNode(node, layout.positions.get(node.id), state.selectedId, focusedNodeIds)).join('');
      const labels = '<text class="lane-meta" x="28" y="34">ALL AGGREGATED RELATIONS · ' + graph.relations.length + ' EDGES</text>';
      graphCanvas.innerHTML = '<svg id="graph-svg" class="graph-svg" width="' + layout.width + '" height="' + layout.height + '" viewBox="0 0 ' + layout.width + ' ' + layout.height + '" role="img" aria-label="All dependency relations">' + graphDefs() + labels + relationSvg + nodeSvg + '</svg>';
      document.querySelector('#graph-title').textContent = 'All relations · complete dependency map';
    }
    function renderGraph() {
      const stage = currentStage();
      const graph = buildGraph(stage);
      if (state.mode === 'all') {
        renderAllRelationsGraph(graph);
        return;
      }
      const focused = buildFocusedGraph(graph);
      if (!focused.selected) {
        graphCanvas.innerHTML = '<svg id="graph-svg" class="graph-svg" width="760" height="300" viewBox="0 0 760 300" role="img" aria-label="Dependency graph"><text class="empty-graph" x="32" y="48">No matching packages or modules</text></svg>';
        return;
      }
      const layout = buildFocusedLayout(focused);
      const focusedRelation = state.focusedRelationKey;
      const focusedNodeIds = new Set(
        focusedRelation
          ? focused.relations.filter(relation => relation.keys.includes(focusedRelation)).flatMap(relation => [relation.source, relation.target])
          : [],
      );
      const relationSvg = focused.relations.map(relation => {
        const source = layout.positions.get(relation.source);
        const target = layout.positions.get(relation.target);
        if (!source || !target) return '';
        const path = pathForFocusedRelation(source, target);
        const label = relation.count > 1 ? '<text class="relation-label" x="' + ((source.x + target.x) / 2) + '" y="' + ((source.y + target.y) / 2 - 8) + '">' + relation.count + ' refs</text>' : '';
        const focusedClass = !focusedRelation || relation.keys.includes(focusedRelation) ? ' focused' : '';
        const flowClass = !focusedRelation || relation.keys.includes(focusedRelation) ? '' : ' dim';
        return '<path class="relation' + focusedClass + '" d="' + path + '" marker-end="url(#arrow)"></path><path class="relation-flow' + flowClass + '" d="' + path + '"></path>' + label;
      }).join('');
      const nodeSvg = focused.nodes.map(node => renderGraphNode(node, layout.positions.get(node.id), focused.selected.id, focusedNodeIds)).join('');
      const labels = '<text class="lane-meta" x="92" y="34">UPSTREAM</text><text class="lane-meta" x="' + (layout.width / 2) + '" y="34" text-anchor="middle">SELECTED</text><text class="lane-meta" x="' + (layout.width - 92) + '" y="34" text-anchor="end">DOWNSTREAM</text><g transform="translate(28,' + (layout.height - 22) + ')"><circle class="node-dot main" cx="0" cy="0" r="5"></circle><text class="node-meta" x="10" y="4">main</text><circle class="node-dot subpackage" cx="68" cy="0" r="5"></circle><text class="node-meta" x="78" y="4">subpackage</text><circle class="node-dot node-modules" cx="164" cy="0" r="5"></circle><text class="node-meta" x="174" y="4">node_modules</text><text class="node-meta" x="274" y="4">⌁ motion layer</text></g>';
      graphCanvas.innerHTML = '<svg id="graph-svg" class="graph-svg" width="' + layout.width + '" height="' + layout.height + '" viewBox="0 0 ' + layout.width + ' ' + layout.height + '" role="img" aria-label="Focused dependency graph">' + graphDefs() + labels + relationSvg + nodeSvg + '</svg>';
      document.querySelector('#graph-title').textContent = focused.selected.group + ' · focused dependency path';
    }
    function groupStateKey(packageName, groupName) {
      return packageName + '::' + groupName;
    }
    function getPackageModules(packageData) {
      return Object.values(packageData.groups || {}).flatMap(group => group.modules || []);
    }
    function defaultPackageName(moduleIndex) {
      const packageNames = Object.keys(moduleIndex.packages || {});
      return moduleIndex.packages.main ? 'main' : packageNames[0] || null;
    }
    function selectedAggregateNode(stage) {
      if (!state.selectedId) return null;
      return (stage.nodes || []).find(node => aggregateKey(node) === state.selectedId) || null;
    }
    function currentPackageName(stage) {
      const moduleIndex = currentModuleIndex();
      const selectedModule = state.selectedModuleId ? moduleIndex.modulesById[state.selectedModuleId] : null;
      const selected = selectedAggregateNode(stage);
      const candidates = [state.selectedPackage, selectedModule?.packageRoot, selected?.subpackage, selected?.packageName, selected?.id && groupKey(selected)];
      return candidates.find(packageName => packageName && moduleIndex.packages[packageName]) || defaultPackageName(moduleIndex);
    }
    function selectedRelationModule(stage) {
      const moduleIndex = currentModuleIndex();
      const explicitModule = state.selectedModuleId ? moduleIndex.modulesById[state.selectedModuleId] : null;
      if (explicitModule) return explicitModule;
      const aggregateModule = state.selectedId
        ? aggregateModuleIds(stage, state.selectedId).map(moduleId => moduleIndex.modulesById[moduleId]).find(Boolean)
        : null;
      if (aggregateModule) return aggregateModule;
      const packageName = currentPackageName(stage);
      const packageData = packageName ? moduleIndex.packages[packageName] : null;
      return packageData ? getPackageModules(packageData)[0] || null : null;
    }
    function relationDisplayName(moduleIndex, moduleId) {
      return moduleIndex.modulesById[moduleId]?.label || moduleId || 'unknown module';
    }
    function allIndexedRelations(moduleIndex) {
      const relations = [];
      const seen = new Set();
      const append = relation => {
        if (!relation || seen.has(relation.key)) return;
        seen.add(relation.key);
        relations.push(relation);
      };
      Object.values(moduleIndex.inboundByModule || {}).flat().forEach(append);
      Object.values(moduleIndex.outboundByModule || {}).flat().forEach(append);
      Object.values(moduleIndex.crossPackageRelations || {}).flat().forEach(append);
      (moduleIndex.unresolvedRelations || []).forEach(append);
      return relations;
    }
    function relationByKey(moduleIndex, relationKey) {
      return allIndexedRelations(moduleIndex).find(relation => relation.key === relationKey) || null;
    }
    function relationSearchText(relation, moduleIndex) {
      return [
        relationDisplayName(moduleIndex, relation.source),
        relationDisplayName(moduleIndex, relation.target),
        relation.sourcePackage,
        relation.targetPackage,
        relation.type,
        relation.referenceType,
        relation.request,
        relation.unresolved ? 'unresolved' : 'resolved',
      ].filter(Boolean).join(' ').toLowerCase();
    }
    function renderRelationRow(relation, moduleIndex, direction) {
      const source = relationDisplayName(moduleIndex, relation.source);
      const target = relationDisplayName(moduleIndex, relation.target);
      const relationType = [relation.type, relation.referenceType].filter(Boolean).join(' · ') || 'unknown';
      const status = relation.unresolved
        ? 'Unresolved · ' + (relation.unresolvedMessage || '未提供具体原因')
        : 'Resolved';
      const directionLabel = direction ? direction + ' · ' : '';
      return '<button type="button" class="modal-relation" data-relation-key="' + escapeHtml(relation.key) + '" data-relation-source="' + escapeHtml(relation.source) + '" data-relation-target="' + escapeHtml(relation.target) + '"><span class="relation-endpoint"><span class="relation-endpoint-label">Source</span><span class="relation-source two-line-clamp" title="' + escapeHtml(source) + '">' + escapeHtml(source) + '</span></span><span class="relation-arrow" aria-hidden="true">→</span><span class="relation-endpoint"><span class="relation-endpoint-label">Target</span><span class="relation-target two-line-clamp" title="' + escapeHtml(target) + '">' + escapeHtml(target) + '</span></span><span class="relation-meta"><span>' + escapeHtml(directionLabel + relationType) + '</span><span class="relation-status ' + (relation.unresolved ? 'unresolved' : 'resolved') + '">' + status + '</span></span></button>';
    }
    function renderRelationsModal() {
      const moduleIndex = currentModuleIndex();
      const stage = currentStage();
      const query = state.modal.query.trim().toLowerCase();
      const packageName = state.modal.packageName || currentPackageName(stage);
      const selectedModule = selectedRelationModule(stage);
      const tabs = ['module', 'package'].map(tab => '<button type="button" class="modal-tab ' + (state.modal.tab === tab ? 'active' : '') + '" data-modal-tab="' + tab + '" aria-selected="' + (state.modal.tab === tab) + '">' + (tab === 'module' ? 'Module' : 'Package') + '</button>').join('');
      document.querySelector('#inspector-modal-tabs').hidden = false;
      document.querySelector('#inspector-modal-tabs').innerHTML = tabs;
      document.querySelector('#inspector-modal-title').textContent = 'Relations';
      document.querySelector('#inspector-modal-subtitle').textContent = state.modal.tab === 'module'
        ? (selectedModule ? 'Direct inbound and outbound relations for ' + selectedModule.label : 'Choose a module to inspect direct relations')
        : (packageName ? 'All cross-package relations involving ' + packageName : 'Choose a package to inspect cross-package relations');
      inspectorModalSearch.setAttribute('aria-label', 'Search ' + state.modal.tab + ' relations in modal');
      inspectorModalSearch.placeholder = 'Search ' + state.modal.tab + ' relations...';

      if (state.modal.tab === 'module') {
        if (!selectedModule) {
          inspectorModalContent.innerHTML = '<div class="modal-empty">No module selected for relation inspection.</div>';
          return;
        }
        const inbound = moduleIndex.inboundByModule[selectedModule.id] || [];
        const outbound = moduleIndex.outboundByModule[selectedModule.id] || [];
        const relations = [
          ...inbound.map(relation => ({ relation, direction: 'Inbound' })),
          ...outbound.map(relation => ({ relation, direction: 'Outbound' })),
        ].filter(({ relation }) => !query || relationSearchText(relation, moduleIndex).includes(query));
        if (relations.length === 0) {
          inspectorModalContent.innerHTML = query
            ? '<div class="modal-empty">No relations match "' + escapeHtml(state.modal.query) + '" in Module tab.</div>'
            : '<div class="modal-empty">No direct relations for this module.</div>';
          return;
        }
        inspectorModalContent.innerHTML = '<div class="modal-relation-list">' + relations.map(({ relation, direction }) => renderRelationRow(relation, moduleIndex, direction)).join('') + '</div>';
        return;
      }

      const relations = allIndexedRelations(moduleIndex)
        .filter(relation => relation.sourcePackage !== relation.targetPackage
          && (relation.sourcePackage === packageName || relation.targetPackage === packageName))
        .filter(relation => !query || relationSearchText(relation, moduleIndex).includes(query));
      if (relations.length === 0) {
        inspectorModalContent.innerHTML = query
          ? '<div class="modal-empty">No relations match "' + escapeHtml(state.modal.query) + '" in Package tab.</div>'
          : '<div class="modal-empty">No cross-package relations for this package.</div>';
        return;
      }
      inspectorModalContent.innerHTML = '<div class="modal-relation-list">' + relations.map(relation => renderRelationRow(relation, moduleIndex, 'Package')).join('') + '</div>';
    }
    function renderModulesModal() {
      const moduleIndex = currentModuleIndex();
      const packageName = state.modal.packageName;
      const packageData = packageName ? moduleIndex.packages[packageName] : null;
      const query = state.modal.query.trim().toLowerCase();
      document.querySelector('#inspector-modal-tabs').hidden = true;
      document.querySelector('#inspector-modal-title').textContent = packageName ? 'Modules · ' + packageName : 'Modules';
      document.querySelector('#inspector-modal-subtitle').textContent = packageName ? 'Grouped real modules and their direct relation counts' : 'Choose a package or module to inspect its real module structure';
      inspectorModalSearch.setAttribute('aria-label', 'Search modules in modal');
      inspectorModalSearch.placeholder = 'Search modules...';
      if (!packageData) {
        inspectorModalContent.innerHTML = '<div class="modal-empty">No package selected for the current selection.</div>';
        return;
      }
      if (getPackageModules(packageData).length === 0) {
        inspectorModalContent.innerHTML = '<div class="modal-empty">No modules in this package</div>';
        return;
      }
      const groups = Object.entries(packageData.groups || {})
        .map(([groupName, groupData]) => [groupName, (groupData.modules || []).filter(module => moduleMatches(module, query))])
        .filter(([, modules]) => modules.length > 0)
        .sort(([left], [right]) => left.localeCompare(right));
      if (groups.length === 0) {
        inspectorModalContent.innerHTML = '<div class="modal-empty">No modules match "' + escapeHtml(state.modal.query) + '"</div>';
        return;
      }
      inspectorModalContent.innerHTML = groups.map(([groupName, modules]) => '<section class="modal-package"><div class="modal-group-title"><span>' + escapeHtml(groupName) + '</span><span class="modal-group-count">' + modules.length + ' modules</span></div><div class="modal-module-list">' + modules
        .slice()
        .sort((left, right) => String(left.label || left.id).localeCompare(String(right.label || right.id)))
        .map(module => {
          const moduleName = module.label || module.id;
          return '<button type="button" class="modal-module" data-module-id="' + escapeHtml(module.id) + '"><span class="modal-module-name module-name-clamp" title="' + escapeHtml(moduleName) + '">' + escapeHtml(moduleName) + '</span><span class="modal-module-count">' + module.relationCount + ' relations</span></button>';
        }).join('') + '</div></section>').join('');
    }
    function openInspectorModal(kind, trigger) {
      if (kind !== 'modules' && kind !== 'relations') return;
      const packageName = currentPackageName(currentStage());
      if (trigger && !trigger.id) trigger.id = 'inspector-modal-trigger-' + kind;
      state.modal = { kind, tab: kind === 'relations' ? 'module' : 'module', query: '', returnFocusSelector: trigger?.id ? '#' + trigger.id : '', packageName };
      inspectorModalSearch.value = '';
      renderInspectorModal();
      inspectorModal.showModal();
      inspectorModalSearch.focus();
    }
    function renderInspectorModal() {
      if (state.modal.kind === 'relations') renderRelationsModal();
      else renderModulesModal();
    }
    function closeInspectorModal() {
      const returnFocusSelector = state.modal.returnFocusSelector;
      state.modal = { kind: null, tab: 'module', query: '', returnFocusSelector: '', packageName: null };
      if (inspectorModal.open) inspectorModal.close();
      if (returnFocusSelector) document.querySelector(returnFocusSelector)?.focus();
    }
    function renderModulesDetailCard(moduleCount) {
      return '<button type="button" id="inspector-modal-trigger-modules" class="detail-card detail-card-button" data-modal-kind="modules" aria-haspopup="dialog"><span class="detail-card-label">Modules</span><strong class="detail-card-value">' + moduleCount + '</strong></button>';
    }
    function renderRelationsDetailCard(relationCount) {
      return '<button type="button" id="inspector-modal-trigger-relations" class="detail-card detail-card-button" data-modal-kind="relations" aria-haspopup="dialog"><span class="detail-card-label">Relations</span><strong class="detail-card-value">' + relationCount + '</strong></button>';
    }
    function matchesTreeText(values, queries) {
      if (queries.length === 0) return true;
      const text = values.filter(Boolean).join(' ').toLowerCase();
      return queries.every(query => text.includes(query));
    }
    function renderTree() {
      const moduleIndex = currentModuleIndex();
      const queries = [searchInput.value, state.packageQuery].map(value => value.trim().toLowerCase()).filter(Boolean);
      const hasQuery = queries.length > 0;
      const expandedPackages = new Set(state.expandedPackages);
      const expandedGroups = new Set(state.expandedGroups);
      const packages = Object.entries(moduleIndex.packages || {}).sort(([left], [right]) => left === 'main' ? -1 : right === 'main' ? 1 : left.localeCompare(right));
      const visiblePackages = packages.map(([packageName, packageData]) => {
        const packageModules = getPackageModules(packageData);
        const packageMatches = matchesTreeText([packageName], queries);
        const groupRows = Object.entries(packageData.groups || {})
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([groupName, groupData]) => {
            const modules = groupData.modules || [];
            const matchingModules = modules.filter(module => matchesTreeText([packageName, groupName, module.id, module.label, module.packageName, module.scope], queries));
            const groupMatches = matchesTreeText([packageName, groupName], queries);
            if (!packageMatches && !groupMatches && matchingModules.length === 0) return '';
            const groupKey = groupStateKey(packageName, groupName);
            if (hasQuery) {
              expandedPackages.add(packageName);
              expandedGroups.add(groupKey);
            }
            const visibleModules = packageMatches || groupMatches ? modules : matchingModules;
            const expanded = expandedGroups.has(groupKey);
            const groupTitle = packageName + '/' + groupName;
            const moduleRows = visibleModules
              .slice()
              .sort((left, right) => String(left.label || left.id).localeCompare(String(right.label || right.id)))
              .map(module => {
                const moduleName = module.label || module.id;
                return '<button type="button" class="tree-item tree-module ' + (module.scope === 'main' ? 'source' : '') + ' ' + (module.id === state.selectedModuleId ? 'active' : '') + '" data-module-id="' + escapeHtml(module.id) + '" data-tree-package="' + escapeHtml(packageName) + '" data-tree-group="' + escapeHtml(groupName) + '"><span class="tree-item-icon"></span><span class="tree-item-label module-name-clamp" title="' + escapeHtml(moduleName) + '">' + escapeHtml(moduleName) + '</span><span class="tree-item-count">' + module.relationCount + '</span></button>';
              }).join('');
            return '<div class="tree-group"><div class="tree-row"><button type="button" class="tree-toggle tree-group-toggle" data-tree-group-toggle="true" data-tree-package="' + escapeHtml(packageName) + '" data-tree-group="' + escapeHtml(groupName) + '" aria-expanded="' + expanded + '" aria-label="' + (expanded ? 'Collapse group' : 'Expand group') + '" title="' + (expanded ? 'Collapse group' : 'Expand group') + '">' + (expanded ? '⌄' : '›') + '</button><div class="tree-group-select ' + (state.selectedPackage === packageName && state.selectedGroup === groupName ? 'active' : '') + '"><span class="tree-item-icon"></span><span class="tree-item-label module-name-clamp" title="' + escapeHtml(groupTitle) + '">' + escapeHtml(groupName) + '</span><span class="tree-item-count">' + modules.length + '</span></div></div>' + (expanded ? '<div class="tree-group-children">' + moduleRows + '</div>' : '') + '</div>';
          })
          .filter(Boolean)
          .join('');
        if (!groupRows) return '';
        if (hasQuery) expandedPackages.add(packageName);
        const expanded = expandedPackages.has(packageName);
        return '<div class="tree-package"><div class="tree-row"><button type="button" class="tree-toggle tree-package-toggle" data-tree-package-toggle="true" data-tree-package="' + escapeHtml(packageName) + '" aria-expanded="' + expanded + '" aria-label="' + (expanded ? 'Collapse package' : 'Expand package') + '" title="' + (expanded ? 'Collapse package' : 'Expand package') + '">' + (expanded ? '⌄' : '›') + '</button><button type="button" class="tree-package-select ' + (state.selectedPackage === packageName ? 'active' : '') + '" data-tree-package="' + escapeHtml(packageName) + '"><span class="tree-item-icon"></span><span class="tree-item-label module-name-clamp" title="' + escapeHtml(packageName) + '">' + escapeHtml(packageName) + '</span><span class="tree-item-count">' + packageModules.length + '</span></button></div>' + (expanded ? '<div class="tree-package-children">' + groupRows + '</div>' : '') + '</div>';
      }).filter(Boolean);
      packageTree.innerHTML = visiblePackages.join('') || '<div class="detail-list"><li class="empty">No matches</li></div>';
      document.querySelector('#package-count').textContent = visiblePackages.length + ' packages';
    }
    function selectPackage(packageName) {
      const packageData = currentModuleIndex().packages[packageName];
      const firstModule = packageData ? getPackageModules(packageData)[0] : null;
      state.selectedPackage = packageName;
      state.selectedGroup = null;
      state.selectedModuleId = null;
      state.focusedRelationKey = null;
      state.selectedId = firstModule ? aggregateKey(firstModule) : null;
      render();
    }
    function selectModule(moduleId) {
      const module = currentModuleIndex().modulesById[moduleId];
      if (!module) return;
      state.selectedPackage = module.packageRoot;
      state.selectedGroup = module.group;
      state.selectedModuleId = module.id;
      state.focusedRelationKey = null;
      state.selectedId = aggregateKey(module);
      render();
    }
    function focusRelation(relationKey) {
      const moduleIndex = currentModuleIndex();
      const relation = relationByKey(moduleIndex, relationKey);
      state.focusedRelationKey = relationKey || null;
      if (!relation || relation.unresolved) {
        state.focusedRelationKey = null;
        closeInspectorModal();
        render();
        return;
      }
      const sourceModule = moduleIndex.modulesById[relation.source];
      const targetModule = moduleIndex.modulesById[relation.target];
      if (sourceModule && targetModule) {
        state.selectedPackage = sourceModule.packageRoot;
        state.selectedGroup = sourceModule.group;
        state.selectedModuleId = sourceModule.id;
        state.selectedId = aggregateKey(sourceModule);
      }
      closeInspectorModal();
      render();
    }
    function aggregateModuleIds(stage, selectedId) {
      return (stage.nodes || []).filter(node => aggregateKey(node) === selectedId).map(node => node.id);
    }
    function renderSelection(graph, stage) {
      const moduleIndex = currentModuleIndex();
      const selectedModule = state.selectedModuleId ? moduleIndex.modulesById[state.selectedModuleId] : null;
      const selected = graph.nodes.find(node => node.id === state.selectedId);
      if (!selected && !selectedModule) {
        selectionPanel.innerHTML = '<div class="selected-kind">Inspector</div><div class="selected-name">Select a package or source group</div><div class="graph-hint">The graph starts quiet. Click a node to reveal its direct inbound and outbound relations.</div><div class="detail-grid">' + renderModulesDetailCard(0) + renderRelationsDetailCard(0) + '</div>';
        return;
      }
      const nodeById = new Map((stage.nodes || []).map(node => [node.id, node]));
      const moduleIds = selectedModule ? null : new Set(aggregateModuleIds(stage, selected.id));
      const inbound = selectedModule
        ? (moduleIndex.inboundByModule[selectedModule.id] || []).slice(0, 8)
        : (stage.links || []).filter(link => moduleIds.has(link.target)).slice(0, 8);
      const outbound = selectedModule
        ? (moduleIndex.outboundByModule[selectedModule.id] || []).slice(0, 8)
        : (stage.links || []).filter(link => moduleIds.has(link.source)).slice(0, 8);
      const renderLink = link => {
        const source = selectedModule ? (moduleIndex.modulesById[link.source]?.label || link.source) : (nodeById.get(link.source)?.label || link.source);
        const target = selectedModule ? (moduleIndex.modulesById[link.target]?.label || link.target) : (nodeById.get(link.target)?.label || link.target);
        const label = source + ' → ' + target;
        return '<li class="module-name-clamp" title="' + escapeHtml(label) + '">' + escapeHtml(label) + '</li>';
      };
      const selection = selectedModule || selected;
      const selectionName = selection.label || selection.id;
      const selectionMeta = selectedModule
        ? selection.group + (selection.packageRoot ? ' · ' + selection.packageRoot : '')
        : selection.group + (selection.packageName ? ' · ' + selection.packageName : '');
      const selectionModuleCount = selectedModule ? 1 : selection.count;
      selectionPanel.innerHTML = '<div class="selected-kind">' + escapeHtml(selection.scope) + '</div><div class="selected-name module-name-clamp" title="' + escapeHtml(selectionName) + '">' + escapeHtml(selectionName) + '</div><div class="graph-hint">' + escapeHtml(selectionMeta) + '</div><div class="detail-grid">' + renderModulesDetailCard(selectionModuleCount) + renderRelationsDetailCard(inbound.length + outbound.length) + '</div><div class="panel-heading" style="padding:17px 0 4px"><span class="panel-title">Inbound</span><span class="panel-count">' + inbound.length + '</span></div><ul class="detail-list">' + (inbound.map(renderLink).join('') || '<li class="empty">None in current stage</li>') + '</ul><div class="panel-heading" style="padding:14px 0 4px"><span class="panel-title">Outbound</span><span class="panel-count">' + outbound.length + '</span></div><ul class="detail-list">' + (outbound.map(renderLink).join('') || '<li class="empty">None in current stage</li>') + '</ul>';
    }
    function renderReferences() {
      const query = searchInput.value.trim().toLowerCase();
      const references = (model.crossSubpackageReferences || []).filter(item => !query || [item.source, item.target, item.sourceSubpackage, item.targetSubpackage].filter(Boolean).join(' ').toLowerCase().includes(query));
      document.querySelector('#reference-count').textContent = references.length;
      referenceList.innerHTML = references.slice(0, 18).map(item => {
        const kind = item.referenceType || item.type || 'reference';
        const relationName = String(item.source || 'unknown source') + ' → ' + String(item.target || 'unknown target');
        return '<div class="issue"><strong class="issue-kind two-line-clamp" title="' + escapeHtml(kind) + '" data-issue-full-title="true">' + escapeHtml(kind) + '</strong><span class="issue-reference-name two-line-clamp" title="' + escapeHtml(relationName) + '" data-issue-full-title="true">' + escapeHtml(relationName) + '</span></div>';
      }).join('') || '<div class="issue">No matching cross-subpackage references</div>';
    }
    function renderDecisions() {
      const decisions = model.decisions || [];
      document.querySelector('#decision-count').textContent = decisions.length;
      decisionList.innerHTML = decisions.slice(0, 18).map(item => {
        const strategyName = item.strategyName || 'strategy';
        const moduleName = item.packageName || item.id || 'module';
        return '<div class="issue"><strong class="issue-kind two-line-clamp" title="' + escapeHtml(strategyName) + '" data-issue-full-title="true">' + escapeHtml(strategyName) + '</strong><span class="issue-decision-name two-line-clamp" title="' + escapeHtml(moduleName) + '" data-issue-full-title="true">' + escapeHtml(moduleName) + '</span></div>';
      }).join('') || '<div class="issue">No strategy decisions</div>';
    }
    function signedBytes(value) {
      if (value === 0) return '±0 B';
      return (value > 0 ? '+' : '') + formatBytes(value);
    }
    function renderSizeOverview() {
      const comparison = model.sizeComparison;
      if (!comparison) {
        sizeOverview.innerHTML = '<div class="size-overview-header"><span class="size-overview-title">Package size impact</span><span class="size-overview-subtitle">Baseline not captured yet · run the baseline and optimized build commands to compare package sizes</span></div>';
        return;
      }
      sizeOverview.innerHTML = '<div class="size-overview-header"><div><div class="size-overview-title">Package size impact <span class="help" data-tip="Compare every package before and after optimization. Thresholds are measured in MiB.">?</span></div><div class="size-overview-subtitle">Blue: normal · Red: over 2 MB · Green: reduced · Yellow: no reduction.</div></div><div class="size-overview-filters"><button type="button" class="size-overview-filter active" data-chart-filter="all">All packages</button><button type="button" class="size-overview-filter" data-chart-filter="main">Main</button><button type="button" class="size-overview-filter" data-chart-filter="subpackage">Subpackages</button></div></div>';
    }
    function focusSelectedGraphNode() {
      if (!state.selectedId) return;
      const node = [...graphCanvas.querySelectorAll('[data-node-id]')].find(item => item.dataset.nodeId === state.selectedId);
      node?.scrollIntoView({ block: 'center', inline: 'center' });
    }
    function render() {
      const stage = currentStage();
      const graph = buildGraph(stage);
      renderGraph();
      renderTree();
      renderSelection(graph, stage);
      renderSizeOverview();
      renderReferences();
      renderDecisions();
      document.querySelector('#package-count-rail').textContent = document.querySelector('#package-count').textContent;
      document.querySelector('#inspector-count-rail').textContent = [
        document.querySelector('#reference-count').textContent,
        document.querySelector('#decision-count').textContent,
      ].filter(Boolean).join(' · ');
      document.querySelector('#inspector-summary-count').textContent = document.querySelector('#inspector-count-rail').textContent;
      document.querySelector('#report-dir').textContent = model.reportDir;
      const wechat = model.wechat && typeof model.wechat === 'object' ? model.wechat : null;
      const totals = wechat && wechat.totals ? wechat.totals : null;
      document.querySelector('#artifact-summary').textContent = totals ? totals.fileCount + ' files · ' + formatBytes(totals.size) : '';
      requestAnimationFrame(focusSelectedGraphNode);
    }
    stageSelect.value = model.stages.after ? 'after' : (model.stages.plan ? 'plan' : 'before');
    stageSelect.addEventListener('change', () => { state.selectedId = null; state.selectedModuleId = null; state.selectedPackage = null; state.selectedGroup = null; state.focusedRelationKey = null; render(); });
    searchInput.addEventListener('input', render);
    packageFilterInput.addEventListener('input', event => { state.packageQuery = event.target.value; render(); });
    document.querySelectorAll('[data-panel-toggle]').forEach(button => button.addEventListener('click', event => {
      const panelName = event.currentTarget.dataset.panelToggle;
      const target = panelName === 'sidebar' ? sidebar : inspector;
      if (!target || !workspace) return;
      const collapsed = !target.classList.contains('collapsed');
      target.classList.toggle('collapsed', collapsed);
      workspace.classList.toggle(panelName + '-collapsed', collapsed);
      document.querySelectorAll('[data-panel-toggle="' + panelName + '"]').forEach(item => {
        item.setAttribute('aria-expanded', String(!collapsed));
        item.setAttribute('title', collapsed
          ? (panelName === 'sidebar' ? 'Expand package explorer' : 'Expand inspector')
          : (panelName === 'sidebar' ? 'Collapse package explorer' : 'Collapse inspector'));
      });
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }));
    document.querySelector('#motion-toggle').addEventListener('click', event => { const button = event.currentTarget; const enabled = button.getAttribute('aria-pressed') !== 'true'; button.setAttribute('aria-pressed', String(enabled)); document.body.classList.toggle('motion-off', !enabled); });
    document.querySelector('#graph-export').addEventListener('click', () => { const svg = document.querySelector('#graph-svg'); if (!svg) return; const source = new XMLSerializer().serializeToString(svg); const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' })); link.download = 'wechat-dependency-graph.svg'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 0); });
    document.querySelector('#graph-fullscreen').addEventListener('click', () => { document.querySelector('.graph-viewport').requestFullscreen?.(); });
    document.querySelector('#size-overview').addEventListener('click', event => { const button = event.target.closest('[data-chart-filter]'); if (!button) return; document.querySelectorAll('[data-chart-filter]').forEach(item => item.classList.toggle('active', item === button)); window.dispatchEvent(new CustomEvent('zero-inspector-chart-filter', { detail: button.dataset.chartFilter })); });
    document.querySelector('#relations-mode').addEventListener('click', event => { const button = event.target.closest('[data-mode]'); if (!button) return; state.mode = button.dataset.mode; document.querySelectorAll('#relations-mode button').forEach(item => item.classList.toggle('active', item === button)); render(); });
    selectionPanel.addEventListener('click', event => { const trigger = event.target.closest('[data-modal-kind]'); if (trigger) openInspectorModal(trigger.dataset.modalKind, trigger); });
    inspectorModalSearch.addEventListener('input', event => { state.modal.query = event.target.value; renderInspectorModal(); });
    inspectorModal.addEventListener('click', event => { if (event.target === inspectorModal || event.target.closest('[data-modal-close]')) closeInspectorModal(); });
    inspectorModal.addEventListener('cancel', event => { event.preventDefault(); closeInspectorModal(); });
    document.querySelector('#inspector-modal-tabs').addEventListener('click', event => { const tab = event.target.closest('[data-modal-tab]'); if (!tab) return; state.modal.tab = tab.dataset.modalTab || 'module'; state.modal.query = ''; inspectorModalSearch.value = ''; renderInspectorModal(); });
    inspectorModalContent.addEventListener('click', event => {
      const relationButton = event.target.closest('[data-relation-key]');
      if (relationButton) {
        focusRelation(relationButton.dataset.relationKey);
        return;
      }
      const moduleButton = event.target.closest('[data-module-id]');
      if (!moduleButton) return;
      selectModule(moduleButton.dataset.moduleId);
      closeInspectorModal();
    });
    packageTree.addEventListener('click', event => {
      const packageToggle = event.target.closest('[data-tree-package-toggle]');
      if (packageToggle) {
        const packageName = packageToggle.dataset.treePackage;
        if (!packageName) return;
        if (state.expandedPackages.has(packageName)) state.expandedPackages.delete(packageName);
        else state.expandedPackages.add(packageName);
        render();
        return;
      }
      const groupToggle = event.target.closest('[data-tree-group-toggle]');
      if (groupToggle) {
        const packageName = groupToggle.dataset.treePackage;
        const groupName = groupToggle.dataset.treeGroup;
        if (!packageName || !groupName) return;
        const groupKey = groupStateKey(packageName, groupName);
        if (state.expandedGroups.has(groupKey)) state.expandedGroups.delete(groupKey);
        else state.expandedGroups.add(groupKey);
        render();
        return;
      }
      const moduleButton = event.target.closest('[data-module-id]');
      if (moduleButton) {
        selectModule(moduleButton.dataset.moduleId);
        return;
      }
      const packageButton = event.target.closest('button[data-tree-package]');
      if (packageButton) selectPackage(packageButton.dataset.treePackage);
    });
    graphCanvas.addEventListener('click', event => { const node = event.target.closest('[data-node-id]'); if (!node) return; const selectedGraphNode = buildGraph(currentStage()).nodes.find(item => item.id === node.dataset.nodeId); state.selectedId = node.dataset.nodeId; state.selectedModuleId = null; state.selectedPackage = selectedGraphNode?.group || null; state.selectedGroup = selectedGraphNode?.group || null; state.focusedRelationKey = null; render(); });
    render();
  </script>
</body>
</html>`
}

export function writeVisualizationHtml(outputPath: string, model: VisualizationModel) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  fs.writeFileSync(outputPath, createVisualizationHtml(model), 'utf8')
}

export function createVisualizationHtmlFromReport(reportDir: string) {
  return createVisualizationHtml(createVisualizationModel(loadOptimizerReports(reportDir)))
}
