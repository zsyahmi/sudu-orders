import { defineConfig } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const baseURL = 'http://127.0.0.1:4317'
if (!process.env.TEST_WORKER_INDEX)
  process.env.SUDU_E2E_DIR = mkdtempSync(join(tmpdir(), 'sudu-e2e-'))
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  updateSnapshots: 'none',
  snapshotPathTemplate: '{testDir}/snapshots/{arg}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixels: 0 } },
  use: { channel: 'chrome', baseURL, reducedMotion: 'reduce', colorScheme: 'light' },
  webServer: {
    command: 'node server/main.ts',
    env: {
      PORT: '4317',
      APP_ORIGIN: baseURL,
      NODE_ENV: 'test',
      DEMO_MODE: 'true',
      DATA_DIR: process.env.SUDU_E2E_DIR!,
    },
    url: baseURL + '/docs',
  },
})
