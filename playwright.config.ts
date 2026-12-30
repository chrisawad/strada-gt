import { defineConfig } from '@playwright/test'

// Exercise the actual release artifact under the same project path as Pages.
const port = 37641
const path = '/strada-gt/'
const baseURL = process.env.RACE_URL || 'http://127.0.0.1:' + port + path
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 110000,
  expect: { timeout: 30000 },
  reporter: 'list',
  workers: 1,
  use: {
    baseURL,
    browserName: 'chromium',
    locale: 'en-US',
    launchOptions: {
      ...(process.env.USE_CHROME ? { channel: 'chrome' } : {}),
      args: ['--enable-gpu', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'],
    },
    reducedMotion: 'reduce',
    viewport: { width: 1100, height: 720 },
    screenshot: 'only-on-failure',
  },
  webServer: process.env.RACE_URL
    ? undefined
    : {
        command:
          'node node_modules/vite/bin/vite.js preview --base ' +
          path +
          ' --host 127.0.0.1 --port ' +
          port +
          ' --strictPort',
        url: baseURL,
        timeout: 90000,
      },
})
