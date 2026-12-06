import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {},
  preload: {
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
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
    build: { minify: true },
    server: { host: '127.0.0.1', port: 5173, strictPort: true }
  }
})
