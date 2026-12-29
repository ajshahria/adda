import { defineConfig } from '@playwright/test'
import { loadEnv } from 'vite'

// The test creates accounts, so it must never run against the real project.
const url = loadEnv('production', process.cwd(), 'VITE_').VITE_SUPABASE_URL ?? ''
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  throw new Error('Set VITE_SUPABASE_URL to a Supabase running on this computer (npx supabase start) before running this test')
}

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: { command: 'npm run build && npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173' },
})
