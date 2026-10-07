import { expect, test } from '../support/fixtures.ts';

test.describe('live updates', () => {
  test('a chore one person checks off disappears from the other’s Today at once', async ({
    page,
    household,
    signIn,
    secondPage,
  }) => {
    const timberly = await household.addMember('Timberly');
    await household.addChore({ name: 'Empty the dishwasher' });
    await signIn(household.admin);
    const timberlyPage = await secondPage(timberly);

    // Both see it under "For anyone".
    const timRow = page.getByRole('link', { name: /Empty the dishwasher/ });
    const timberlyRow = timberlyPage.getByRole('link', { name: /Empty the dishwasher/ });
    await expect(timRow).toBeVisible();
    await expect(timberlyRow).toBeVisible();

    await page.getByRole('button', { name: 'Check off Empty the dishwasher' }).click();
    await expect(page.getByText('Done: Empty the dishwasher')).toBeVisible();

    // Timberly's page has not been touched, and it updates on its own.
    const timberlyDone = timberlyPage.getByRole('region', { name: 'Done today' });
    await expect(timberlyDone.getByText('Empty the dishwasher')).toBeVisible();
    await expect(timberlyDone.getByText('Tim')).toBeVisible();
    await expect(timberlyPage.getByRole('region', { name: 'For anyone' })).toHaveCount(0);
  });

  test('two people pressing Done on the same chore record it once', async ({
    page,
    household,
    signIn,
    secondPage,
  }) => {
    const timberly = await household.addMember('Timberly');
    const chore = await household.addChore({
      name: 'Feed the cat',
      intervalUnit: 'DAY',
      recurrenceBasis: 'DUE_DATE',
    });
    await signIn(household.admin);
    const timberlyPage = await secondPage(timberly);
    await expect(timberlyPage.getByRole('link', { name: /Feed the cat/ })).toBeVisible();

    // Timberly's page stops hearing about changes, as on a train in a tunnel, so it still shows the chore.
    await timberlyPage.context().setOffline(true);
    await page.getByRole('button', { name: 'Check off Feed the cat' }).click();
    await expect(page.getByText('Done: Feed the cat')).toBeVisible();
    await timberlyPage.context().setOffline(false);

    // The live connection may take a moment to return. If the chore is still there, pressing it is refused.
    const stale = timberlyPage.getByRole('button', { name: 'Check off Feed the cat' });
    if (await stale.isVisible()) {
      await stale.click({ timeout: 2000 }).catch(() => {});
    }
    await expect(timberlyPage.getByRole('button', { name: 'Check off Feed the cat' })).toHaveCount(0);
    await expect(
      timberlyPage.getByRole('region', { name: 'Done today' }).getByText('Feed the cat'),
    ).toBeVisible();

    const history = await household.admin.api.get(`/chores/${chore.id}/completions`);
    expect(history.items).toHaveLength(1);
  });

  test('a new chore appears on the other person’s chore list', async ({
    page,
    household,
    signIn,
    secondPage,
  }) => {
    const timberly = await household.addMember('Timberly');
    await household.addChore({ name: 'Sweep the porch' });
    await signIn(household.admin);
    const timberlyPage = await secondPage(timberly);
    await timberlyPage.goto('/chores');
    await expect(timberlyPage.getByText('1 chore', { exact: true })).toBeVisible();

    await household.admin.api.post('/chores', {
      name: 'Clean the windows',
      repeatKind: 'AS_NEEDED',
      assignmentKind: 'ANYONE',
      startDate: household.today,
    });
    await expect(timberlyPage.getByRole('link', { name: /Clean the windows/ })).toBeVisible();
    await expect(timberlyPage.getByText('2 chores', { exact: true })).toBeVisible();
  });
});
