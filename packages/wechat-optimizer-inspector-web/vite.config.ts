import process from 'node:process'
import tailwindcss from '@tailwindcss/vite'
import vueJsx from '@vitejs/plugin-vue-jsx'
import { defineConfig } from 'vite'

const bridgeTarget = process.env.INSPECTOR_WEB_BRIDGE ?? 'http://127.0.0.1:4173'

export default defineConfig({
  plugins: [tailwindcss(), vueJsx()],
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2019',
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: bridgeTarget, changeOrigin: true, headers: { origin: bridgeTarget } },
      '/source': { target: bridgeTarget.replace(/^http/, 'ws'), ws: true, rewriteWsOrigin: true },
    },
  },
})
