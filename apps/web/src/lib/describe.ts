import type {
  AwaySkipDto,
  ChoreDto,
  ChoreSchedule,
  ISODate,
  IntervalUnit,
  MemberDto,
  RotationRule,
} from '@chores/shared';
import { MONTH_SHORT, WEEKDAY_NAMES, formatDate, formatDay } from './dates';

const UNIT: Record<IntervalUnit, [string, string]> = {
  DAY: ['day', 'days'],
  WEEK: ['week', 'weeks'],
  MONTH: ['month', 'months'],
  YEAR: ['year', 'years'],
};

export function describeInterval(count: number, unit: IntervalUnit): string {
  if (count === 1) return unit === 'DAY' ? 'Every day' : `Every ${UNIT[unit][0]}`;
  if (count === 2 && unit === 'DAY') return 'Every other day';
  return `Every ${count} ${UNIT[unit][1]}`;
}

export function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

const weekdayName = (day: number) => WEEKDAY_NAMES[day - 1] ?? '';

function describeWeekdays(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 7) return 'Every day';
  if (sorted.join() === '1,2,3,4,5') return 'Every weekday';
  if (sorted.join() === '6,7') return 'Every Saturday and Sunday';
  return `Every ${joinList(sorted.map(weekdayName))}`;
}

function describeMonths(months: number[]): string {
  if (months.length === 0 || months.length === 12) return '';
  const names = [...months].sort((a, b) => a - b).map((m) => MONTH_SHORT[m - 1] ?? '');
  return `, in ${joinList(names)} only`;
}

/** A chore's schedule as one plain sentence fragment. */
export function describeSchedule(schedule: ChoreSchedule): string {
  const months = describeMonths(schedule.months);
  switch (schedule.repeatKind) {
    case 'INTERVAL': {
      if (!schedule.intervalCount || !schedule.intervalUnit) return 'Repeats';
      const every = describeInterval(schedule.intervalCount, schedule.intervalUnit);
      const basis =
        schedule.recurrenceBasis === 'DUE_DATE'
          ? ', on a fixed schedule'
          : ', after it was last done';
      return `${every}${basis}${months}`;
    }
    case 'WEEKDAYS':
      return `${describeWeekdays(schedule.weekdays)}${months}`;
    case 'DAY_OF_MONTH':
      return `The ${ordinal(schedule.dayOfMonth ?? 1)} of the month${months}`;
    case 'NTH_WEEKDAY': {
      const nth = schedule.nthWeek === -1 ? 'last' : ordinal(schedule.nthWeek ?? 1);
      return `The ${nth} ${weekdayName(schedule.nthWeekday ?? 1)} of the month${months}`;
    }
    case 'AS_NEEDED':
      return 'As needed';
    case 'ONE_TIME':
      return `Once, on ${formatDate(schedule.startDate, 'short', true)}`;
  }
}

/** A short form for list rows: "Weekly", "Mon, Thu", "15th", "As needed". */
export function shortSchedule(schedule: ChoreSchedule): string {
  switch (schedule.repeatKind) {
    case 'INTERVAL':
      return schedule.intervalCount && schedule.intervalUnit
        ? describeInterval(schedule.intervalCount, schedule.intervalUnit)
        : 'Repeats';
    case 'WEEKDAYS':
      return describeWeekdays(schedule.weekdays);
    case 'DAY_OF_MONTH':
      return `Monthly on the ${ordinal(schedule.dayOfMonth ?? 1)}`;
    case 'NTH_WEEKDAY':
      return `${schedule.nthWeek === -1 ? 'Last' : ordinal(schedule.nthWeek ?? 1)} ${weekdayName(schedule.nthWeekday ?? 1)}`;
    case 'AS_NEEDED':
      return 'As needed';
    case 'ONE_TIME':
      return 'One time';
  }
}

const RULE: Record<RotationRule, string> = {
  IN_TURN: 'taking turns in order',
  FEWEST_DONE: 'whoever has done it least goes next',
};

/** Who does a chore, as one plain sentence fragment. */
export function describeAssignment(
  chore: Pick<ChoreDto, 'assignmentKind' | 'ownerMemberId' | 'rotation' | 'rotationRule'>,
  nameOf: (memberId: string) => string,
): string {
  switch (chore.assignmentKind) {
    case 'ANYONE':
      return 'Anyone';
    case 'FIXED':
      return chore.ownerMemberId ? nameOf(chore.ownerMemberId) : 'One person';
    case 'ROTATING': {
      const names = [...chore.rotation]
        .sort((a, b) => a.position - b.position)
        .map((r) => nameOf(r.memberId));
      return `${joinList(names)}, ${RULE[chore.rotationRule ?? 'IN_TURN']}`;
    }
  }
}

/**
 * Who a rotation passed over for being away, to follow whose turn it is:
 * "Tim is away until Oct 18", "you’re away until Oct 18", "Tim and Sam are
 * away until Oct 18", or "Tim is away until Oct 18 and Sam until Oct 20".
 * Empty when nobody was passed over.
 */
export function describeAwaySkips(
  skips: AwaySkipDto[],
  nameOf: (memberId: string) => string,
  meId: string,
  today: ISODate,
): string {
  const [first] = skips;
  if (!first) return '';
  const name = (memberId: string) => (memberId === meId ? 'you' : nameOf(memberId));
  const until = (date: ISODate) => `until ${formatDay(date, today)}`;
  const firstIs = first.memberId === meId ? 'you’re' : `${name(first.memberId)} is`;
  if (skips.length === 1) return `${firstIs} away ${until(first.awayUntil)}`;
  if (skips.every((skip) => skip.awayUntil === first.awayUntil)) {
    return `${joinList(skips.map((skip) => name(skip.memberId)))} are away ${until(first.awayUntil)}`;
  }
  return joinList(
    skips.map((skip, index) =>
      index === 0
        ? `${firstIs} away ${until(skip.awayUntil)}`
        : `${name(skip.memberId)} ${until(skip.awayUntil)}`,
    ),
  );
}

/**
 * What follows whose turn it is when someone's away dates change it: who a
 * rotation passed over ("Tim is away until Oct 18"), or, for a one-person
 * chore, that its owner is away ("away until Oct 18", "you’re away until
 * Oct 18"). Empty when nobody's away dates matter.
 */
export function awayNote(
  chore: Pick<ChoreDto, 'assignmentKind' | 'state'>,
  nameOf: (memberId: string) => string,
  meId: string,
  today: ISODate,
): string {
  const { state } = chore;
  if (chore.assignmentKind === 'ROTATING') {
    return describeAwaySkips(state.awaySkipped, nameOf, meId, today);
  }
  if (chore.assignmentKind === 'FIXED' && state.ownerAwayUntil) {
    const until = `until ${formatDay(state.ownerAwayUntil, today)}`;
    return state.turnMemberId === meId ? `you’re away ${until}` : `away ${until}`;
  }
  return '';
}

/** "45 min", "1 hr", "1 hr 20 min". */
export function formatMinutes(minutes: number): string {
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The names of the people who did something: "Tim", "Tim and Timberly". */
export function namesOf(
  memberIds: string[],
  members: Pick<MemberDto, 'id' | 'displayName'>[],
): string {
  const names = memberIds.map((id) => members.find((m) => m.id === id)?.displayName ?? 'Someone');
  return joinList(names);
}

export { joinList };
