import { PASSWORD, PROJECTS_URL } from '../support/env.ts';
import { expect, test } from '../support/fixtures.ts';

test.describe('projects, at its own address', () => {
  test('a project is planned, timed on the whole, shared between steps, and shows in reports', async ({
    page,
    household,
  }) => {
    // Its own site, so its own sign-in, with the same account.
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

    await page.getByRole('link', { name: 'New project' }).first().click();
    await page.getByLabel('Name').fill('Paint the hall');
    await page.getByLabel('Steps').fill('Tape the edges\nFirst coat');
    await page.getByRole('button', { name: 'Add project' }).click();
    await expect(page.getByRole('heading', { name: 'Paint the hall' })).toBeVisible();
    expect(new URL(page.url()).host).toBe(new URL(PROJECTS_URL).host);

    // A note for a step, written right in the checklist.
    await page.getByRole('button', { name: 'Add notes for Tape the edges' }).click();
    await page.getByRole('textbox', { name: 'notes for Tape the edges' }).fill('Blue tape');
    await page.getByRole('button', { name: 'Save notes' }).click();
    await expect(page.getByText('Blue tape')).toBeVisible();

    // Timing the whole project; the bar follows to other screens and survives a reload.
    await page.getByRole('button', { name: 'Start timing Paint the hall' }).click();
    await expect(page.getByRole('status', { name: 'Running timer' })).toContainText(
      'Paint the hall',
    );
    await expect(page.getByRole('radio', { name: 'In progress' })).toBeChecked();
    await page.goto(`${PROJECTS_URL}/time`);
    await page.reload();
    await page
      .getByRole('status', { name: 'Running timer' })
      .getByRole('button', { name: 'Stop' })
      .click();

    // Stopping offers to share the time between the steps.
    const stopped = page.getByRole('status', { name: 'Stopped timer' });
    await stopped.getByRole('button', { name: 'Share between steps' }).click();
    const sheet = page.getByRole('dialog', { name: 'Share the time between steps' });
    await expect(sheet).toContainText('Tape the edges');
    await sheet.getByRole('button', { name: 'Cancel' }).click();

    await page.goto(`${PROJECTS_URL}/reports`);
    await expect(page.getByRole('region', { name: 'By person' })).toContainText('On projects');
  });

  test('Chores no longer holds Projects, and old Projects links go to its address', async ({
    page,
    household,
    signIn,
  }) => {
    await signIn(household.admin);
    await page.goto('/more');
    await expect(page.getByRole('link', { name: /Projects/ }).first()).toHaveAttribute(
      'href',
      PROJECTS_URL,
    );
    await page.goto('/projects/time');
    await page.waitForURL(`${PROJECTS_URL}/**`);
    expect(page.url()).toBe(`${PROJECTS_URL}/time`);
  });

  test('the Projects address installs as an app of its own', async ({ page }) => {
    await page.goto(`${PROJECTS_URL}/login`);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      'href',
      '/projects.webmanifest',
    );
    const manifest = await (await page.request.get(`${PROJECTS_URL}/projects.webmanifest`)).json();
    expect(manifest).toMatchObject({ name: 'Projects', scope: '/', start_url: '/' });
  });
});
