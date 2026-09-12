import process from 'node:process'
import tailwindcss from '@tailwindcss/vite'
import vueJsx from '@vitejs/plugin-vue-jsx'
import { defineConfig } from 'vite'
import cdn from 'vite-plugin-cdn-import'

const bridgeTarget = process.env.INSPECTOR_WEB_BRIDGE ?? 'http://127.0.0.1:4173'
const useCdnAssets = process.env.INSPECTOR_WEB_ASSET_MODE === 'cdn'

export default defineConfig({
  plugins: [
    tailwindcss(),
    vueJsx(),
    ...(useCdnAssets
      ? [cdn({ modules: ['vue', 'vue-router'] })]
      : []),
  ],
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2019',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules'))
            return undefined
          if (id.includes('/echarts/'))
            return 'echarts-runtime'
          if (id.includes('/vis-network/') || id.includes('/vis-data/'))
            return 'graph-runtime'
          if (id.includes('/highlight.js/'))
            return 'source-highlight'
          if (id.includes('/vue/') || id.includes('/vue-router/'))
            return 'vue-runtime'
          return 'vendor'
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: bridgeTarget, changeOrigin: true, headers: { origin: bridgeTarget } },
      '/source': { target: bridgeTarget, ws: true, rewriteWsOrigin: true },
    },
  },
})
