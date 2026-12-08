import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'

export default defineConfig({
  main: { build: { rollupOptions: {
    input: { index: resolve('src/main/index.ts'), 'import-worker': resolve('src/main/import-worker.ts') },
    output: { entryFileNames: chunk => chunk.name === 'import-worker' ? 'import-worker.cjs' : '[name].js' }
  } } },
  preload: {
    build: { rollupOptions: { input: { index: resolve('src/preload/index.ts'), cog: resolve('src/preload/cog.ts') },
      output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  renderer: {
    plugins: [{
      name: 'development-style-policy',
      apply: 'serve',
      transformIndexHtml(html) {
        // Vite injects style tags during development; packaged builds retain the strict policy.
        return html.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
      }
    }],
    build: { minify: true, rollupOptions: { input: { index: resolve('src/renderer/index.html'), cog: resolve('src/renderer/cog.html') } } },
    server: { host: '127.0.0.1', port: 5173, strictPort: true }
  }
})
