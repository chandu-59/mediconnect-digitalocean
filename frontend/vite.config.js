import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync } from 'node:fs'
import { join } from 'node:path'

// PDF.js looks up fonts, character maps and scanned-image decoders by filename.
// Keep those requests on the same origin as the app, including under /static/.
const pdfAssets = {
  name: 'pdf-assets',
  apply: 'build',
  writeBundle({ dir }) {
    for (const name of ['cmaps', 'standard_fonts', 'iccs', 'wasm', 'LICENSE']) {
      cpSync(new URL(`./node_modules/pdfjs-dist/${name}`, import.meta.url), join(dir, 'pdfjs', name), { recursive: true })
    }
  },
}

export default defineConfig({
  plugins: [react(), pdfAssets],
  // WebKit can reuse failed module preloads even after a reload. Let import()
  // load route scripts directly so recovery works after a deployment.
  build: { modulePreload: false },
  server: {
    port: 5173
  }
})
