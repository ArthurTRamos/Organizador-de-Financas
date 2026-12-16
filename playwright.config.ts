import { defineConfig, devices } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const port = 4175;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'celular', use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' } },
  ],
  webServer: {
    command: 'node --import tsx server/main.ts',
    url: baseURL,
    env: { PORT: String(port), APP_ORIGIN: baseURL, DATABASE_PATH: ':memory:',
      SERVE_WEB: 'true', JWT_SECRET: randomBytes(32).toString('base64url') },
  },
});
