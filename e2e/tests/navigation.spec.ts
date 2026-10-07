import { expect, test } from '../support/fixtures.ts';

test.describe('finding your way around', () => {
  test('every screen opens from the navigation', async ({ page, household, signIn, isMobile }) => {
    await household.addChore({ name: 'Sweep the porch', repeatKind: 'AS_NEEDED' });
    await signIn(household.admin);
    const main = page.getByRole('navigation', { name: 'Main' });

    for (const [link, heading] of [
      ['Chores', 'Chores'],
      ['Calendar', 'Calendar'],
      ['Reports', 'Reports'],
    ] as const) {
      await main.getByRole('link', { name: link, exact: true }).click();
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    }

    // On a phone the rest sits behind "More". On a wide screen it is in the side rail.
    for (const [link, heading] of [
      ['By area', 'By area'],
      ['By tag', 'By tag'],
      ['As needed', 'As needed'],
      ['Lists', 'Lists'],
      ['Household', 'Household'],
      ['Settings', 'Settings'],
    ] as const) {
      if (isMobile) {
        await main.getByRole('link', { name: 'More', exact: true }).click();
        await page
          .getByRole('navigation', { name: 'More' })
          .getByRole('link', { name: new RegExp(`^${link}`) })
          .click();
      } else {
        await main.getByRole('link', { name: link, exact: true }).click();
      }
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    }

    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await main.getByRole('link', { name: 'Today', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Yours, Tim/ })).toBeVisible();
    await expect(page.getByText('Nothing of yours is due today.')).toBeVisible();
  });

  test('closing a sheet puts keyboard focus back where it was', async ({
    page,
    household,
    signIn,
  }) => {
    await household.addChore({ name: 'Sweep the porch' });
    await signIn(household.admin);
    const more = page.getByRole('button', { name: 'More for Sweep the porch' });
    await more.click();
    await page.getByRole('menuitem', { name: 'Snooze' }).click();
    await expect(page.getByRole('dialog', { name: 'Snooze Sweep the porch' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(more).toBeFocused();
  });

  test('an address that leads nowhere says so', async ({ page, household, signIn }) => {
    await household.addChore({ name: 'Sweep the porch' });
    await signIn(household.admin);
    await page.goto('/no-such-page');
    await expect(
      page.getByRole('heading', { name: 'There is no page at this address' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Go to Today' }).click();
    await expect(page.getByRole('link', { name: /Sweep the porch/ })).toBeVisible();
  });

  test('a chore from another household cannot be opened', async ({
    page,
    household,
    signIn,
    browser,
  }) => {
    const chore = await household.addChore({ name: 'Private chore' });
    await signIn(household.admin);
    await page.goto(`/chores/${chore.id}`);
    await expect(page.getByRole('heading', { name: 'Private chore' })).toBeVisible();

    // The app owner belongs to a different household.
    const other = await (await browser.newContext()).newPage();
    await other.goto('/login');
    await other.getByLabel('Email').fill('owner@example.com');
    await other.getByLabel('Password').fill('correct horse battery staple');
    await other.getByRole('button', { name: 'Sign in' }).click();
    await expect(other.getByRole('navigation', { name: 'Main' }).first()).toBeVisible();
    await other.goto(`/chores/${chore.id}`);
    await expect(other.getByText('This chore is not here')).toBeVisible();
    await expect(other.getByText('Private chore')).toHaveCount(0);
  });

  test('the areas view groups chores and shows which are late', async ({
    page,
    household,
    signIn,
  }) => {
    const areas = await household.admin.api.get('/areas');
    const kitchen = areas.find((area: { name: string }) => area.name === 'Kitchen');
    await household.addChore({
      name: 'Mop the floor',
      areaId: kitchen.id,
      startDate: household.day(-3),
    });
    await household.addChore({
      name: 'Wipe the counters',
      areaId: kitchen.id,
      startDate: household.day(4),
    });
    await signIn(household.admin);
    await page.goto('/areas');

    const section = page.getByRole('region', { name: 'Kitchen' });
    await expect(section.getByText('1 chore late')).toBeVisible();
    await expect(section.getByRole('link', { name: /Mop the floor/ })).toContainText('3 days late');
    await expect(section.getByRole('link', { name: /Wipe the counters/ })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Bathroom' })).toHaveCount(0);
  });
});
