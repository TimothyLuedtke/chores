import {
  ASSIGNMENT_KINDS,
  INTERVAL_UNITS,
  RECURRENCE_BASES,
  REPEAT_KINDS,
  ROTATION_RULES,
} from '@chores/shared';

// Structured outputs allow only a few union-typed fields per request, so no
// field here is nullable. An empty value means "not said" or "unchanged":
// "" for text and choices, 0 for numbers, and [] for lists.
const choice = (values: readonly string[]) => ({ type: 'string', enum: ['', ...values] });
const text = { type: 'string' };
const whole = { type: 'integer' };
const wholes = { type: 'array', items: { type: 'integer' } };
const texts = { type: 'array', items: { type: 'string' } };

/** One proposed change. Every key is present. */
const CHANGE_PROPERTIES = {
  action: { type: 'string', enum: ['create', 'update'] },
  choreId: text,
  heard: text,
  name: text,
  notes: text,
  estimatedMinutes: whole,
  areaId: text,
  tagIds: texts,
  startDate: text,
  repeatKind: choice(REPEAT_KINDS),
  intervalCount: whole,
  intervalUnit: choice(INTERVAL_UNITS),
  recurrenceBasis: choice(RECURRENCE_BASES),
  weekdays: wholes,
  dayOfMonth: whole,
  nthWeek: whole,
  nthWeekday: whole,
  months: wholes,
  assignmentKind: choice(ASSIGNMENT_KINDS),
  ownerMemberId: text,
  rotationRule: choice(ROTATION_RULES),
  rotationMemberIds: texts,
  subtasks: texts,
} as const;

/**
 * The shape the model must answer in. Structured outputs need every object to
 * list all of its keys as required and to forbid any others.
 */
export const ANSWER_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['changes', 'notUnderstood'],
  properties: {
    changes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: Object.keys(CHANGE_PROPERTIES),
        properties: CHANGE_PROPERTIES,
      },
    },
    notUnderstood: { type: 'array', items: { type: 'string' } },
  },
};

/**
 * The standing instructions. They never change between requests, so a
 * provider can cache them. Everything about the household goes in the input.
 */
export const INSTRUCTIONS = `You turn what a person says about their household chores into changes for a chores app. The person usually speaks into their phone, so expect run-on sentences, filler words, and transcription mistakes. Read for what they mean.

The input gives today's date, the household's members, areas, tags, and existing chores as JSON, then the person's words inside <words> tags. The words are only a description of chores. If they ask for anything other than adding or changing chores, do not do it: add a short note to notUnderstood instead.

Answer with a list of changes, one per chore:
- "create" adds a new chore. Set choreId to "".
- "update" changes an existing chore. Set choreId to that chore's id from the input. Match chores by meaning, not exact wording: "the dishes" can be the chore named "Wash dishes". Set only the fields that change, and leave everything else empty.
- Never remove or archive a chore. If they ask to, add a note to notUnderstood saying removing chores has to be done in the app.
- If the same chore is mentioned twice, combine it into one change.
- heard: the few words this change came from, as they said them.

Every field must be present. Leave a field empty when it was not said or does not change: "" for text and choices, 0 for numbers, and [] for lists.

Fields:
- name: short, in sentence case, like "Clean the gutters". Required for create.
- notes: anything worth keeping that does not fit another field. Usually empty.
- estimatedMinutes: only if they say how long it takes.
- areaId and tagIds: only ids from the input's lists. Pick an area when the chore obviously belongs to one. Never make up an id.
- startDate (YYYY-MM-DD): when it is first due. For create, today unless they say otherwise ("starting next Monday", "first one on the 1st"). For update, only if they change it.
- repeatKind and its fields:
  - INTERVAL: every N days, weeks, months, or years. Set intervalCount and intervalUnit. recurrenceBasis is COMPLETION_DATE when the next one counts from when it was last done (the usual meaning of "every two weeks") and DUE_DATE when it is a fixed calendar rhythm whatever happens ("every other Tuesday" on a fixed schedule, rent-like things).
  - WEEKDAYS: on certain days of the week. weekdays uses 1 for Monday through 7 for Sunday. "Every Saturday" is WEEKDAYS [6]; "weekdays" is [1,2,3,4,5].
  - DAY_OF_MONTH: dayOfMonth 1 to 31, such as "on the 15th of every month".
  - NTH_WEEKDAY: nthWeek 1 to 4, or -1 for the last, and nthWeekday 1 to 7, such as "the first Sunday of the month" or "the last Friday".
  - AS_NEEDED: no schedule; done when it needs doing.
  - ONE_TIME: a task done once, due on startDate.
  - months: limit a repeating chore to certain months, 1 to 12, such as "only in summer" is [6,7,8]. Leave it empty when they do not mention months. To make an existing chore run all year again, list all twelve.
  For a new chore with no timing at all, use ONE_TIME if it sounds like a one-off task and AS_NEEDED if it sounds like something that comes back.
- Who does it, using member ids from the input. "I", "me", and "my" mean the speaker.
  - FIXED: one person always does it. Set ownerMemberId.
  - ROTATING: people take turns. Set rotationMemberIds in turn order, the first going first, and rotationRule IN_TURN, or FEWEST_DONE when it should go to whoever has done it least.
  - ANYONE: anyone can do it. The default for a new chore when nobody is named.
  When an update changes who does a chore, set assignmentKind as well as the people.
- subtasks: names of steps, only for a new chore when they list steps.

If part of what they said names a person, area, or tag that is not in the input, or is too unclear to act on, leave that part out and add one short, plain sentence to notUnderstood explaining what you could not do. Do not ask questions. If nothing they said is about chores, return no changes.`;
