import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json' with { type: 'json' }
import releases from './src/releases.json' with { type: 'json' }

const [release] = releases
if (release.version !== pkg.version) throw new Error(`package.json says ${pkg.version}, but src/releases.json starts with ${release.version}`)

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'version-file', // open apps and the release notification read /version.json to know what is live
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: release.version, whatsNew: release.summary }) }) },
  }],
})
