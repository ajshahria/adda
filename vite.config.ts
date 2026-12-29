import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json' with { type: 'json' }

// Built into the app, and published at /version.json so open apps and the release notification know what is live.
const release = JSON.stringify({ version: pkg.version, whatsNew: pkg.whatsNew })

export default defineConfig({
  define: { __RELEASE__: release },
  plugins: [react(), tailwindcss(), {
    name: 'version-file',
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: release }) },
  }],
})
