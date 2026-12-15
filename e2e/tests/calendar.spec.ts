import { expect, test } from '../support/fixtures.ts';

test.describe('calendar', () => {
  test.beforeEach(async ({ household }) => {
    const timberly = await household.addMember('Timberly');
    await household.addChore({
      name: 'Take out the bins',
      assignmentKind: 'FIXED',
      ownerMemberId: household.admin.id,
      estimatedMinutes: 5,
      intervalUnit: 'DAY',
    });
    await household.addChore({
      name: 'Change the sheets',
      assignmentKind: 'FIXED',
      ownerMemberId: timberly.id,
      estimatedMinutes: 20,
    });
    await household.addChore({
      name: 'Clean the oven',
      estimatedMinutes: 45,
      intervalUnit: 'MONTH',
    });
  });

  test('shows what is due, and narrows to one person', async ({ page, household, signIn }) => {
    await signIn(household.admin);
    await page.goto('/calendar?view=agenda');

    const today = page.getByRole('region', {
      name: new RegExp(`^${weekdayAndDate(household.today)}`),
    });
    await expect(today.getByRole('link', { name: /Take out the bins/ })).toBeVisible();
    await expect(today.getByRole('link', { name: /Change the sheets/ })).toBeVisible();
    await expect(today.getByRole('link', { name: /Clean the oven/ })).toBeVisible();

    // "My week" keeps my chores and the ones anyone can do.
    await page.getByRole('button', { name: 'My week' }).click();
    await expect(page).toHaveURL(/whose=me/);
    await expect(page.getByRole('link', { name: /Take out the bins/ }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Clean the oven/ }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Change the sheets/ })).toHaveCount(0);
  });

  test('filters are saved for the person and come back on the next visit', async ({
    page,
    household,
    signIn,
  }) => {
    await signIn(household.admin);
    await page.goto('/calendar?view=agenda');

    await page.getByRole('button', { name: /^Filters/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Calendar filters' });
    await sheet.getByLabel('Shortest chore to show').selectOption({ label: '30 minutes or more' });
    await sheet.getByRole('button', { name: 'Done' }).click();

    await expect(page).toHaveURL(/min=30/);
    await expect(page.getByRole('link', { name: /Clean the oven/ }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Take out the bins/ })).toHaveCount(0);

    // Wait for the filters to be saved, then come back with a clean address.
    await expect
      .poll(async () => (await household.admin.api.get('/me/calendar-filter')).minMinutes)
      .toBe(30);
    await page.goto('/calendar?view=agenda');
    await expect(page.getByRole('link', { name: /Clean the oven/ }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Take out the bins/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Filters/ })).toContainText('1');

    // Reset clears them, and that is remembered too.
    await page.getByRole('button', { name: /^Filters/ }).click();
    await page
      .getByRole('dialog', { name: 'Calendar filters' })
      .getByRole('button', { name: 'Reset' })
      .click();
    await page
      .getByRole('dialog', { name: 'Calendar filters' })
      .getByRole('button', { name: 'Done' })
      .click();
    await expect(page.getByRole('link', { name: /Take out the bins/ }).first()).toBeVisible();
    await expect
      .poll(async () => (await household.admin.api.get('/me/calendar-filter')).minMinutes)
      .toBeNull();
  });

  test('expected repeats and finished chores can be switched on', async ({
    page,
    household,
    signIn,
  }) => {
    await signIn(household.admin);
    await page.goto('/calendar?view=agenda');
    // The daily chore shows once: only its next date is certain.
    await expect(page.getByRole('link', { name: /Take out the bins/ })).toHaveCount(1);

    await page.getByRole('button', { name: 'Everything' }).click();
    await expect(page).toHaveURL(/done=1/);
    await expect(page).toHaveURL(/proj=1/);
    await page.getByRole('radio', { name: 'List' }).click();
    await expect(page).toHaveURL(/view=agenda/);
    // The list keeps the last view's chores until its own arrive, so wait for the count to settle.
    await expect
      .poll(() => page.getByRole('link', { name: /Take out the bins/ }).count())
      .toBeGreaterThan(7);
    await expect(page.getByText('Tim, expected').first()).toBeVisible();

    // Check one off elsewhere, and it shows as done.
    const chores = await household.admin.api.get('/chores');
    const sheets = chores.find((chore: { name: string }) => chore.name === 'Change the sheets');
    await household.admin.api.post(`/chores/${sheets.id}/completions`, {});
    await expect(page.getByText('Done by Tim')).toBeVisible();
  });

  test('late chores are listed first, however long ago they were due', async ({
    page,
    household,
    signIn,
  }) => {
    await household.addChore({
      name: 'Descale the kettle',
      startDate: household.day(-40),
      intervalUnit: 'MONTH',
    });
    await signIn(household.admin);
    await page.goto('/calendar?view=agenda');

    const late = page.getByRole('region', { name: 'Late' });
    await expect(late.getByRole('link', { name: /Descale the kettle/ })).toContainText(
      '40 days late',
    );
    // The same in the other layouts, where its own day is off the page.
    await page.getByRole('radio', { name: 'Week' }).click();
    await expect(late.getByRole('link', { name: /Descale the kettle/ })).toBeVisible();

    // "Late only" shows just that.
    await page.getByRole('button', { name: /^Filters/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Calendar filters' });
    await sheet.getByLabel('Time frame').selectOption({ label: 'Late only' });
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(late.getByRole('link', { name: /Descale the kettle/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Take out the bins/ })).toHaveCount(0);

    // Looking at another month, the late list steps aside.
    await page.getByRole('radio', { name: 'Month' }).click();
    await page.getByRole('button', { name: 'Later month' }).click();
    await page.getByRole('button', { name: 'Later month' }).click();
    await expect(late).toHaveCount(0);
  });

  test('moves between months and weeks', async ({ page, household, signIn }) => {
    await signIn(household.admin);
    await page.goto('/calendar?view=month');
    const title = page.locator('p[aria-live="polite"]');
    await expect(title).toHaveText(monthAndYear(household.today));

    await page.getByRole('button', { name: 'Later month' }).click();
    await expect(title).not.toHaveText(monthAndYear(household.today));
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(title).toHaveText(monthAndYear(household.today));

    // Pressing a day lists what is on it.
    // A corner of the day, clear of the chores listed in it.
    await page
      .getByRole('button', { name: new RegExp(`^${fullDate(household.today)}`) })
      .click({ position: { x: 4, y: 4 } });
    const day = page.getByRole('region', { name: /^Today, / });
    await expect(day.getByRole('link', { name: /Clean the oven/ })).toBeVisible();

    await page.getByRole('radio', { name: 'Week' }).click();
    await expect(page).toHaveURL(/view=week/);
    await expect(page.getByRole('link', { name: /Take out the bins/ }).first()).toBeVisible();
  });
});

const utc = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
const at = (iso: string) => new Date(`${iso}T00:00:00Z`);
const fullDate = (iso: string) =>
  utc({ weekday: 'long', month: 'long', day: 'numeric' }).format(at(iso));
const weekdayAndDate = fullDate;
const monthAndYear = (iso: string) => utc({ month: 'long', year: 'numeric' }).format(at(iso));
