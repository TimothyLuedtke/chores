import { expect, test } from '../support/fixtures.ts';

test.describe('projects', () => {
  test('a project is planned with steps, timed on a step, and the time shows in reports', async ({
    page,
    household,
    signIn,
  }) => {
    await signIn(household.admin);
    await page.goto('/more');
    await page
      .getByRole('navigation', { name: 'More' })
      .getByRole('link', { name: /Projects/ })
      .click();
    await expect(page).toHaveURL(/\/projects$/);

    await page.getByRole('link', { name: 'New project' }).first().click();
    await page.getByLabel('Name').fill('Paint the hall');
    await page.getByLabel('Steps').fill('Buy paint\nTape the edges');
    await page.getByRole('button', { name: 'Add project' }).click();
    await expect(page.getByRole('heading', { name: 'Paint the hall' })).toBeVisible();

    // Timing a step starts the bar, on this screen and every other.
    await page.getByRole('button', { name: 'Start timing Tape the edges' }).click();
    const bar = page.getByRole('status', { name: 'Running timer' });
    await expect(bar).toContainText('Tape the edges');
    await expect(page.getByRole('radio', { name: 'In progress' })).toBeChecked();
    await page.goto('/');
    await expect(page.getByRole('status', { name: 'Running timer' })).toContainText(
      'Paint the hall',
    );

    // A reload keeps it, because it runs on the server.
    await page.reload();
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(page.getByRole('status', { name: 'Running timer' })).toHaveCount(0);

    await page.goto('/projects/time');
    await expect(page.getByText('Tape the edges')).toBeVisible();
    await page.goto('/projects/reports');
    await expect(page.getByRole('region', { name: 'By person' })).toContainText('On projects');
  });

  test('the installed Projects app has a manifest of its own', async ({
    page,
    household,
    signIn,
  }) => {
    await signIn(household.admin);
    await page.goto('/projects');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      'href',
      '/projects.webmanifest',
    );
    const manifest = await (await page.request.get('/projects.webmanifest')).json();
    expect(manifest).toMatchObject({
      name: 'Projects',
      scope: '/projects/',
      start_url: '/projects/',
    });
    await page.goto('/');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      'href',
      '/manifest.webmanifest',
    );
  });
});
