// Drives the running Chores app in headless Chromium: signs in through the
// real form, then runs each step given on the command line, taking a
// screenshot after each one. See SKILL.md next to this file.
//
//   node .claude/skills/run-chores/driver.mjs [--phone] [--dark] <step>...
//
// Steps:
//   /some/path         open that page, wait for it to settle, screenshot it
//   starter            on the first-run screen, add every starter chore
//   checkoff:<name>    press "Check off <name>" on the current page
//   shot:<label>       screenshot the current page as it is
//
// Settings come from the environment. The defaults match the isolated server
// that e2e/support/start-server.ts starts (port 3100, its fixed owner).
//   CHORES_URL       http://localhost:3100
//   CHORES_EMAIL     owner@example.com
//   CHORES_PASSWORD  correct horse battery staple
//   OUT              where screenshots go (default: $TMPDIR/chores-driver)

import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Playwright is a dependency of the e2e package, not of the repo root.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(path.join(root, 'e2e/package.json'));
const { chromium, devices } = require('@playwright/test');

const args = process.argv.slice(2);
const phone = args.includes('--phone');
const dark = args.includes('--dark');
const steps = args.filter((a) => !a.startsWith('--'));

const BASE = (process.env.CHORES_URL ?? 'http://localhost:3100').replace(/\/$/, '');
const EMAIL = process.env.CHORES_EMAIL ?? 'owner@example.com';
const PASSWORD = process.env.CHORES_PASSWORD ?? 'correct horse battery staple';
const OUT = process.env.OUT ?? path.join(os.tmpdir(), 'chores-driver');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  ...(phone ? devices['Pixel 7'] : { viewport: { width: 1280, height: 860 } }),
  colorScheme: dark ? 'dark' : 'light',
  locale: 'en-US',
});
const page = await context.newPage();
page.setDefaultTimeout(15_000);

const errors = [];
let signingIn = true;
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  // Before sign-in the app asks for the current session and gets a 401. That one is expected.
  if (m.type() === 'error' && !(signingIn && m.text().includes('401'))) errors.push(m.text());
});

let shotNo = 0;
async function shot(label) {
  const file = path.join(
    OUT,
    `${String(++shotNo).padStart(2, '0')}-${label.replace(/\W+/g, '-')}.png`,
  );
  await page.screenshot({ path: file, fullPage: false });
  const h1 = (
    await page
      .locator('h1')
      .first()
      .textContent({ timeout: 2_000 })
      .catch(() => '')
  )?.trim();
  console.log(`shot  ${file}  url=${page.url().replace(BASE, '')}  h1="${h1}"`);
}

async function settle() {
  await page.waitForLoadState('networkidle');
  await page.locator('h1').first().waitFor();
}

try {
  await page.goto(`${BASE}/`);
  await page.getByRole('heading', { name: 'Sign in' }).waitFor();
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('navigation', { name: 'Main' }).first().waitFor();
  await settle();
  signingIn = false;
  console.log(`signed in as ${EMAIL} at ${BASE}`);
  await shot('signed-in');

  for (const step of steps) {
    if (step.startsWith('/')) {
      await page.goto(`${BASE}${step}`);
      await settle();
      await shot(step.slice(1) || 'today');
    } else if (step === 'starter') {
      const add = page.getByRole('button', { name: /^Add \d+ chores$/ });
      await add.click();
      await page.getByText(/^Added \d+ chores$/).waitFor();
      console.log('added the starter chores');
      await settle();
      await shot('starter-added');
    } else if (step.startsWith('checkoff:')) {
      const name = step.slice('checkoff:'.length);
      await page
        .getByRole('button', { name: `Check off ${name}` })
        .first()
        .click();
      await page.getByText(`Done: ${name}`).waitFor();
      console.log(`checked off "${name}"`);
      await shot(`checked-off-${name}`);
    } else if (step.startsWith('click:')) {
      // Presses the first button whose accessible name starts with the text.
      const name = step.slice('click:'.length);
      await page
        .getByRole('button', { name: new RegExp(`^${name}`) })
        .first()
        .click();
      await page.waitForTimeout(400);
      await shot(`clicked-${name}`);
    } else if (step.startsWith('shot:')) {
      await shot(step.slice('shot:'.length));
    } else {
      throw new Error(`Unknown step "${step}"`);
    }
  }
} catch (error) {
  await shot('FAILED').catch(() => {});
  console.error(`FAILED: ${error.message.split('\n')[0]}`);
  process.exitCode = 1;
} finally {
  console.log(`browser errors: ${errors.length ? '\n  ' + errors.join('\n  ') : 'none'}`);
  await browser.close();
}
