import type { Page } from '@playwright/test';
import { BASE_URL, PASSWORD, PROJECTS_URL } from '../support/env.ts';
import { expect, test, type Household } from '../support/fixtures.ts';

/** A chore due today, and a project with a step for today, one late, and one later on. */
async function plan(household: Household) {
  const chore = await household.addChore({ name: 'Vacuum the hall' });
  const project = (await household.admin.api.post('/projects', {
    name: 'Paint the hall',
    steps: [
      { name: 'Tape the edges', plannedOn: household.today, memberIds: [household.admin.id] },
      { name: 'Buy the paint', plannedOn: household.day(-2) },
      { name: 'Second coat', plannedOn: household.day(3) },
    ],
  })) as { id: string; steps: { id: string; name: string }[] };
  return { chore, project };
}

async function signInToProjects(page: Page, household: Household) {
  await page.goto(`${PROJECTS_URL}/`);
  await page.getByLabel('Email').fill(household.admin.email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
}

test.describe('Today and the calendar, shared by Chores and Projects', () => {
  test('Today in Projects has chores and project steps; a chore opens here and is edited in Chores', async ({
    page,
    household,
  }) => {
    const { chore } = await plan(household);
    await signInToProjects(page, household);

    await page.getByRole('link', { name: 'Today' }).first().click();
    const steps = page.getByRole('list', { name: 'Project steps for today' });
    await expect(steps.getByRole('listitem')).toHaveCount(2);
    await expect(steps).toContainText('Tape the edges');
    await expect(steps).toContainText('Buy the paint');
    await expect(steps).toContainText('2 days late');
    await expect(page.getByText('Second coat')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'For anyone' })).toContainText('Vacuum the hall');

    // A step is ticked off right here.
    await steps.getByRole('checkbox', { name: 'Buy the paint done' }).check();
    await expect(steps.getByRole('listitem')).toHaveCount(1);

    // A chore opens here, as in Chores; changing it is done in Chores.
    await page
      .getByRole('link', { name: /Vacuum the hall/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { name: 'Vacuum the hall' })).toBeVisible();
    expect(new URL(page.url()).host).toBe(new URL(PROJECTS_URL).host);
    await expect(page.getByRole('link', { name: 'Edit in Chores' })).toHaveAttribute(
      'href',
      `${BASE_URL}/chores/${chore.id}/edit`,
    );
    await expect(page.getByRole('button', { name: /More for/ })).toHaveCount(0);
  });

  test('the calendar shows chores and steps, and switches between them', async ({
    page,
    household,
  }) => {
    await plan(household);
    await signInToProjects(page, household);
    await page.goto(`${PROJECTS_URL}/calendar?view=agenda`);

    await expect(page.getByRole('link', { name: /Tape the edges/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Second coat/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Vacuum the hall/ }).first()).toBeVisible();
    // The late step is with the late chores.
    await expect(page.getByRole('region', { name: 'Late' })).toContainText('Buy the paint');

    await page.getByRole('radio', { name: 'Projects' }).click();
    await expect(page.getByRole('radio', { name: 'Projects' })).toBeChecked();
    await expect(page.getByRole('link', { name: /Vacuum the hall/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Tape the edges/ })).toBeVisible();

    await page.getByRole('radio', { name: 'Chores' }).click();
    await expect(page.getByRole('link', { name: /Tape the edges/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Vacuum the hall/ }).first()).toBeVisible();

    // A step opens its project, at the step.
    await page.getByRole('radio', { name: 'All' }).click();
    await page.getByRole('link', { name: /Tape the edges/ }).click();
    await expect(page.getByRole('heading', { name: 'Paint the hall' })).toBeVisible();
  });

  test('Chores shows project steps too, and they open in Projects', async ({
    page,
    household,
    signIn,
  }) => {
    const { project } = await plan(household);
    const tape = project.steps.find((step) => step.name === 'Tape the edges');
    await signIn(household.admin);

    await page.goto('/');
    const steps = page.getByRole('list', { name: 'Project steps for today' });
    await expect(steps).toContainText('Tape the edges');
    await expect(steps.getByRole('link', { name: /Tape the edges/ })).toHaveAttribute(
      'href',
      `${PROJECTS_URL}/${project.id}#step-${tape?.id}`,
    );

    await page.goto('/calendar?view=agenda');
    await expect(page.getByRole('link', { name: /Tape the edges/ })).toHaveAttribute(
      'href',
      `${PROJECTS_URL}/${project.id}#step-${tape?.id}`,
    );
    await expect(page.getByRole('radiogroup', { name: 'Show' })).toBeVisible();
  });

  test('on a phone, Projects has Today, Projects, Calendar, and To buy, and the rest under More', async ({
    page,
    household,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInToProjects(page, household);
    const tabs = page.getByRole('navigation', { name: 'Main' }).last();
    await expect(tabs.getByRole('link')).toHaveText([
      'Today',
      'Projects',
      'Calendar',
      'To buy',
      'More',
    ]);

    await tabs.getByRole('link', { name: 'More' }).click();
    const more = page.getByRole('navigation', { name: 'More' });
    await expect(more.getByRole('link', { name: /^Time/ })).toBeVisible();
    await expect(more.getByRole('link', { name: /^Reports/ })).toBeVisible();
  });
});
