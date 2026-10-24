import { expect, expectSignedInAs, test } from '../support/fixtures.ts';

test.describe('household settings', () => {
  test('an admin adds a member who does not sign in, and checks a chore off for them', async ({
    page,
    household,
    signIn,
  }) => {
    await household.addChore({ name: 'Tidy the toys' });
    await signIn(household.admin);
    await page.goto('/household');

    const members = page.getByRole('region', { name: 'Members' });
    await members.getByLabel('Add someone who will not sign in').fill('Robin');
    await members.getByRole('button', { name: 'Add member' }).click();
    await expect(members.getByText('Does not sign in')).toBeVisible();

    await page.goto('/');
    await page.getByRole('button', { name: 'More for Tidy the toys' }).click();
    await page.getByRole('menuitem', { name: 'Check off another way' }).click();
    const sheet = page.getByRole('dialog', { name: 'Check off Tidy the toys' });
    await sheet.getByRole('checkbox', { name: /Tim/ }).uncheck();
    await sheet.getByRole('checkbox', { name: 'Robin' }).check();
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();

    const done = page.getByRole('region', { name: 'Done today' });
    await expect(done.getByText('Robin')).toBeVisible();
  });

  test('the target split must add up to 100, and shows in the fair share report', async ({
    page,
    household,
    signIn,
  }) => {
    const timberly = await household.addMember('Timberly');
    const chore = await household.addChore({ name: 'Vacuum', estimatedMinutes: 30 });
    await timberly.api.post(`/chores/${chore.id}/completions`, {});
    await signIn(household.admin);
    await page.goto('/household');

    const split = page.getByRole('region', { name: 'Target split' });
    await split.getByLabel('Tim').fill('70');
    await split.getByLabel('Timberly').fill('20');
    await expect(split.getByText('Adds up to 90%. It needs to be 100%.')).toBeVisible();
    await expect(split.getByRole('button', { name: 'Save target split' })).toBeDisabled();
    await split.getByLabel('Timberly').fill('30');
    await split.getByRole('button', { name: 'Save target split' }).click();
    await expect(page.getByText('Target split saved')).toBeVisible();

    await page.goto('/reports?tab=split');
    const share = page.getByRole('region', { name: 'Share of the time' });
    await expect(share.getByText('Target 70%')).toBeVisible();
    await expect(share.getByText('70 points under')).toBeVisible();
    await expect(share.getByText('70 points over')).toBeVisible();
  });

  test('a member cannot change the household, but can see it', async ({
    page,
    household,
    signIn,
  }) => {
    const timberly = await household.addMember('Timberly');
    await signIn(timberly);
    await page.goto('/household');
    await expect(
      page.getByRole('region', { name: 'Household' }).getByText(household.name),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save household' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Invite link' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /More for/ })).toHaveCount(0);
  });

  test('removing a member asks first, says what it does, and replaces the invite link', async ({
    page,
    household,
    signIn,
  }) => {
    const timberly = await household.addMember('Timberly');
    const chore = await household.addChore({
      name: 'Iron the shirts',
      assignmentKind: 'FIXED',
      ownerMemberId: timberly.id,
    });
    await signIn(household.admin);
    await page.goto('/household');
    const oldLink = await page
      .getByRole('textbox', { name: 'Link to join this household' })
      .inputValue();

    await page.getByRole('button', { name: 'More for Timberly' }).click();
    await page.getByRole('menuitem', { name: 'Remove from household' }).click();
    const confirm = page.getByRole('dialog', { name: 'Remove Timberly from the household?' });
    await expect(
      confirm.getByText('Chores that were theirs alone become open to anyone.'),
    ).toBeVisible();

    // Cancel changes nothing.
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toHaveCount(0);
    expect((await household.admin.api.get(`/chores/${chore.id}`)).assignmentKind).toBe('FIXED');

    await page.getByRole('button', { name: 'More for Timberly' }).click();
    await page.getByRole('menuitem', { name: 'Remove from household' }).click();
    await confirm.getByRole('button', { name: 'Remove Timberly' }).click();
    await expect(page.getByText('Timberly was removed. The invite link was replaced.')).toBeVisible();

    const members = page.getByRole('region', { name: 'Members' });
    await expect(members.getByRole('heading', { name: 'Removed' })).toBeVisible();
    expect((await household.admin.api.get(`/chores/${chore.id}`)).assignmentKind).toBe('ANYONE');
    await expect(
      page.getByRole('textbox', { name: 'Link to join this household' }),
    ).not.toHaveValue(oldLink);

    // Her session is over.
    await expect(timberly.api.get('/auth/me')).rejects.toThrow(/401/);

    // She can be brought back as a member, though her chores stay as they now are.
    await members.getByRole('button', { name: 'Bring back' }).click();
    await expect(members.getByRole('heading', { name: 'Removed' })).toHaveCount(0);
    expect((await household.admin.api.get(`/chores/${chore.id}`)).assignmentKind).toBe('ANYONE');
  });
});

test.describe('personal settings', () => {
  test('changes a name and a password', async ({ page, household, signIn }) => {
    await signIn(household.admin);
    await page.goto('/settings');

    const you = page.getByRole('region', { name: 'You' });
    await you.getByLabel('Your name').fill('Timmy');
    await you.getByRole('button', { name: 'Save name' }).click();
    await expect(page.getByText('Name saved')).toBeVisible();

    const password = page.getByRole('region', { name: 'Password' });
    await password.getByLabel('Current password').fill('the wrong one');
    await password.getByLabel('New password').fill('another long password');
    await password.getByRole('button', { name: 'Change password' }).click();
    await expect(password.getByText('Your current password is not right')).toBeVisible();
    await password.getByLabel('Current password').fill(household.admin.password);
    await password.getByRole('button', { name: 'Change password' }).click();
    await expect(
      page.getByText('Password changed. Your other devices were signed out.'),
    ).toBeVisible();

    // The new name shows at once, without a reload.
    await expectSignedInAs(page, 'Timmy');
  });

  test('while someone is away, a shared chore skips their turn', async ({
    page,
    household,
    signIn,
  }) => {
    const timberly = await household.addMember('Timberly');
    const chore = await household.addChore({
      name: 'Cook dinner',
      intervalUnit: 'DAY',
      recurrenceBasis: 'DUE_DATE',
      assignmentKind: 'ROTATING',
      rotationRule: 'IN_TURN',
      rotationMemberIds: [household.admin.id, timberly.id],
    });
    await signIn(household.admin);
    await page.goto(`/chores/${chore.id}`);
    await expect(page.getByText('Your turn')).toBeVisible();

    await page.goto('/settings');
    const away = page.getByRole('region', { name: 'Away dates' });
    await expect(away.getByText('Nobody has away dates coming up.')).toBeVisible();
    await away.getByLabel('First day away').fill(household.today);
    await away.getByLabel('Last day away').fill(household.day(3));
    await away.getByRole('button', { name: 'Add away dates' }).click();
    await expect(away.getByText('Away now')).toBeVisible();

    await page.goto(`/chores/${chore.id}`);
    await expect(page.getByText('Timberly’s turn')).toBeVisible();

    await page.goto('/settings');
    await page
      .getByRole('region', { name: 'Away dates' })
      .getByRole('button', { name: /Remove away dates for Tim/ })
      .click();
    await expect(
      page
        .getByRole('region', { name: 'Away dates' })
        .getByText('Nobody has away dates coming up.'),
    ).toBeVisible();
  });

  test('Google Calendar is offered only when the server has it set up', async ({
    page,
    household,
    signIn,
  }) => {
    await signIn(household.admin);
    await page.goto('/settings');
    const google = page.getByRole('region', { name: 'Google Calendar' });
    await expect(
      google.getByText(/Google Calendar is not set up on this copy of Chores/),
    ).toBeVisible();
    await expect(google.getByRole('link', { name: 'Connect Google Calendar' })).toHaveCount(0);
  });
});

test.describe('lists', () => {
  test('adds, renames, and removes an area, and adds a project and a preset', async ({
    page,
    household,
    signIn,
  }) => {
    await signIn(household.admin);
    await page.goto('/lists');

    const areas = page.getByRole('region', { name: 'Areas' });
    await areas.getByLabel('New area').fill('Garden');
    await areas.getByRole('button', { name: 'Add area' }).click();
    await expect(areas.getByText('Garden', { exact: true })).toBeVisible();

    await areas.getByRole('button', { name: 'Rename Garden' }).click();
    const rename = page.getByRole('dialog', { name: 'Rename Garden' });
    await rename.getByLabel('Name').fill('Back garden');
    await rename.getByRole('button', { name: 'Save name' }).click();
    await expect(areas.getByText('Back garden', { exact: true })).toBeVisible();

    await areas.getByRole('button', { name: 'Move Back garden up' }).click();
    await expect(areas.getByRole('listitem').nth(5)).toContainText('Back garden');

    await areas.getByRole('button', { name: 'Delete Back garden' }).click();
    await page
      .getByRole('dialog', { name: 'Delete the area “Back garden”?' })
      .getByRole('button', { name: 'Delete area' })
      .click();
    await expect(areas.getByText('Back garden', { exact: true })).toHaveCount(0);

    const presets = page.getByRole('region', { name: 'Repeat presets' });
    await presets.getByRole('button', { name: 'Add a preset' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add a preset' });
    await sheet.getByLabel('Every').fill('10');
    await sheet.getByLabel('Unit').selectOption({ label: 'days' });
    await sheet.getByRole('button', { name: 'Add preset' }).click();
    await expect(presets.getByText('Every 10 days')).toBeVisible();

    // Projects are made in Projects now; the Lists page points there.
    await page
      .getByRole('region', { name: 'Projects' })
      .getByRole('link', { name: 'Open Projects' })
      .click();
    await page.getByRole('link', { name: 'New project' }).first().click();
    await page.getByLabel('Name').fill('Spring clean');
    await page.getByRole('button', { name: 'Add project' }).click();
    await expect(page.getByRole('heading', { name: 'Spring clean' })).toBeVisible();

    // The new preset and project are offered when adding a chore.
    await page.goto('/chores/new');
    await expect(page.getByRole('button', { name: 'Every 10 days' })).toBeVisible();
    await expect(page.getByLabel('Project')).toContainText('Spring clean');
  });
});
