import { createRouter, createWebHistory } from 'vue-router'
import AnalysisView from './pages/AnalysisView'
import ErrorView from './pages/ErrorView'
import HomeView from './pages/HomeView'

export function createAppRouter() {
  return createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),
    routes: [
      { path: '/', name: 'home', component: HomeView, meta: { title: '总览' } },
      { path: '/analysis', name: 'analysis', component: AnalysisView, meta: { title: '分析' } },
      { path: '/error', name: 'error', component: ErrorView, meta: { title: '连接异常' } },
      { path: '/:pathMatch(.*)*', redirect: '/' },
    ],
  })
}
