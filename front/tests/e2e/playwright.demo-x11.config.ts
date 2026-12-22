import { defineConfig, devices } from '@playwright/test';
import { config } from './fixtures/test-data';

// Demos recorded from a virtual screen (scripts/record-x11-demo.sh): the page fills the screen
// less the browser chrome, as the integration takes do. Playwright's own video is off.
const w = Number(process.env.E2E_X11_W || 1920);
const h =
  Number(process.env.E2E_X11_H || 1080) -
  Number(process.env.E2E_CHROME_H || 87);
export default defineConfig({
  testDir: './demos',
  testMatch: '**/*.demo.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 900_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: config.baseURL,
    video: 'off',
    viewport: { width: w, height: h },
    screenshot: 'off',
    trace: 'off',
    ignoreHTTPSErrors: true,
    launchOptions: {
      args: [
        '--disable-lcd-text',
        '--font-render-hinting=none',
        '--force-color-profile=srgb',
      ],
    },
  },
});
