import { defineConfig, devices } from '@playwright/test';
import { BASE_URL } from './support/env.ts';

export default defineConfig({
  testDir: './tests',
  // Every test makes its own household, so tests do not disturb each other.
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'en-US',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'phone',
      use: { ...devices['Pixel 7'] },
      // The journeys that differ on a small screen: navigation and the calendar.
      testMatch: /(navigation|calendar)\.spec\.ts/,
    },
  ],
  webServer: {
    command: 'node --experimental-strip-types support/start-server.ts',
    url: `${BASE_URL}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
