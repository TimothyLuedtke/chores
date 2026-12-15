import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { PASSWORD, PROJECTS_URL } from '../support/env.ts';
import { expect, test } from '../support/fixtures.ts';

/** Runs the axe accessibility checks against the page once it has stopped moving. */
async function expectNoViolations(page: Page) {
  // A sheet fades in as it opens, and half-faded text reads as too little contrast.
  // Animations that never end, such as a spinner's, are not waited for.
  await page.evaluate(async () => {
    const ending = document
      .getAnimations()
      .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await Promise.allSettled(ending.map((animation) => animation.finished));
  });
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const summary = results.violations.map((violation) => ({
    rule: violation.id,
    help: violation.help,
    nodes: violation.nodes.map((node) => node.target.join(' ')).slice(0, 5),
  }));
  expect(summary).toEqual([]);
}

test.describe('accessibility', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the main screens pass automated checks in ${scheme} mode`, async ({
      page,
      household,
      signIn,
    }) => {
      test.slow();
      await page.emulateMedia({ colorScheme: scheme });
      const timberly = await household.addMember('Timberly');
      const chore = await household.addChore({
        name: 'Clean the bathroom',
        estimatedMinutes: 30,
        startDate: household.day(-2),
        assignmentKind: 'ROTATING',
        rotationRule: 'IN_TURN',
        rotationMemberIds: [household.admin.id, timberly.id],
        subtasks: [{ name: 'Toilet' }, { name: 'Sink' }],
      });
      await household.addChore({ name: 'Water the plants' });
      const done = await household.addChore({ name: 'Take out the bins', intervalUnit: 'DAY' });
      await timberly.api.post(`/chores/${done.id}/completions`, {});

      await page.goto('/login');
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      await expectNoViolations(page);

      await signIn(household.admin);
      for (const [path, heading] of [
        ['/', /Yours, Tim/],
        ['/chores', 'Chores'],
        [`/chores/${chore.id}`, 'Clean the bathroom'],
        ['/chores/new', 'New chore'],
        ['/areas', 'By area'],
        ['/tags', 'By tag'],
        ['/calendar?view=month&done=1&proj=1', 'Calendar'],
        ['/calendar?view=week&done=1&proj=1', 'Calendar'],
        ['/calendar?view=agenda&done=1&proj=1', 'Calendar'],
        ['/reports', 'Reports'],
        ['/reports?tab=split', 'Reports'],
        ['/reports?tab=ahead', 'Reports'],
        ['/settings', 'Settings'],
        ['/household', 'Household'],
        ['/lists', 'Lists'],
      ] as const) {
        await page.goto(path);
        await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expectNoViolations(page);
      }

      // And the two sheets used most.
      await page.goto(`/chores/${chore.id}`);
      await page.getByRole('button', { name: 'Check off another way' }).click();
      await page.getByRole('button', { name: 'More options' }).click();
      await expect(page.getByLabel('Minutes it took')).toBeVisible();
      await expectNoViolations(page);
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page.goto('/calendar');
      await page.getByRole('button', { name: /^Filters/ }).click();
      await expect(page.getByRole('dialog', { name: 'Calendar filters' })).toBeVisible();
      await expectNoViolations(page);
    });
  }

  test('the Projects screens pass automated checks', async ({ page, household }) => {
    // As above: many screens, each taking a second or two to check on a small machine.
    test.slow();
    const project = (await household.admin.api.post('/projects', {
      name: 'Set up the homelab',
      notes: 'A mini PC under the desk.',
      steps: [
        // One late and one for today, so Coming up and the red "late" are checked too.
        {
          name: 'Wire the rack',
          estimatedMinutes: 120,
          notes: 'Behind the building router.',
          plannedOn: household.day(-2),
          memberIds: [household.admin.id],
        },
        { name: 'Set up backups', plannedOn: household.today },
      ],
      supplies: [
        { name: '8 TB drive', quantity: '4', store: 'https://example.com/drive', costCents: 15999 },
        { name: 'Cable ties', store: 'Home Depot' },
      ],
    })) as { id: string };
    await household.admin.api.post('/timers', { projectId: project.id });
    const template = (await household.admin.api.post(`/projects/${project.id}/copy`, {
      asTemplate: true,
      name: 'Homelab template',
    })) as { id: string };

    await page.goto(`${PROJECTS_URL}/login`);
    await expectNoViolations(page);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
    for (const [path, heading] of [
      ['/', 'Projects'],
      [`/${project.id}`, 'Set up the homelab'],
      [`/${project.id}/edit`, 'Edit project'],
      ['/new', 'New project'],
      [`/${template.id}`, 'Homelab template'],
      ['/time', 'Time'],
      ['/today', /\w+day, \w+ \d+/],
      ['/calendar?view=month', 'Calendar'],
      ['/calendar?view=agenda', 'Calendar'],
      ['/to-buy', 'To buy'],
      ['/areas', 'By area'],
      ['/tags', 'By tag'],
      ['/lists', 'Lists'],
      ['/household', 'Household'],
      ['/to-buy?by=where', 'To buy'],
      ['/reports?by=time', 'Reports'],
    ] as const) {
      await page.goto(`${PROJECTS_URL}${path}`);
      await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoViolations(page);
    }

    // Search results, with their marked words.
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByRole('searchbox', { name: 'Search projects' }).fill('building router');
    await expect(page.getByRole('list', { name: 'Found inside projects' })).toBeVisible();
    await expectNoViolations(page);
  });
});
