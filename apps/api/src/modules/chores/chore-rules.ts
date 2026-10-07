import type {
  AssignmentKind,
  ISODate,
  IntervalUnit,
  RecurrenceBasis,
  RepeatKind,
  RotationRule,
} from '@chores/shared';
import { validationFailed } from '../../common/errors.js';

/** The schedule and assignment fields of a chore, before they are checked. */
export interface ChoreShapeInput {
  startDate: ISODate;
  repeatKind: RepeatKind;
  intervalCount?: number | null;
  intervalUnit?: IntervalUnit | null;
  recurrenceBasis?: RecurrenceBasis | null;
  weekdays?: number[] | null;
  dayOfMonth?: number | null;
  nthWeek?: number | null;
  nthWeekday?: number | null;
  months?: number[] | null;
  assignmentKind: AssignmentKind;
  ownerMemberId?: string | null;
  rotationRule?: RotationRule | null;
  /** Members in turn order. Null leaves the stored rotation as it is. */
  rotationMemberIds?: string[] | null;
}

/** The same fields after checking: exactly what each kind uses, and nothing else. */
export interface ChoreShape {
  startDate: ISODate;
  repeatKind: RepeatKind;
  intervalCount: number | null;
  intervalUnit: IntervalUnit | null;
  recurrenceBasis: RecurrenceBasis | null;
  weekdays: number[];
  dayOfMonth: number | null;
  nthWeek: number | null;
  nthWeekday: number | null;
  months: number[];
  assignmentKind: AssignmentKind;
  ownerMemberId: string | null;
  rotationRule: RotationRule | null;
  /** Null means "keep the stored rotation". An empty list clears it. */
  rotationMemberIds: string[] | null;
}

const sortedUnique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

/**
 * Checks that the fields a chore's repeat kind and assignment kind need are
 * present, and clears the fields they do not use. The database cannot express
 * these rules, so they live here.
 */
export function normaliseChoreShape(input: ChoreShapeInput): ChoreShape {
  const shape: ChoreShape = {
    startDate: input.startDate,
    repeatKind: input.repeatKind,
    intervalCount: null,
    intervalUnit: null,
    recurrenceBasis: null,
    weekdays: [],
    dayOfMonth: null,
    nthWeek: null,
    nthWeekday: null,
    months: [],
    assignmentKind: input.assignmentKind,
    ownerMemberId: null,
    rotationRule: null,
    rotationMemberIds: [],
  };

  switch (input.repeatKind) {
    case 'INTERVAL':
      if (!input.intervalCount || input.intervalCount < 1) {
        throw validationFailed('Say how often it repeats', 'intervalCount');
      }
      if (!input.intervalUnit)
        throw validationFailed('Choose days, weeks, months, or years', 'intervalUnit');
      shape.intervalCount = input.intervalCount;
      shape.intervalUnit = input.intervalUnit;
      shape.recurrenceBasis = input.recurrenceBasis ?? 'COMPLETION_DATE';
      break;
    case 'WEEKDAYS':
      if (!input.weekdays?.length)
        throw validationFailed('Pick at least one day of the week', 'weekdays');
      shape.weekdays = sortedUnique(input.weekdays);
      break;
    case 'DAY_OF_MONTH':
      if (!input.dayOfMonth) throw validationFailed('Pick a day of the month', 'dayOfMonth');
      shape.dayOfMonth = input.dayOfMonth;
      break;
    case 'NTH_WEEKDAY':
      if (!input.nthWeek) throw validationFailed('Pick which week of the month', 'nthWeek');
      if (!input.nthWeekday) throw validationFailed('Pick a day of the week', 'nthWeekday');
      shape.nthWeek = input.nthWeek;
      shape.nthWeekday = input.nthWeekday;
      break;
    case 'AS_NEEDED':
    case 'ONE_TIME':
      break;
  }

  // Specific months apply to any repeating pattern. All twelve means every month.
  if (input.repeatKind !== 'AS_NEEDED' && input.repeatKind !== 'ONE_TIME') {
    const months = sortedUnique(input.months ?? []);
    shape.months = months.length === 12 ? [] : months;
  }

  switch (input.assignmentKind) {
    case 'FIXED':
      if (!input.ownerMemberId) throw validationFailed('Choose who does it', 'ownerMemberId');
      shape.ownerMemberId = input.ownerMemberId;
      break;
    case 'ROTATING': {
      shape.rotationRule = input.rotationRule ?? 'IN_TURN';
      if (input.rotationMemberIds === undefined || input.rotationMemberIds === null) {
        // Keep the stored rotation. The caller checks that one exists.
        shape.rotationMemberIds = null;
        shape.ownerMemberId = input.ownerMemberId ?? null;
        break;
      }
      const members = [...new Set(input.rotationMemberIds)];
      if (members.length === 0) {
        throw validationFailed('Choose who takes turns', 'rotationMemberIds');
      }
      shape.rotationMemberIds = members;
      // The first member in the order goes first.
      shape.ownerMemberId = members[0] as string;
      break;
    }
    case 'ANYONE':
      break;
  }

  return shape;
}
