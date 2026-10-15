import type { ChoreDetailDto } from '@chores/shared';
import {
  changedFields,
  choreFormSchema,
  choreToForm,
  emptyChoreForm,
  formToBody,
  scheduleOf,
  subtaskMinutes,
  type ChoreFormValues,
} from './choreFormValues';

const TODAY = '2026-10-07';
const form = (changes: Partial<ChoreFormValues> = {}): ChoreFormValues => ({
  ...emptyChoreForm(TODAY),
  name: 'Vacuum',
  ...changes,
});

/** The messages the schema gives, keyed by field path. */
function problems(values: ChoreFormValues): Record<string, string> {
  const result = choreFormSchema.safeParse(values);
  if (result.success) return {};
  return Object.fromEntries(
    result.error.issues.map((issue) => [issue.path.join('.'), issue.message]),
  );
}

describe('chore form rules', () => {
  it('accepts the form as it first opens, once it has a name', () => {
    expect(problems(form())).toEqual({});
    expect(problems(form({ name: '   ' }))).toEqual({ name: 'Enter a name' });
  });

  it('checks the estimate is a whole number of minutes', () => {
    expect(problems(form({ estimatedMinutes: '20' }))).toEqual({});
    expect(problems(form({ estimatedMinutes: '' }))).toEqual({});
    expect(problems(form({ estimatedMinutes: '2.5' }))).toHaveProperty('estimatedMinutes');
    expect(problems(form({ estimatedMinutes: '-5' }))).toHaveProperty('estimatedMinutes');
    expect(problems(form({ estimatedMinutes: '2000' }))).toHaveProperty('estimatedMinutes');
  });

  it('asks only for the fields the chosen repeat uses', () => {
    expect(problems(form({ repeatKind: 'INTERVAL', intervalCount: '0' }))).toEqual({
      intervalCount: 'Enter a number from 1 to 999',
    });
    expect(problems(form({ repeatKind: 'WEEKDAYS', weekdays: [] }))).toEqual({
      weekdays: 'Pick at least one day of the week',
    });
    expect(problems(form({ repeatKind: 'DAY_OF_MONTH', dayOfMonth: '32' }))).toEqual({
      dayOfMonth: 'Enter a day from 1 to 31',
    });
    // A bad interval does not matter once the chore no longer uses one.
    expect(problems(form({ repeatKind: 'WEEKDAYS', weekdays: [1], intervalCount: '' }))).toEqual(
      {},
    );
    expect(problems(form({ repeatKind: 'AS_NEEDED', intervalCount: '', startDate: '' }))).toEqual(
      {},
    );
  });

  it('needs a date for anything with a schedule', () => {
    expect(problems(form({ startDate: '' }))).toEqual({
      startDate: 'Pick the first day it is due',
    });
    expect(problems(form({ repeatKind: 'ONE_TIME', startDate: '2026-02-30' }))).toEqual({
      startDate: 'Pick the day it is due',
    });
  });

  it('needs at least one month when limited to certain months', () => {
    expect(problems(form({ limitMonths: true, months: [] }))).toHaveProperty('months');
    expect(problems(form({ limitMonths: true, months: [4, 5] }))).toEqual({});
    // The switch means nothing for a one-time task.
    expect(problems(form({ repeatKind: 'ONE_TIME', limitMonths: true, months: [] }))).toEqual({});
  });

  it('needs a person for a fixed chore and two for a rotation', () => {
    expect(problems(form({ assignmentKind: 'FIXED' }))).toEqual({
      ownerMemberId: 'Choose who does it',
    });
    expect(problems(form({ assignmentKind: 'FIXED', ownerMemberId: 'tim' }))).toEqual({});
    expect(problems(form({ assignmentKind: 'ROTATING', rotationMemberIds: ['tim'] }))).toEqual({
      rotationMemberIds: 'Pick at least two people to take turns',
    });
    expect(
      problems(form({ assignmentKind: 'ROTATING', rotationMemberIds: ['tim', 'timberly'] })),
    ).toEqual({});
  });

  it('ignores blank parts and checks the rest', () => {
    const blank = { name: '', notes: '', estimatedMinutes: '' };
    expect(problems(form({ subtasks: [blank] }))).toEqual({});
    expect(problems(form({ subtasks: [{ ...blank, estimatedMinutes: '10' }] }))).toEqual({
      'subtasks.0.name': 'Enter a name for this part',
    });
    expect(
      problems(form({ subtasks: [{ name: 'Sink', notes: '', estimatedMinutes: 'ten' }] })),
    ).toEqual({
      'subtasks.0.estimatedMinutes': 'Enter whole minutes',
    });
  });
});

describe('what the form sends', () => {
  it('sends an interval chore with only the interval fields set', () => {
    const body = formToBody(
      form({
        estimatedMinutes: '20',
        areaId: 'kitchen',
        tagIds: ['t1'],
        intervalCount: '2',
        intervalUnit: 'WEEK',
        notes: '  Under the stairs  ',
      }),
      TODAY,
      true,
    );
    expect(body).toMatchObject({
      name: 'Vacuum',
      notes: 'Under the stairs',
      estimatedMinutes: 20,
      areaId: 'kitchen',
      projectId: null,
      tagIds: ['t1'],
      startDate: TODAY,
      repeatKind: 'INTERVAL',
      intervalCount: 2,
      intervalUnit: 'WEEK',
      recurrenceBasis: 'COMPLETION_DATE',
      weekdays: [],
      dayOfMonth: null,
      nthWeek: null,
      nthWeekday: null,
      months: [],
      assignmentKind: 'ANYONE',
      ownerMemberId: null,
      rotationRule: null,
      subtasks: [],
    });
    expect(body).not.toHaveProperty('rotationMemberIds');
  });

  it('sends the fields of each fixed pattern, sorted', () => {
    expect(
      formToBody(form({ repeatKind: 'WEEKDAYS', weekdays: [4, 1] }), TODAY, false),
    ).toMatchObject({
      repeatKind: 'WEEKDAYS',
      weekdays: [1, 4],
      intervalCount: null,
      intervalUnit: null,
      recurrenceBasis: null,
    });
    expect(
      formToBody(
        form({
          repeatKind: 'NTH_WEEKDAY',
          nthWeek: '-1',
          nthWeekday: '5',
          limitMonths: true,
          months: [11, 4],
        }),
        TODAY,
        false,
      ),
    ).toMatchObject({
      nthWeek: -1,
      nthWeekday: 5,
      months: [4, 11],
    });
    expect(
      formToBody(form({ repeatKind: 'DAY_OF_MONTH', dayOfMonth: '15' }), TODAY, false),
    ).toMatchObject({ dayOfMonth: 15 });
  });

  it('forgets the months when the limit is switched off', () => {
    expect(formToBody(form({ limitMonths: false, months: [4, 5] }), TODAY, false).months).toEqual(
      [],
    );
  });

  it('starts an as-needed chore today, whatever the date field held', () => {
    expect(
      formToBody(form({ repeatKind: 'AS_NEEDED', startDate: '' }), TODAY, false),
    ).toMatchObject({
      repeatKind: 'AS_NEEDED',
      startDate: TODAY,
    });
  });

  it('sends who does it', () => {
    expect(
      formToBody(form({ assignmentKind: 'FIXED', ownerMemberId: 'tim' }), TODAY, false),
    ).toMatchObject({
      assignmentKind: 'FIXED',
      ownerMemberId: 'tim',
      rotationRule: null,
    });
    expect(
      formToBody(
        form({
          assignmentKind: 'ROTATING',
          rotationMemberIds: ['timberly', 'tim'],
          rotationRule: 'FEWEST_DONE',
          ownerMemberId: 'tim',
        }),
        TODAY,
        false,
      ),
    ).toMatchObject({
      assignmentKind: 'ROTATING',
      ownerMemberId: null,
      rotationRule: 'FEWEST_DONE',
      rotationMemberIds: ['timberly', 'tim'],
    });
  });

  it('sends named parts only when creating, and leaves parts out of an edit', () => {
    const subtasks = [
      { name: ' Toilet ', notes: '', estimatedMinutes: '10' },
      { name: '', notes: '', estimatedMinutes: '' },
      { name: 'Sink', notes: 'Glass cleaner', estimatedMinutes: '' },
    ];
    expect(formToBody(form({ subtasks }), TODAY, true).subtasks).toEqual([
      { name: 'Toilet', notes: null, estimatedMinutes: 10 },
      { name: 'Sink', notes: 'Glass cleaner', estimatedMinutes: null },
    ]);
    expect(formToBody(form({ subtasks }), TODAY, false)).not.toHaveProperty('subtasks');
  });
});

describe('other helpers', () => {
  it('adds up the parts that have minutes', () => {
    const part = (estimatedMinutes: string) => ({ name: 'x', notes: '', estimatedMinutes });
    expect(subtaskMinutes([])).toBeNull();
    expect(subtaskMinutes([part(''), part('')])).toBeNull();
    expect(subtaskMinutes([part('10'), part(''), part('15')])).toBe(25);
  });

  it('describes the schedule being edited even while a field is half typed', () => {
    expect(scheduleOf(form({ intervalCount: '' }), TODAY)).toMatchObject({
      intervalCount: 1,
      intervalUnit: 'WEEK',
    });
    expect(scheduleOf(form({ startDate: '' }), TODAY).startDate).toBe(TODAY);
  });

  it('fills the form from an existing chore', () => {
    const chore = {
      id: 'c1',
      name: 'Clean the bathroom',
      notes: null,
      estimatedMinutes: 45,
      ownEstimatedMinutes: null,
      areaId: 'bathroom',
      projectId: null,
      tagIds: ['t1'],
      onCalendar: true,
      archivedAt: null,
      createdAt: '2026-09-01T00:00:00Z',
      startDate: '2026-09-05',
      repeatKind: 'NTH_WEEKDAY',
      intervalCount: null,
      intervalUnit: null,
      recurrenceBasis: null,
      weekdays: [],
      dayOfMonth: null,
      nthWeek: -1,
      nthWeekday: 6,
      months: [4, 10],
      assignmentKind: 'ROTATING',
      ownerMemberId: 'timberly',
      rotationRule: 'FEWEST_DONE',
      rotation: [
        { memberId: 'tim', position: 1 },
        { memberId: 'timberly', position: 0 },
      ],
      subtaskCount: 0,
      subtasksTicked: 0,
      frequency: 'RARELY',
      state: {
        dueOn: null,
        effectiveDueOn: null,
        status: 'UPCOMING',
        turnMemberId: 'timberly',
        urgency: 0,
        lastDoneOn: null,
        lastDoneBy: [],
        snoozedUntil: null,
        suggestion: null,
        awaySkipped: [],
        ownerAwayUntil: null,
      },
      subtasks: [],
      recentCompletions: [],
    } satisfies ChoreDetailDto;

    const values = choreToForm(chore);
    expect(values).toMatchObject({
      name: 'Clean the bathroom',
      notes: '',
      // The chore's own estimate, not the total of its parts.
      estimatedMinutes: '',
      areaId: 'bathroom',
      repeatKind: 'NTH_WEEKDAY',
      nthWeek: '-1',
      nthWeekday: '6',
      limitMonths: true,
      months: [4, 10],
      assignmentKind: 'ROTATING',
      // The owner field is for a fixed chore. A rotation keeps its order instead.
      ownerMemberId: '',
      rotationRule: 'FEWEST_DONE',
      rotationMemberIds: ['timberly', 'tim'],
      onCalendar: true,
    });
    expect(problems(values)).toEqual({});
    // Saving it unchanged sends the same schedule back.
    expect(formToBody(values, TODAY, false)).toMatchObject({
      startDate: '2026-09-05',
      repeatKind: 'NTH_WEEKDAY',
      nthWeek: -1,
      nthWeekday: 6,
      months: [4, 10],
      rotationMemberIds: ['timberly', 'tim'],
    });
  });
});

describe('what an edit sends', () => {
  const opened = form({ estimatedMinutes: '20', areaId: 'kitchen', tagIds: ['t1'] });
  const diff = (changes: Partial<ChoreFormValues>) =>
    changedFields(
      formToBody(opened, TODAY, false),
      formToBody({ ...opened, ...changes }, TODAY, false),
    );

  it('sends nothing when nothing changed', () => {
    expect(diff({})).toEqual({});
  });

  it('sends only the field that changed, so someone else’s edit to another field survives', () => {
    expect(diff({ name: 'Vacuum the hall' })).toEqual({ name: 'Vacuum the hall' });
    expect(diff({ areaId: '' })).toEqual({ areaId: null });
    expect(diff({ tagIds: ['t1', 't2'] })).toEqual({ tagIds: ['t1', 't2'] });
    expect(diff({ estimatedMinutes: '' })).toEqual({ estimatedMinutes: null });
    expect(diff({ onCalendar: true })).toEqual({ onCalendar: true });
  });

  it('sends the whole schedule when any part of it changed', () => {
    expect(diff({ intervalCount: '2' })).toEqual({
      startDate: TODAY,
      repeatKind: 'INTERVAL',
      intervalCount: 2,
      intervalUnit: 'WEEK',
      recurrenceBasis: 'COMPLETION_DATE',
      weekdays: [],
      dayOfMonth: null,
      nthWeek: null,
      nthWeekday: null,
      months: [],
    });
    expect(diff({ repeatKind: 'WEEKDAYS', weekdays: [1, 4] })).toMatchObject({
      repeatKind: 'WEEKDAYS',
      weekdays: [1, 4],
      intervalCount: null,
    });
    expect(diff({ repeatKind: 'WEEKDAYS', weekdays: [1, 4] })).not.toHaveProperty('name');
  });

  it('sends who does it as a whole, including the rotation order', () => {
    expect(diff({ assignmentKind: 'ROTATING', rotationMemberIds: ['tim', 'timberly'] })).toEqual({
      assignmentKind: 'ROTATING',
      ownerMemberId: null,
      rotationRule: 'IN_TURN',
      rotationMemberIds: ['tim', 'timberly'],
    });
    expect(diff({ assignmentKind: 'FIXED', ownerMemberId: 'tim' })).toEqual({
      assignmentKind: 'FIXED',
      ownerMemberId: 'tim',
      rotationRule: null,
    });
  });

  it('notices a rotation whose order changed', () => {
    const rotating = form({ assignmentKind: 'ROTATING', rotationMemberIds: ['tim', 'timberly'] });
    const reordered = { ...rotating, rotationMemberIds: ['timberly', 'tim'] };
    expect(
      changedFields(formToBody(rotating, TODAY, false), formToBody(reordered, TODAY, false)),
    ).toMatchObject({ rotationMemberIds: ['timberly', 'tim'] });
  });
});
