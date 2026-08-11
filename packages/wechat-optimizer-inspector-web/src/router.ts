import type { RouterHistory } from 'vue-router'
import type { AnalysisStatus } from './state/analysis'
import { createRouter, createWebHistory } from 'vue-router'
import AnalysisView from './pages/AnalysisView'
import DependenciesView from './pages/DependenciesView'
import ErrorView from './pages/ErrorView'
import HomeView from './pages/HomeView'
import InspectView from './pages/InspectView'
import LoadingView from './pages/LoadingView'
import { getAnalysisRoute, useAnalysis } from './state/analysis'

export function resolveInspectorRoute(path: string, status: AnalysisStatus): string {
  if (path === '/inspect' || path === '/loading')
    return path
  return getAnalysisRoute(status, path)
}

export function createAppRouter(history: RouterHistory = createWebHistory(import.meta.env.BASE_URL)) {
  const router = createRouter({
    history,
    routes: [
      { path: '/', name: 'home', component: HomeView, meta: { title: '总览', requiresFresh: true } },
      { path: '/inspect', name: 'inspect', component: InspectView, meta: { title: '项目检查' } },
      { path: '/loading', name: 'loading', component: LoadingView, meta: { title: '分析中' } },
      { path: '/analysis', name: 'analysis', component: AnalysisView, meta: { title: '分析', requiresFresh: true } },
      { path: '/dependencies', name: 'dependencies', component: DependenciesView, meta: { title: '依赖管理' } },
      { path: '/settings', name: 'settings', component: () => import('./pages/SettingsView'), meta: { title: '构建配置' } },
      { path: '/error', name: 'error', component: ErrorView, meta: { title: '连接异常' } },
      { path: '/:pathMatch(.*)*', redirect: '/' },
    ],
  })

  router.beforeEach((to) => {
    const analysis = useAnalysis()
    if (to.meta.requiresFresh) {
      analysis.setOriginalTarget(to.fullPath)
      const target = resolveInspectorRoute(to.path, analysis.state.status)
      return target === to.path ? true : target
    }
    if (to.path === '/loading' && analysis.state.status !== 'running')
      return '/inspect'
    return true
  })

  return router
}
