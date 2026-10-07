import { OWNER, PASSWORD } from '../support/env.ts';
import { expect, expectSignedInAs, test } from '../support/fixtures.ts';

test.describe('signing in', () => {
  test('a wrong password is refused, and the right one opens Today', async ({
    page,
    household,
  }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill('not the password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('That email and password do not match an account.')).toBeVisible();

    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expectSignedInAs(page, 'Tim');
    await expect(page).toHaveURL(/\/$/);
  });

  test('a signed-out visitor is taken back to the page they asked for', async ({
    page,
    household,
  }) => {
    await page.goto('/reports?tab=split');
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/reports\?tab=split$/);
    await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
  });

  test('signing out ends the session', async ({ page, household, signIn }) => {
    await signIn(household.admin);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/chores');
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('invitations', () => {
  test('the owner invites a new household, whose admin then invites a partner', async ({
    page,
    browser,
  }) => {
    // The owner makes a sign-up link.
    await page.goto('/login');
    await page.getByLabel('Email').fill(OWNER.email);
    await page.getByLabel('Password').fill(OWNER.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('link', { name: 'Household' }).click();
    await page.getByRole('button', { name: 'Make a sign-up link' }).click();
    const signupLink = await page.getByRole('textbox', { name: 'Sign-up link' }).inputValue();
    expect(signupLink).toMatch(/\/signup\/[\w-]+$/);

    // Someone new uses it to set up their household.
    const stamp = Date.now().toString(36);
    const tim = await (await browser.newContext()).newPage();
    await tim.goto(signupLink);
    await expect(tim.getByRole('heading', { name: 'Set up your household' })).toBeVisible();
    await tim.getByRole('button', { name: 'Create account and household' }).click();
    await expect(tim.getByText('Enter your name')).toBeVisible();
    await tim.getByLabel('Your name').fill('Tim');
    await tim.getByLabel('Email').fill(`tim-${stamp}@example.com`);
    await tim.getByLabel('Password').fill(PASSWORD);
    await tim.getByLabel('Household name').fill('Juniper Lane');
    await tim.getByRole('button', { name: 'Create account and household' }).click();

    // A household with no chores is offered a starter set.
    await expect(tim.getByRole('heading', { name: 'Start with some common chores' })).toBeVisible();
    await expect(tim.getByText('Juniper Lane')).toBeVisible();

    // The link works once.
    const again = await (await browser.newContext()).newPage();
    await again.goto(signupLink);
    await expect(again.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();

    // The new admin shares the household's invite link, and a partner joins.
    await tim.getByRole('link', { name: 'Household' }).click();
    const joinLink = await tim
      .getByRole('textbox', { name: 'Link to join this household' })
      .inputValue();
    expect(joinLink).toMatch(/\/join\/[\w-]+$/);

    const timberly = await (await browser.newContext()).newPage();
    await timberly.goto(joinLink);
    await expect(timberly.getByRole('heading', { name: 'Join Juniper Lane' })).toBeVisible();
    await timberly.getByLabel('Your name').fill('Timberly');
    await timberly.getByLabel('Email').fill(`timberly-${stamp}@example.com`);
    await timberly.getByLabel('Password').fill(PASSWORD);
    await timberly.getByRole('button', { name: 'Create account and join' }).click();
    await expectSignedInAs(timberly, 'Timberly');
    await expect(
      timberly.getByRole('heading', { name: 'Start with some common chores' }),
    ).toBeVisible();

    // Tim's open page hears about it and shows her without a reload.
    const members = tim.getByRole('region', { name: 'Members' });
    await expect(members.getByText('Timberly')).toBeVisible();

    // Replacing the link stops the old one.
    await tim.getByRole('button', { name: 'Replace with a new link' }).click();
    await expect(tim.getByText('New invite link made. The old one no longer works.')).toBeVisible();
    await again.goto(joinLink);
    await expect(again.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
  });

  test('an email that already has an account cannot sign up again', async ({ page, household }) => {
    const invite = await household.admin.api.get('/household/invite');
    await page.goto(`/join/${invite.token}`);
    await page.getByLabel('Your name').fill('Tim again');
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account and join' }).click();
    await expect(
      page.getByText('That email already has an account. Sign in instead.'),
    ).toBeVisible();
  });
});

test('an admin makes a reset link, and the member chooses a new password', async ({
  page,
  household,
  signIn,
  browser,
}) => {
  const timberly = await household.addMember('Timberly');
  await signIn(household.admin);
  await page.getByRole('link', { name: 'Household' }).click();
  await page.getByRole('button', { name: 'More for Timberly' }).click();
  await page.getByRole('menuitem', { name: 'Make a password reset link' }).click();
  const resetLink = await page.getByRole('textbox', { name: 'Password reset link' }).inputValue();
  expect(resetLink).toMatch(/\/reset\/[\w-]+$/);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(resetLink);
  await expect(visitor.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await visitor.getByLabel('New password').fill('short');
  await visitor.getByRole('button', { name: 'Change password' }).click();
  await expect(visitor.getByText('Use at least 10 characters')).toBeVisible();
  await visitor.getByLabel('New password').fill('a brand new password');
  await visitor.getByRole('button', { name: 'Change password' }).click();
  await expect(
    visitor.getByText('Password changed. Sign in with your new password.'),
  ).toBeVisible();

  // The old password no longer works, and the new one does.
  await visitor.getByLabel('Email').fill(timberly.email);
  await visitor.getByLabel('Password').fill(PASSWORD);
  await visitor.getByRole('button', { name: 'Sign in' }).click();
  await expect(visitor.getByText('That email and password do not match an account.')).toBeVisible();
  await visitor.getByLabel('Password').fill('a brand new password');
  await visitor.getByRole('button', { name: 'Sign in' }).click();
  await expectSignedInAs(visitor, 'Timberly');

  // A used link is dead.
  await visitor.goto(resetLink);
  await expect(visitor.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});
