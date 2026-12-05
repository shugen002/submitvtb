import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    watch: {
      // The file tools write through temp dirs next to the target; watching
      // them makes chokidar throw EBUSY on Windows.
      ignored: ['**/*.tmpdir/**', '**/*.tmp', '**/.git/**'],
    },
    proxy: {
      // Same-origin in dev, so session cookies work without SameSite tricks.
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // Split vendor code without defeating tree-shaking: a plain
        // `manualChunks: { naive: ['naive-ui'] }` would pull the whole package.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules\/(@vue|vue|vue-router|pinia)\//.test(id)) return 'vue'
          return undefined
        },
      },
    },
  },
})
