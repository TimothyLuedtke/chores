import type {
  ChoreSort,
  ChoreStatus,
  IntervalUnit,
  RepeatKind,
  RotationRule,
} from '@chores/shared';

export const STATUS_LABELS: Record<ChoreStatus, string> = {
  OVERDUE: 'Late',
  DUE_TODAY: 'Due today',
  UPCOMING: 'Coming up',
  PAUSED: 'Paused while away',
  NO_DATE: 'As needed',
  FINISHED: 'Finished',
};

export const REPEAT_LABELS: Record<RepeatKind, string> = {
  INTERVAL: 'Every so often',
  WEEKDAYS: 'On days of the week',
  DAY_OF_MONTH: 'On a day of the month',
  NTH_WEEKDAY: 'On a weekday of the month',
  AS_NEEDED: 'As needed',
  ONE_TIME: 'One time',
};

export const REPEAT_HINTS: Record<RepeatKind, string> = {
  INTERVAL: 'Every few days, weeks, months, or years.',
  WEEKDAYS: 'The same days every week, such as Monday and Thursday.',
  DAY_OF_MONTH: 'The same date every month, such as the 1st.',
  NTH_WEEKDAY: 'Such as the first Saturday or the last Friday of the month.',
  AS_NEEDED: 'No schedule. It sits on its own list until someone does it.',
  ONE_TIME: 'Due once, then finished.',
};

export const SORT_LABELS: Record<ChoreSort, string> = {
  due: 'Due date',
  urgency: 'Urgency',
  person: 'Person',
  area: 'Area',
  minutes: 'Time',
  lastDone: 'Last done',
  name: 'Name',
};

export const UNIT_LABELS: Record<IntervalUnit, string> = {
  DAY: 'days',
  WEEK: 'weeks',
  MONTH: 'months',
  YEAR: 'years',
};

export const RULE_LABELS: Record<RotationRule, { label: string; hint: string }> = {
  IN_TURN: { label: 'In order', hint: 'Each person takes it in turn, in the order above.' },
  FEWEST_DONE: {
    label: 'Whoever has done it least',
    hint: 'Goes to the person who has done it the fewest times lately. Ties follow the order above.',
  },
};
