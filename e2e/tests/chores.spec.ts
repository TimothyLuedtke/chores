import { expect, test } from '../support/fixtures.ts';

test.describe('getting started', () => {
  test('a new household adds the starter chores it wants', async ({ page, household, signIn }) => {
    await signIn(household.admin);
    await expect(
      page.getByRole('heading', { name: 'Start with some common chores' }),
    ).toBeVisible();

    // Leave one out.
    await page.getByRole('checkbox', { name: /Clean the oven/ }).uncheck();
    const count = await page.getByRole('checkbox', { checked: true }).count();
    await page.getByRole('button', { name: `Add ${count} chores` }).click();
    await expect(page.getByText(`Added ${count} chores`)).toBeVisible();

    // They start today, open to anyone.
    await expect(page.getByRole('heading', { name: 'For anyone' })).toBeVisible();
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Chores' })
      .click();
    await expect(page.getByText(`${count} chores`, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Clean the oven/ })).toHaveCount(0);
  });
});

test.describe('adding and changing a chore', () => {
  test('creates a rotating chore with parts, then edits and archives it', async ({
    page,
    household,
    signIn,
  }) => {
    await household.addMember('Timberly');
    await signIn(household.admin);
    await page.goto('/chores/new');

    await page.getByLabel('Name').fill('Clean the bathroom');
    await page.getByLabel('Area').selectOption({ label: 'Bathroom' });
    await page.getByRole('button', { name: 'Every 2 weeks' }).click();
    await page.getByText('Take turns').click();
    await page.getByRole('button', { name: 'Add a part' }).click();
    await page.getByLabel('Part 1', { exact: true }).fill('Toilet');
    await page.getByLabel('Minutes for part 1').fill('10');
    await page.getByRole('button', { name: 'Add a part' }).click();
    await page.getByLabel('Part 2', { exact: true }).fill('Sink');
    await page.getByLabel('Minutes for part 2').fill('15');
    await page.getByRole('button', { name: 'Add chore' }).click();

    // The chore's own page describes what was made.
    await expect(page.getByRole('heading', { name: 'Clean the bathroom', level: 1 })).toBeVisible();
    await expect(page.getByText('Due today')).toBeVisible();
    await expect(page.getByText('Your turn')).toBeVisible();
    const details = page.getByRole('region', { name: 'Details' });
    await expect(details.getByText('Every 2 weeks, after it was last done')).toBeVisible();
    await expect(details.getByText('Tim and Timberly, taking turns in order')).toBeVisible();
    await expect(details.getByText('25 min')).toBeVisible();
    await expect(page.getByText('0 of 2 ticked')).toBeVisible();

    // Edit it.
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(page.getByLabel('Name')).toHaveValue('Clean the bathroom');
    await page.getByLabel('Name').fill('Clean the big bathroom');
    await page.getByLabel('Repeats').selectOption({ label: 'On days of the week' });
    await page.getByRole('button', { name: 'Saturday' }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      page.getByRole('heading', { name: 'Clean the big bathroom', level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Details' }).getByText('Every Saturday'),
    ).toBeVisible();

    // Archive it, and it leaves the list. Restore it, and it is back.
    await page.getByRole('button', { name: 'More for Clean the big bathroom' }).click();
    await page.getByRole('menuitem', { name: 'Archive chore' }).click();
    await expect(page.getByText('This chore is archived.')).toBeVisible();
    await page.goto('/chores');
    await expect(page.getByText('Start with some common chores')).toBeVisible();
    await page.goto('/chores?archived=true');
    await page.getByRole('link', { name: /Clean the big bathroom/ }).click();
    await page.getByRole('button', { name: 'Restore chore' }).first().click();
    await expect(page.getByText('This chore is archived.')).toHaveCount(0);
    await page.goto('/chores');
    await expect(page.getByRole('link', { name: /Clean the big bathroom/ })).toBeVisible();
  });

  test('the form says what needs fixing', async ({ page, household, signIn }) => {
    await signIn(household.admin);
    await page.goto('/chores/new');
    await page.getByLabel('Repeats').selectOption({ label: 'On days of the week' });
    await page.getByRole('button', { name: 'Add chore' }).click();
    await expect(page.getByText('Enter a name')).toBeVisible();
    await expect(page.getByText('Pick at least one day of the week')).toBeVisible();
    await expect(page.getByText('2 things need fixing above.')).toBeVisible();
    await expect(page).toHaveURL(/\/chores\/new$/);
  });
});

test.describe('checking off', () => {
  test('one press checks a chore off, and Undo puts it back', async ({
    page,
    household,
    signIn,
  }) => {
    await household.addChore({
      name: 'Take out the bins',
      assignmentKind: 'FIXED',
      ownerMemberId: household.admin.id,
    });
    await signIn(household.admin);

    const mine = page.getByRole('region', { name: /Yours, Tim/ });
    await expect(mine.getByRole('link', { name: /Take out the bins/ })).toBeVisible();
    await mine.getByRole('button', { name: 'Check off Take out the bins' }).click();

    await expect(page.getByText('Done: Take out the bins')).toBeVisible();
    await expect(mine.getByText('Nothing of yours is due today.')).toBeVisible();
    const done = page.getByRole('region', { name: 'Done today' });
    await expect(done.getByText('Take out the bins')).toBeVisible();
    await expect(done.getByText('Tim', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(mine.getByRole('link', { name: /Take out the bins/ })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Done today' })).toHaveCount(0);
  });

  test('a chore done together is credited to both, with the time split', async ({
    page,
    household,
    signIn,
  }) => {
    await household.addMember('Timberly');
    const chore = await household.addChore({
      name: 'Deep clean the kitchen',
      estimatedMinutes: 60,
    });
    await signIn(household.admin);
    await page.goto(`/chores/${chore.id}`);

    await page.getByRole('button', { name: 'Check off another way' }).click();
    const sheet = page.getByRole('dialog', { name: 'Check off Deep clean the kitchen' });
    await sheet.getByRole('checkbox', { name: 'Timberly' }).check();
    await expect(sheet.getByText('The time is split evenly: 30 min each.')).toBeVisible();

    // The minutes are tucked away until asked for.
    await expect(sheet.getByLabel('Minutes it took')).toHaveCount(0);
    await sheet.getByRole('button', { name: 'More options' }).click();
    await sheet.getByLabel('Minutes it took').fill('80');
    await sheet.getByRole('button', { name: 'Done together' }).click();

    await expect(sheet).toHaveCount(0);
    const history = page.getByRole('region', { name: 'History' });
    await expect(history.getByText('Tim and Timberly')).toBeVisible();
    await expect(history.getByText('1 hr 20 min timed')).toBeVisible();
    await expect(history.getByText('Done together')).toBeVisible();

    // The report gives each of them half.
    await page.goto('/reports');
    const byPerson = page.getByRole('region', { name: 'By person' });
    await expect(byPerson.getByRole('row', { name: /^Tim / })).toContainText('40 min');
    await expect(byPerson.getByRole('row', { name: /Timberly/ })).toContainText('40 min');
  });

  test('a rotating chore passes to the next person', async ({ page, household, signIn }) => {
    const timberly = await household.addMember('Timberly');
    const chore = await household.addChore({
      name: 'Vacuum',
      intervalUnit: 'DAY',
      recurrenceBasis: 'DUE_DATE',
      startDate: household.day(-1),
      assignmentKind: 'ROTATING',
      rotationRule: 'IN_TURN',
      rotationMemberIds: [household.admin.id, timberly.id],
    });
    await signIn(household.admin);
    await page.goto(`/chores/${chore.id}`);
    await expect(page.getByText('1 day late')).toBeVisible();
    await expect(page.getByText('Your turn')).toBeVisible();

    // A day that was missed does not pile up: the next one is tomorrow's.
    await page.getByRole('button', { name: 'Mark as done' }).click();
    await expect(page.getByText('Due tomorrow')).toBeVisible();
    await expect(page.getByText('Timberly’s turn')).toBeVisible();
  });

  test('parts are ticked along the way and clear when the chore is done', async ({
    page,
    household,
    signIn,
  }) => {
    const chore = await household.addChore({
      name: 'Clean the bathroom',
      subtasks: [{ name: 'Toilet' }, { name: 'Sink', notes: 'Glass cleaner is under the sink.' }],
    });
    await signIn(household.admin);
    await page.goto(`/chores/${chore.id}`);

    const parts = page.getByRole('region', { name: 'Parts' });
    await expect(parts.getByText('Glass cleaner is under the sink.')).toBeVisible();
    await parts.getByRole('checkbox', { name: /Toilet/ }).check();
    await expect(parts.getByText('1 of 2 ticked')).toBeVisible();

    // Done works with a part left unticked.
    await page.getByRole('button', { name: 'Mark as done' }).click();
    await expect(parts.getByText('0 of 2 ticked')).toBeVisible();
    // The page now says it is done, and pressing again is worded as doing it again.
    await expect(page.getByText('Done today by Tim')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark as done again' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark as done', exact: true })).toHaveCount(0);
    await expect(parts.getByRole('checkbox', { name: /Toilet/ })).not.toBeChecked();

    // Parts can be added, renamed, and removed.
    await parts.getByRole('button', { name: 'Add a part' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add a part' });
    await sheet.getByLabel('Name').fill('Floor');
    await sheet.getByLabel('Estimated minutes').fill('10');
    await sheet.getByRole('button', { name: 'Add part' }).click();
    await expect(parts.getByText('0 of 3 ticked')).toBeVisible();

    await parts.getByRole('button', { name: 'Edit parts' }).click();
    await parts.getByRole('button', { name: 'Delete Sink' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete the part “Sink”?' });
    await expect(confirm.getByText(/Its notes go with it/)).toBeVisible();
    await confirm.getByRole('button', { name: 'Delete part' }).click();
    await expect(parts.getByRole('checkbox', { name: /Sink/ })).toHaveCount(0);
    await expect(parts.getByText('0 of 2 ticked')).toBeVisible();
  });

  test('an entry in the history can be corrected or removed', async ({
    page,
    household,
    signIn,
  }) => {
    const chore = await household.addChore({
      name: 'Mow the lawn',
      estimatedMinutes: 30,
      startDate: household.day(-3),
    });
    await household.admin.api.post(`/chores/${chore.id}/completions`, {
      doneOn: household.day(-2),
    });
    await signIn(household.admin);
    await page.goto(`/chores/${chore.id}`);

    const history = page.getByRole('region', { name: 'History' });
    await expect(history.getByText('2 days ago')).toBeVisible();
    await expect(history.getByText('30 min estimated')).toBeVisible();

    await history.getByRole('button', { name: /More for the entry/ }).click();
    await page.getByRole('menuitem', { name: 'Edit date or minutes' }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit this entry' });
    await sheet.getByLabel('Done on').fill(household.day(-1));
    await sheet.getByLabel('Minutes it took').fill('45');
    await sheet.getByRole('button', { name: 'Save entry' }).click();
    await expect(history.getByText('Yesterday')).toBeVisible();
    await expect(history.getByText('45 min timed')).toBeVisible();

    await history.getByRole('button', { name: /More for the entry/ }).click();
    await page.getByRole('menuitem', { name: 'Remove entry' }).click();
    await expect(history.getByText('Not done yet.')).toBeVisible();
  });
});

test('a chore for someone who does not sign in shows on everyone’s Today', async ({
  page,
  household,
  signIn,
}) => {
  const timberly = await household.addMember('Timberly');
  const robin = await household.admin.api.post('/members', { displayName: 'Robin' });
  await household.addChore({
    name: 'Feed the cat',
    assignmentKind: 'FIXED',
    ownerMemberId: robin.id,
  });

  // Either parent sees it, under Robin's name, and can check it off for Robin.
  await signIn(timberly);
  const robins = page.getByRole('region', { name: 'Robin’s' });
  await expect(robins.getByRole('link', { name: /Feed the cat/ })).toBeVisible();
  await page.getByRole('button', { name: 'More for Feed the cat' }).click();
  await page.getByRole('menuitem', { name: 'Check off another way' }).click();
  const sheet = page.getByRole('dialog', { name: 'Check off Feed the cat' });
  await sheet.getByRole('checkbox', { name: /Timberly/ }).uncheck();
  await sheet.getByRole('checkbox', { name: 'Robin' }).check();
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();

  await expect(robins).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Done today' }).getByText('Robin')).toBeVisible();
});

test.describe('putting a chore off', () => {
  test('snoozing moves it to a later day, and can be stopped', async ({
    page,
    household,
    signIn,
  }) => {
    const chore = await household.addChore({ name: 'Wash the car' });
    await signIn(household.admin);
    await page.goto(`/chores/${chore.id}`);
    await expect(page.getByText('Due today')).toBeVisible();

    await page.getByRole('button', { name: 'Snooze' }).click();
    await page
      .getByRole('dialog', { name: 'Snooze Wash the car' })
      .getByRole('button', { name: 'Tomorrow' })
      .click();
    await expect(page.getByText(/^Snoozed until /)).toBeVisible();
    await expect(page.getByText('Snoozed to Tomorrow')).toBeVisible();

    // It has left Today.
    await page.goto('/');
    await expect(page.getByRole('link', { name: /Wash the car/ })).toHaveCount(0);

    await page.goto(`/chores/${chore.id}`);
    await page.getByRole('button', { name: 'Stop snoozing' }).click();
    await expect(page.getByText('Due today')).toBeVisible();
  });

  test('skipping moves on to the next time without counting it as done', async ({
    page,
    household,
    signIn,
  }) => {
    const chore = await household.addChore({
      name: 'Water the garden',
      recurrenceBasis: 'DUE_DATE',
    });
    await signIn(household.admin);
    await page.goto(`/chores/${chore.id}`);

    await page.getByRole('button', { name: 'Skip this time' }).click();
    await expect(page.getByText('Skipped: Water the garden')).toBeVisible();
    await expect(page.getByText('Due today')).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: 'History' }).getByText('Not done yet.'),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByText('Due today')).toBeVisible();
  });
});
