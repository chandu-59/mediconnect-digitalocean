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
      cpSync(join('node_modules/pdfjs-dist', name), join(dir, 'pdfjs', name), { recursive: true })
    }
  },
}

export default defineConfig({
  plugins: [react(), pdfAssets],
  server: {
    port: 5173
  }
})
