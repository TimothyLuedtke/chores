import { BASE_URL, PASSWORD, PROJECTS_URL } from '../support/env.ts';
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

  test('people are named on a project and its steps', async ({ page, household }) => {
    const sam = await household.addMember('Sam');
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

    // Whoever makes a project starts out on it.
    await page.getByRole('link', { name: 'New project' }).first().click();
    await page.getByLabel('Name').fill('Paint the hall');
    await page.getByLabel('Steps').fill('Tape the edges\nFirst coat');
    await expect(page.getByRole('button', { name: /\(you\)/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: 'Add project' }).click();
    await expect(page.getByRole('heading', { name: 'Paint the hall' })).toBeVisible();

    // Naming Sam on a step puts Sam on the project too.
    await page.getByRole('button', { name: 'Tape the edges', exact: true }).click();
    const step = page.getByRole('dialog', { name: 'Step' });
    await step.getByRole('button', { name: sam.name, exact: true }).click();
    await step.getByRole('button', { name: 'Save step' }).click();
    await expect(step).toBeHidden();
    await expect(page.getByRole('listitem').filter({ hasText: 'Tape the edges' })).toContainText(
      `Involved: ${sam.name}`,
    );
    await expect(page.getByRole('definition').filter({ hasText: sam.name })).toBeVisible();

    // Sam stays on the project while on a step.
    await page.getByRole('button', { name: 'Change who’s involved' }).click();
    const people = page.getByRole('dialog', { name: 'Who’s involved' });
    await expect(people.getByRole('button', { name: sam.name, exact: true })).toBeDisabled();
    await people.getByRole('button', { name: 'Cancel' }).click();

    await page.goto(`${PROJECTS_URL}/`);
    await expect(page.getByRole('listitem').filter({ hasText: 'Paint the hall' })).toContainText(
      sam.name,
    );
  });

  test("a project's steps are changed on its edit page", async ({ page, household }) => {
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

    await page.getByRole('link', { name: 'New project' }).first().click();
    await page.getByLabel('Name').fill('Paint the hall');
    await page.getByLabel('Steps').fill('Tape\nPaint\nClean up');
    await page.getByRole('button', { name: 'Add project' }).click();
    await expect(page.getByRole('heading', { name: 'Paint the hall' })).toBeVisible();

    await page.getByRole('button', { name: 'Project actions' }).click();
    await page.getByRole('menuitem', { name: 'Edit project' }).click();
    await page.getByRole('textbox', { name: 'Step 1', exact: true }).fill('Tape the edges');
    await page.getByRole('spinbutton', { name: 'Minutes for Paint' }).fill('60');
    await page.getByRole('button', { name: 'Move Paint up' }).click();
    await page.getByRole('button', { name: 'Remove Clean up' }).click();
    await expect(page.getByText('Taken out when you save')).toBeVisible();
    await page.getByRole('button', { name: 'Add a step' }).click();
    await expect(page.getByRole('textbox', { name: 'Step 3', exact: true })).toBeFocused();
    await page.keyboard.type('Second coat');
    await page.getByRole('button', { name: 'Save project' }).click();

    await expect(page.getByRole('heading', { name: 'Paint the hall' })).toBeVisible();
    const steps = page.getByRole('checkbox', { name: / done$/ });
    await expect(steps).toHaveCount(3);
    expect(
      await steps.evaluateAll((boxes) => boxes.map((box) => box.getAttribute('aria-label'))),
    ).toEqual(['Paint done', 'Tape the edges done', 'Second coat done']);
    await expect(
      page
        .getByRole('listitem')
        .filter({ hasText: /^Paint/ })
        .getByText('1 hr'),
    ).toBeVisible();
  });

  test('steps planned for a day show in Coming up, and can be ticked off there', async ({
    page,
    household,
  }) => {
    const sam = await household.addMember('Sam');
    await household.admin.api.post('/projects', {
      name: 'Paint the hall',
      steps: [
        { name: 'Tape the edges', plannedOn: household.day(-2), memberIds: [household.admin.id] },
        { name: 'First coat', plannedOn: household.day(1), memberIds: [sam.id] },
        { name: 'Second coat' },
      ],
    });
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    const comingUp = page.getByRole('list', { name: 'Steps coming up' });
    await expect(comingUp.getByRole('listitem')).toHaveCount(2);
    await expect(comingUp.getByRole('listitem').first()).toContainText('2 days late');
    await expect(comingUp.getByRole('listitem').nth(1)).toContainText('Tomorrow');

    // Mine: only the steps I am named on.
    await page.getByRole('radio', { name: 'Mine' }).click();
    await expect(page.getByRole('radio', { name: 'Mine' })).toBeChecked();
    await expect(comingUp.getByRole('listitem')).toHaveCount(1);
    await expect(comingUp).toContainText('Tape the edges');
    await comingUp.getByRole('checkbox', { name: 'Tape the edges done' }).check();
    await expect(page.getByText('Nothing planned for you this week.')).toBeVisible();
    await page.getByRole('radio', { name: 'Everyone' }).click();
    await expect(comingUp.getByRole('listitem')).toHaveCount(1);

    // A date set in the step sheet shows in the checklist.
    await comingUp.getByRole('link', { name: /First coat/ }).click();
    await page.getByRole('button', { name: 'Second coat', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Step' });
    await sheet.getByLabel('Planned for').fill(household.today);
    await sheet.getByRole('button', { name: 'Save step' }).click();
    await expect(sheet).toBeHidden();
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Second coat' }).first(),
    ).toContainText('Today');
  });

  test('a project is saved as a template, and new projects start from it', async ({
    page,
    household,
  }) => {
    await household.admin.api.post('/projects', {
      name: 'Paint a room',
      steps: [
        { name: 'Tape the edges', plannedOn: '2026-03-02', estimatedMinutes: 30 },
        { name: 'First coat', plannedOn: '2026-03-04' },
      ],
      supplies: [{ name: 'Paint', quantity: '2 L' }],
    });
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('link', { name: 'Paint a room', exact: true }).click();

    await page.getByRole('button', { name: 'Project actions' }).click();
    await page.getByRole('menuitem', { name: 'Save as template' }).click();
    const save = page.getByRole('dialog', { name: 'Save as template' });
    await save.getByLabel('Name').fill('Paint any room');
    await save.getByRole('button', { name: 'Save template' }).click();

    // The template: no timer, no ticks, no status, and a way to start from it.
    await expect(page.getByRole('heading', { name: 'Paint any room' })).toBeVisible();
    await expect(page.getByText('A template: plan it here')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Start timing/ })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /done$/ })).toHaveCount(0);
    await expect(page.getByRole('radiogroup', { name: 'Where it stands' })).toHaveCount(0);

    await page.goto(`${PROJECTS_URL}/`);
    await expect(page.getByRole('heading', { name: 'Templates' })).toBeVisible();
    await page.getByRole('link', { name: 'New project' }).first().click();
    await page.getByRole('button', { name: 'Paint any room' }).click();
    const start = page.getByRole('dialog', { name: 'Start a project' });
    await start.getByLabel('Name').fill('Paint the bedroom');
    await start.getByLabel('Starting on').fill(household.day(3));
    await start.getByRole('button', { name: 'Start project' }).click();

    await expect(page.getByRole('heading', { name: 'Paint the bedroom' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Tape the edges done' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Start timing Paint the bedroom' }),
    ).toBeVisible();
    // The days moved together: the first lands on the start day, the second two days on.
    const projects = (await household.admin.api.get('/projects')) as {
      id: string;
      name: string;
    }[];
    const bedroom = projects.find((p) => p.name === 'Paint the bedroom');
    const detail = (await household.admin.api.get(`/projects/${bedroom?.id}`)) as {
      steps: { plannedOn: string }[];
      supplies: { name: string }[];
    };
    expect(detail.steps.map((s) => s.plannedOn)).toEqual([household.day(3), household.day(5)]);
    expect(detail.supplies.map((s) => s.name)).toEqual(['Paint']);

    // And a plain duplicate.
    await page.getByRole('button', { name: 'Project actions' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await page
      .getByRole('dialog', { name: 'Duplicate' })
      .getByRole('button', { name: 'Duplicate' })
      .click();
    await expect(page.getByRole('heading', { name: 'Paint the bedroom (copy)' })).toBeVisible();
  });

  test('supplies say where to get them, and To buy gathers what is still to get', async ({
    page,
    household,
  }) => {
    await household.admin.api.post('/projects', {
      name: 'Paint the hall',
      supplies: [
        { name: 'Tape', store: 'Home Depot', costCents: 600 },
        { name: 'Brushes', quantity: '2' },
      ],
    });
    await household.admin.api.post('/projects', {
      name: 'Build a deck',
      supplies: [{ name: 'Screws', store: 'home depot', costCents: 1200 }],
    });
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    // Where is set in the supply's sheet.
    await page.getByRole('link', { name: 'Paint the hall', exact: true }).click();
    await page.getByRole('button', { name: /^Brushes/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Supply' });
    await sheet.getByLabel('Where').fill('https://www.example.com/brushes');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('At: example.com')).toBeVisible();

    await page.getByRole('link', { name: 'To buy' }).first().click();
    await expect(page.getByRole('heading', { name: 'To buy' })).toBeVisible();
    await expect(page.getByText('3 things to get · $18.00 (1 with no cost)')).toBeVisible();
    await expect(page.getByRole('link', { name: /example\.com/ })).toHaveAttribute(
      'href',
      'https://www.example.com/brushes',
    );

    await page.getByRole('radio', { name: 'Where' }).click();
    await expect(page.getByRole('heading', { name: 'Home Depot' })).toBeVisible();
    const homeDepot = page.getByRole('region', { name: 'Home Depot' });
    await expect(homeDepot.getByRole('checkbox')).toHaveCount(2);

    await homeDepot.getByRole('checkbox', { name: 'Got Screws' }).check();
    await expect(homeDepot.getByRole('checkbox')).toHaveCount(1);
    await expect(page.getByText('2 things to get · $6.00')).toBeVisible();
  });

  test('search finds words inside steps, supplies, and the log, and opens the project there', async ({
    page,
    household,
  }) => {
    const hall = (await household.admin.api.post('/projects', {
      name: 'Paint the hall',
      steps: [
        { name: 'First coat' },
        { name: 'Tape the edges', notes: 'Blue painters tape, not the green.' },
      ],
      supplies: [{ name: 'Paint', store: 'Home Depot', notes: 'Swiss coffee, eggshell' }],
    })) as { id: string };
    await household.admin.api.post(`/projects/${hall.id}/notes`, {
      text: 'Bought the blue tape at the hardware store.',
    });
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await page.getByRole('searchbox', { name: 'Search projects' }).fill('blue tape');
    const found = page.getByRole('list', { name: 'Found inside projects' });
    await expect(found.getByRole('listitem')).toHaveCount(2);
    await expect(found.getByRole('listitem').first()).toContainText('Step: Tape the edges');
    await expect(found.locator('mark').first()).toHaveText('Blue');

    await page.getByRole('searchbox', { name: 'Search projects' }).fill('swiss coffee');
    await expect(found.getByRole('listitem')).toHaveCount(1);
    await expect(found).toContainText('Supply: Paint');

    await page.getByRole('searchbox', { name: 'Search projects' }).fill('painters');
    await found.getByRole('link', { name: /Tape the edges/ }).click();
    await expect(page.getByRole('heading', { name: 'Paint the hall' })).toBeVisible();
    await expect(
      page.locator('li[id^="step-"]').filter({ hasText: 'Tape the edges' }),
    ).toBeFocused();

    await page.goto(`${PROJECTS_URL}/`);
    await page.getByRole('searchbox', { name: 'Search projects' }).fill('zebra stripes');
    await expect(page.getByText('Nothing matches “zebra stripes”.')).toBeVisible();
  });

  test('new areas and tags are made from the project form and the By area page', async ({
    page,
    household,
  }) => {
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await page.getByRole('link', { name: 'New project' }).first().click();
    await page.getByLabel('Name', { exact: true }).fill('Build a workbench');
    await page.getByRole('combobox', { name: 'Area' }).selectOption({ label: 'New area…' });
    await page.getByRole('textbox', { name: 'New area' }).fill('Workshop');
    await page.getByRole('button', { name: 'Add area' }).click();
    await expect(page.getByRole('combobox', { name: 'Area' })).toHaveValue(/.+/);
    await expect(page.getByRole('combobox', { name: 'Area' }).locator('option:checked')).toHaveText(
      'Workshop',
    );
    await page.getByRole('textbox', { name: 'New tag' }).fill('woodwork');
    await page.getByRole('button', { name: 'Add tag' }).click();
    await expect(page.getByRole('button', { name: 'woodwork', pressed: true })).toBeVisible();
    // Typed but never added: saving adds it all the same.
    await page.getByRole('textbox', { name: 'New tag' }).fill('Power tools');
    await page.getByRole('button', { name: 'Add project' }).click();

    await expect(page.getByRole('heading', { name: 'Build a workbench' })).toBeVisible();
    await expect(page.getByText('Workshop · woodwork, Power tools')).toBeVisible();

    await page.goto(`${PROJECTS_URL}/areas`);
    await expect(page.getByRole('heading', { name: 'By area' })).toBeVisible();
    const workshop = page.getByRole('region', { name: 'Workshop' });
    await expect(workshop.getByRole('link', { name: 'Build a workbench' })).toBeVisible();
    await page.getByLabel('New area').fill('Attic');
    await page.getByRole('button', { name: 'Add area' }).click();
    await expect(page.getByRole('region', { name: 'Attic' })).toContainText('Nothing under way.');

    await page.goto(`${PROJECTS_URL}/tags`);
    await expect(page.getByRole('region', { name: 'woodwork' })).toContainText('Build a workbench');
    await expect(page.getByRole('region', { name: 'Power tools' })).toContainText(
      'Build a workbench',
    );

    // Lists in Projects: areas and tags, without Chores' repeat presets.
    await page.goto(`${PROJECTS_URL}/lists`);
    await expect(page.getByRole('heading', { name: 'Areas' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Repeat presets' })).toHaveCount(0);
  });

  test('the Household page in Projects is the same household, worded for Projects', async ({
    page,
    household,
    signIn,
  }) => {
    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

    await page.goto(`${PROJECTS_URL}/household`);
    await expect(page.getByText('The same household as in Chores')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open it in Chores' })).toHaveAttribute(
      'href',
      `${BASE_URL}/household`,
    );
    // The target split is about chores, so it is set over there.
    await expect(page.getByRole('link', { name: 'Set it in Chores' })).toHaveAttribute(
      'href',
      `${BASE_URL}/household#split`,
    );
    await expect(page.getByText('Others name them on projects and log their time.')).toBeVisible();
    // An invite made here joins from Projects' own address.
    await expect(page.getByLabel('Link to join this household')).toHaveValue(
      new RegExp(`^${PROJECTS_URL.replaceAll('.', '\\.')}/join/`),
    );

    // And Chores points back the other way.
    await signIn(household.admin);
    await page.goto('/household');
    await expect(page.getByRole('link', { name: 'Open it in Projects' })).toHaveAttribute(
      'href',
      `${PROJECTS_URL}/household`,
    );
    await expect(page.getByRole('heading', { name: 'Target split' })).toBeVisible();
  });

  test('Projects keeps its own feedback, apart from Chores', async ({
    page,
    household,
    signIn,
  }) => {
    const timberly = await household.addMember('Timberly');
    await timberly.api.post('/feedback', {
      kind: 'SUGGESTION',
      text: 'Chores: start weeks on Monday',
    });
    await timberly.api.post('/feedback', {
      app: 'PROJECTS',
      kind: 'NOTE',
      text: 'Projects: To buy is handy',
    });

    await page.goto(`${PROJECTS_URL}/`);
    await page.getByLabel('Email').fill(household.admin.email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

    await page.goto(`${PROJECTS_URL}/feedback`);
    await expect(page.getByText('Projects: To buy is handy')).toBeVisible();
    await expect(page.getByText('Chores: start weeks on Monday')).toHaveCount(0);

    // Sent from Projects, it is Projects' feedback.
    await page.getByRole('button', { name: 'New' }).click();
    const form = page.getByRole('dialog', { name: 'Feedback' });
    await form.getByRole('textbox').first().fill('Projects: a Gantt view would help');
    await form.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Projects: a Gantt view would help')).toBeVisible();

    // Chores lists its own, still unread there, and none of Projects'.
    await signIn(household.admin);
    await page.goto('/more');
    await expect(page.getByRole('link', { name: /Feedback/ }).first()).toContainText('1');
    await page.goto('/feedback');
    await expect(page.getByText('Chores: start weeks on Monday')).toBeVisible();
    await expect(page.getByText(/^Projects:/)).toHaveCount(0);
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
