/**
 * Propósito: Configura os projetos, o servidor e o ambiente das suítes Playwright.
 * Fluxo: Na verificação, seleciona os cenários de API e fornece a aplicação compilada aos cenários de navegador.
 */

import { defineConfig, devices } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const port = 4175;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'api', testMatch: '**/*.api.spec.ts' },
    { name: 'desktop', testIgnore: '**/*.api.spec.ts', use: { ...devices['Desktop Chrome'] } },
    { name: 'celular', testIgnore: '**/*.api.spec.ts', use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' } },
  ],
  webServer: {
    command: 'node --import tsx server/main.ts',
    url: baseURL,
    env: { PORT: String(port), APP_ORIGIN: baseURL, DATABASE_PATH: ':memory:',
      SERVE_WEB: 'true', JWT_SECRET: randomBytes(32).toString('base64url') },
  },
});
