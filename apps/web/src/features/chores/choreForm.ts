import { z } from 'zod';
import {
  ASSIGNMENT_KINDS,
  INTERVAL_UNITS,
  RECURRENCE_BASES,
  REPEAT_KINDS,
  ROTATION_RULES,
  isISODate,
  type ChoreDetailDto,
  type ChoreSchedule,
  type CreateChoreBody,
  type ISODate,
  type UpdateChoreBody,
} from '@chores/shared';

/*
 * The chore form's values, its rules, and the conversions to and from the
 * API's shapes. Number inputs are held as text, as the browser gives them,
 * and turned into numbers only when the form is sent.
 */

const MAX_MINUTES = 24 * 60;

function wholeNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return Number(trimmed);
}

const subtaskSchema = z.object({
  name: z.string(),
  notes: z.string(),
  estimatedMinutes: z.string(),
});

export const choreFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name').max(120, 'Use 120 characters or fewer'),
    notes: z.string().max(5000, 'Use 5,000 characters or fewer'),
    estimatedMinutes: z.string(),
    areaId: z.string(),
    projectId: z.string(),
    tagIds: z.array(z.string()),
    onCalendar: z.boolean(),
    startDate: z.string(),
    repeatKind: z.enum(REPEAT_KINDS),
    intervalCount: z.string(),
    intervalUnit: z.enum(INTERVAL_UNITS),
    recurrenceBasis: z.enum(RECURRENCE_BASES),
    weekdays: z.array(z.number()),
    dayOfMonth: z.string(),
    nthWeek: z.string(),
    nthWeekday: z.string(),
    limitMonths: z.boolean(),
    months: z.array(z.number()),
    assignmentKind: z.enum(ASSIGNMENT_KINDS),
    ownerMemberId: z.string(),
    rotationRule: z.enum(ROTATION_RULES),
    rotationMemberIds: z.array(z.string()),
    subtasks: z.array(subtaskSchema),
  })
  .superRefine((values, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });

    if (values.estimatedMinutes.trim() !== '') {
      const minutes = wholeNumber(values.estimatedMinutes);
      if (minutes === null || minutes > MAX_MINUTES) {
        issue(['estimatedMinutes'], `Enter a whole number of minutes, up to ${MAX_MINUTES}`);
      }
    }

    if (values.repeatKind !== 'AS_NEEDED' && !isISODate(values.startDate)) {
      issue(
        ['startDate'],
        values.repeatKind === 'ONE_TIME'
          ? 'Pick the day it is due'
          : 'Pick the first day it is due',
      );
    }

    switch (values.repeatKind) {
      case 'INTERVAL': {
        const count = wholeNumber(values.intervalCount);
        if (count === null || count < 1 || count > 999)
          issue(['intervalCount'], 'Enter a number from 1 to 999');
        break;
      }
      case 'WEEKDAYS':
        if (values.weekdays.length === 0) issue(['weekdays'], 'Pick at least one day of the week');
        break;
      case 'DAY_OF_MONTH': {
        const day = wholeNumber(values.dayOfMonth);
        if (day === null || day < 1 || day > 31) issue(['dayOfMonth'], 'Enter a day from 1 to 31');
        break;
      }
      default:
        break;
    }

    const repeats = values.repeatKind !== 'AS_NEEDED' && values.repeatKind !== 'ONE_TIME';
    if (repeats && values.limitMonths && values.months.length === 0) {
      issue(['months'], 'Pick at least one month, or turn this off');
    }

    if (values.assignmentKind === 'FIXED' && !values.ownerMemberId) {
      issue(['ownerMemberId'], 'Choose who does it');
    }
    if (values.assignmentKind === 'ROTATING' && values.rotationMemberIds.length < 2) {
      issue(['rotationMemberIds'], 'Pick at least two people to take turns');
    }

    values.subtasks.forEach((subtask, index) => {
      const blank =
        !subtask.name.trim() && !subtask.notes.trim() && !subtask.estimatedMinutes.trim();
      if (blank) return;
      if (!subtask.name.trim()) issue(['subtasks', index, 'name'], 'Enter a name for this part');
      if (subtask.name.length > 120)
        issue(['subtasks', index, 'name'], 'Use 120 characters or fewer');
      if (subtask.estimatedMinutes.trim() !== '') {
        const minutes = wholeNumber(subtask.estimatedMinutes);
        if (minutes === null || minutes > MAX_MINUTES) {
          issue(['subtasks', index, 'estimatedMinutes'], 'Enter whole minutes');
        }
      }
    });
  });

export type ChoreFormValues = z.infer<typeof choreFormSchema>;

export function emptyChoreForm(today: ISODate): ChoreFormValues {
  return {
    name: '',
    notes: '',
    estimatedMinutes: '',
    areaId: '',
    projectId: '',
    tagIds: [],
    onCalendar: false,
    startDate: today,
    repeatKind: 'INTERVAL',
    intervalCount: '1',
    intervalUnit: 'WEEK',
    recurrenceBasis: 'COMPLETION_DATE',
    weekdays: [],
    dayOfMonth: '1',
    nthWeek: '1',
    nthWeekday: '6',
    limitMonths: false,
    months: [],
    assignmentKind: 'ANYONE',
    ownerMemberId: '',
    rotationRule: 'IN_TURN',
    rotationMemberIds: [],
    subtasks: [],
  };
}

export function choreToForm(chore: ChoreDetailDto): ChoreFormValues {
  const blank = emptyChoreForm(chore.startDate);
  return {
    ...blank,
    name: chore.name,
    notes: chore.notes ?? '',
    estimatedMinutes: chore.ownEstimatedMinutes === null ? '' : String(chore.ownEstimatedMinutes),
    areaId: chore.areaId ?? '',
    projectId: chore.projectId ?? '',
    tagIds: chore.tagIds,
    onCalendar: chore.onCalendar,
    startDate: chore.startDate,
    repeatKind: chore.repeatKind,
    intervalCount: chore.intervalCount === null ? blank.intervalCount : String(chore.intervalCount),
    intervalUnit: chore.intervalUnit ?? blank.intervalUnit,
    recurrenceBasis: chore.recurrenceBasis ?? blank.recurrenceBasis,
    weekdays: chore.weekdays,
    dayOfMonth: chore.dayOfMonth === null ? blank.dayOfMonth : String(chore.dayOfMonth),
    nthWeek: chore.nthWeek === null ? blank.nthWeek : String(chore.nthWeek),
    nthWeekday: chore.nthWeekday === null ? blank.nthWeekday : String(chore.nthWeekday),
    limitMonths: chore.months.length > 0,
    months: chore.months,
    assignmentKind: chore.assignmentKind,
    ownerMemberId: chore.assignmentKind === 'FIXED' ? (chore.ownerMemberId ?? '') : '',
    rotationRule: chore.rotationRule ?? 'IN_TURN',
    rotationMemberIds: [...chore.rotation]
      .sort((a, b) => a.position - b.position)
      .map((r) => r.memberId),
    // Parts are edited on the chore's own page, where each change saves at once.
    subtasks: [],
  };
}

/** The schedule the form currently describes, for the preview sentence and the calendar default. */
export function scheduleOf(values: ChoreFormValues, today: ISODate): ChoreSchedule {
  const repeats = values.repeatKind !== 'AS_NEEDED' && values.repeatKind !== 'ONE_TIME';
  return {
    startDate: isISODate(values.startDate) ? values.startDate : today,
    repeatKind: values.repeatKind,
    intervalCount:
      values.repeatKind === 'INTERVAL' ? (wholeNumber(values.intervalCount) ?? 1) : null,
    intervalUnit: values.repeatKind === 'INTERVAL' ? values.intervalUnit : null,
    recurrenceBasis: values.repeatKind === 'INTERVAL' ? values.recurrenceBasis : null,
    weekdays: values.repeatKind === 'WEEKDAYS' ? [...values.weekdays].sort((a, b) => a - b) : [],
    dayOfMonth: values.repeatKind === 'DAY_OF_MONTH' ? (wholeNumber(values.dayOfMonth) ?? 1) : null,
    nthWeek: values.repeatKind === 'NTH_WEEKDAY' ? Number(values.nthWeek) : null,
    nthWeekday: values.repeatKind === 'NTH_WEEKDAY' ? Number(values.nthWeekday) : null,
    months: repeats && values.limitMonths ? [...values.months].sort((a, b) => a - b) : [],
  };
}

/** What to send to the API. `today` is the start date for an as-needed chore. */
export function formToBody(
  values: ChoreFormValues,
  today: ISODate,
  withSubtasks: boolean,
): CreateChoreBody {
  const schedule = scheduleOf(values, today);
  const minutes =
    values.estimatedMinutes.trim() === '' ? null : wholeNumber(values.estimatedMinutes);
  const body: CreateChoreBody = {
    name: values.name.trim(),
    notes: values.notes.trim() === '' ? null : values.notes.trim(),
    estimatedMinutes: minutes,
    areaId: values.areaId || null,
    projectId: values.projectId || null,
    tagIds: values.tagIds,
    onCalendar: values.onCalendar,
    ...schedule,
    assignmentKind: values.assignmentKind,
    ownerMemberId: values.assignmentKind === 'FIXED' ? values.ownerMemberId : null,
    rotationRule: values.assignmentKind === 'ROTATING' ? values.rotationRule : null,
    ...(values.assignmentKind === 'ROTATING'
      ? { rotationMemberIds: values.rotationMemberIds }
      : {}),
  };
  if (withSubtasks) {
    body.subtasks = values.subtasks
      .filter((subtask) => subtask.name.trim() !== '')
      .map((subtask) => ({
        name: subtask.name.trim(),
        notes: subtask.notes.trim() === '' ? null : subtask.notes.trim(),
        estimatedMinutes:
          subtask.estimatedMinutes.trim() === '' ? null : wholeNumber(subtask.estimatedMinutes),
      }));
  }
  return body;
}

const SCHEDULE_FIELDS = [
  'startDate',
  'repeatKind',
  'intervalCount',
  'intervalUnit',
  'recurrenceBasis',
  'weekdays',
  'dayOfMonth',
  'nthWeek',
  'nthWeekday',
  'months',
] as const;
const ASSIGNMENT_FIELDS = [
  'assignmentKind',
  'ownerMemberId',
  'rotationRule',
  'rotationMemberIds',
] as const;

/**
 * What an edit needs to send: only what the person changed. If two people
 * edit a chore at once, each then changes their own fields and neither undoes
 * the other. The schedule fields only mean something together, so a change to
 * one sends them all, and the same goes for who does the chore.
 */
export function changedFields(before: CreateChoreBody, after: CreateChoreBody): UpdateChoreBody {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const from = before as unknown as Record<string, unknown>;
  const to = after as unknown as Record<string, unknown>;
  const changed: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (!same(from[key], to[key])) changed[key] = to[key];
  }
  for (const group of [SCHEDULE_FIELDS, ASSIGNMENT_FIELDS]) {
    if (group.some((key) => key in changed)) {
      for (const key of group) if (key in to) changed[key] = to[key];
    }
  }
  return changed as UpdateChoreBody;
}

/** The total of the parts' minutes, or null when no part has minutes. */
export function subtaskMinutes(subtasks: ChoreFormValues['subtasks']): number | null {
  const timed = subtasks
    .map((s) => wholeNumber(s.estimatedMinutes))
    .filter((m): m is number => m !== null);
  return timed.length > 0 ? timed.reduce((sum, m) => sum + m, 0) : null;
}
