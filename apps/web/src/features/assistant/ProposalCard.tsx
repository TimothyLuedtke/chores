import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ChartGantt, Check, CircleCheck, Clock, Pencil, Plus, Undo2, X } from 'lucide-react';
import type { AssistantChanges, ChoreDetailDto, ChoreDto } from '@chores/shared';
import { cn } from '@/lib/cn';
import { useAreas, useMembers, useSession, useTags } from '@/lib/data';
import { addDays, formatDay } from '@/lib/dates';
import { useReport } from '@/lib/trail';
import { describeAssignment, describeSchedule, formatMinutes, joinList } from '@/lib/describe';
import { Button, IconButton } from '@/components/Button';
import { scheduleOf } from '@/features/chores/choreFormValues';
import {
  bodyToForm,
  hasSomethingToSave,
  isProjectCard,
  newNamesOf,
  withChanges,
  type Card,
} from './conversation';
import { ProjectCardDetails, projectCardTitle } from './ProjectCardDetails';

const SCHEDULE_KEYS = [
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
const WHO_KEYS = ['assignmentKind', 'ownerMemberId', 'rotationRule', 'rotationMemberIds'] as const;

/** Turns ids into names for the cards. */
function useNames() {
  const members = useMembers().data ?? [];
  const areas = useAreas().data ?? [];
  const tags = useTags().data ?? [];
  return {
    member: (id: string) => members.find((m) => m.id === id)?.displayName ?? 'Someone',
    area: (id: string | null | undefined) =>
      id ? (areas.find((a) => a.id === id)?.name ?? 'An area') : 'No area',
    /** The area, or the new one the card would make. */
    areaOrNew: (id: string | null | undefined, added: string | null | undefined) =>
      added
        ? `${added} (new)`
        : id
          ? (areas.find((a) => a.id === id)?.name ?? 'An area')
          : 'No area',
    /** The tags, and after them any new ones the card would make. */
    tags: (ids: string[] | undefined, added: string[] = []) => {
      const all = [
        ...(ids ?? []).map((id) => tags.find((t) => t.id === id)?.name ?? 'A tag'),
        ...added.map((name) => `${name} (new)`),
      ];
      return all.length ? joinList(all) : 'None';
    },
  };
}
type Names = ReturnType<typeof useNames>;

type Who = Pick<ChoreDto, 'assignmentKind' | 'ownerMemberId' | 'rotation' | 'rotationRule'>;
const who = (chore: Who, names: Names) => describeAssignment(chore, names.member);

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_1fr] gap-2 py-0.5 text-sm">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function Change({ before, after }: { before: string; after: string }) {
  return (
    <>
      <span className="text-ink-soft line-through decoration-ink-faint">{before}</span>
      <span aria-hidden> → </span>
      <span className="sr-only"> becomes </span>
      <span className="font-medium">{after}</span>
    </>
  );
}

function NewChoreDetails({
  card,
  names,
}: {
  card: Extract<Card, { kind: 'create' }>;
  names: Names;
}) {
  const { body } = card;
  const { newAreaName, newTagNames } = newNamesOf(card);
  return (
    <dl>
      <Row label="When">{describeSchedule(scheduleOf(bodyToForm(body), body.startDate))}</Row>
      <Row label="Who">
        {who(
          {
            assignmentKind: body.assignmentKind,
            ownerMemberId: body.ownerMemberId ?? null,
            rotationRule: body.rotationRule ?? null,
            rotation: (body.rotationMemberIds ?? []).map((memberId, position) => ({
              memberId,
              position,
            })),
          },
          names,
        )}
      </Row>
      {body.areaId || newAreaName ? (
        <Row label="Area">{names.areaOrNew(body.areaId, newAreaName)}</Row>
      ) : null}
      {body.tagIds?.length || newTagNames.length ? (
        <Row label="Tags">{names.tags(body.tagIds, newTagNames)}</Row>
      ) : null}
      {body.estimatedMinutes ? (
        <Row label="Time">{formatMinutes(body.estimatedMinutes)}</Row>
      ) : null}
      {body.subtasks?.length ? (
        <Row label="Parts">{joinList(body.subtasks.map((s) => s.name))}</Row>
      ) : null}
      {body.notes ? <Row label="Notes">{body.notes}</Row> : null}
    </dl>
  );
}

function ChangeDetails({
  current,
  changes,
  added,
  names,
}: {
  current: ChoreDetailDto;
  changes: AssistantChanges;
  /** The new area and tags the change would make. */
  added: { newAreaName: string | null; newTagNames: string[] };
  names: Names;
}) {
  const after = withChanges(current, changes);
  const has = (keys: readonly string[]) => keys.some((key) => key in changes);
  const minutes = (value: number | null) => (value ? formatMinutes(value) : 'Not set');
  if (Object.keys(changes).length === 0 && !added.newAreaName && !added.newTagNames.length) {
    return <p className="text-sm text-ink-soft">Nothing left to change.</p>;
  }
  return (
    <dl>
      {has(['name']) ? (
        <Row label="Name">
          <Change before={current.name} after={after.name} />
        </Row>
      ) : null}
      {has(SCHEDULE_KEYS) ? (
        <Row label="When">
          <Change before={describeSchedule(current)} after={describeSchedule(after)} />
        </Row>
      ) : null}
      {has(WHO_KEYS) ? (
        <Row label="Who">
          <Change before={who(current, names)} after={who(after, names)} />
        </Row>
      ) : null}
      {has(['areaId']) || added.newAreaName ? (
        <Row label="Area">
          <Change
            before={names.area(current.areaId)}
            after={names.areaOrNew(after.areaId, added.newAreaName)}
          />
        </Row>
      ) : null}
      {has(['tagIds']) || added.newTagNames.length ? (
        <Row label="Tags">
          <Change
            before={names.tags(current.tagIds)}
            after={names.tags(after.tagIds, added.newTagNames)}
          />
        </Row>
      ) : null}
      {has(['estimatedMinutes']) ? (
        <Row label="Time">
          <Change
            before={minutes(current.ownEstimatedMinutes)}
            after={minutes(after.ownEstimatedMinutes)}
          />
        </Row>
      ) : null}
      {has(['notes']) ? (
        <Row label="Notes">
          <Change before={current.notes ?? 'None'} after={after.notes ?? 'None'} />
        </Row>
      ) : null}
    </dl>
  );
}

/** Who did it, when, and whose turn it was when that was someone else. */
function DoneDetails({ card, names }: { card: Extract<Card, { kind: 'complete' }>; names: Names }) {
  const { member, today } = useSession();
  const { body, current } = card;
  const name = (id: string) => (id === member.id ? 'You' : names.member(id));
  const when =
    body.doneOn === today
      ? 'Today'
      : body.doneOn === addDays(today, -1)
        ? 'Yesterday'
        : formatDay(body.doneOn, today);
  const turnOf = current.assignmentKind === 'ANYONE' ? null : current.state.turnMemberId;
  const someoneElsesTurn = turnOf !== null && !body.doneBy.includes(turnOf);
  return (
    <dl>
      <Row label="Who">
        {joinList(body.doneBy.map(name))}
        {body.doneBy.length > 1 ? <span className="text-ink-soft">, together</span> : null}
      </Row>
      <Row label="When">{when}</Row>
      {someoneElsesTurn ? (
        <Row label="Turn">
          It was {turnOf === member.id ? 'your' : `${names.member(turnOf)}’s`} turn
        </Row>
      ) : null}
      {body.actualMinutes ? <Row label="Took">{formatMinutes(body.actualMinutes)}</Row> : null}
    </dl>
  );
}

/** How each kind of card looks and what its button says. */
const KINDS = {
  create: {
    label: 'New chore',
    Icon: Plus,
    tone: 'text-celadon',
    edge: 'border-l-celadon',
    save: 'Save',
    saved: 'Saved',
  },
  update: {
    label: 'Change',
    Icon: Pencil,
    tone: 'text-cobalt',
    edge: 'border-l-cobalt',
    save: 'Save',
    saved: 'Saved',
  },
  complete: {
    label: 'Mark done',
    Icon: CircleCheck,
    tone: 'text-plum',
    edge: 'border-l-plum',
    save: 'Mark done',
    saved: 'Marked done',
  },
  create_project: {
    label: 'New project',
    Icon: ChartGantt,
    tone: 'text-celadon',
    edge: 'border-l-celadon',
    save: 'Save',
    saved: 'Saved',
  },
  update_project: {
    label: 'Project changes',
    Icon: Pencil,
    tone: 'text-cobalt',
    edge: 'border-l-cobalt',
    save: 'Save',
    saved: 'Saved',
  },
  log_time: {
    label: 'Log time',
    Icon: Clock,
    tone: 'text-plum',
    edge: 'border-l-plum',
    save: 'Log it',
    saved: 'Logged',
  },
} as const;

/** Where a saved card's chore or project now is, and what the link says. */
function savedLink(card: Card): { to: string; label: string } | null {
  switch (card.kind) {
    case 'create':
      return { to: `/chores/${card.savedChoreId}`, label: 'Open chore' };
    case 'update':
    case 'complete':
      return { to: `/chores/${card.choreId}`, label: 'Open chore' };
    case 'create_project':
      return card.savedProjectId
        ? { to: `/projects/${card.savedProjectId}`, label: 'Open project' }
        : null;
    default:
      return { to: `/projects/${card.projectId}`, label: 'Open project' };
  }
}

const STATUS_LABEL: Partial<Record<Card['status'], string>> = {
  saving: 'Saving…',
  dismissed: 'Dismissed',
  replaced: 'Replaced below',
};

/**
 * One proposed new chore, change, or check-off, or a project, a change to one,
 * or time spent on one, set apart from the messages around it. Pressing it
 * opens a form to adjust it; nothing is saved until its button is pressed.
 */
export function ProposalCard({
  card,
  onEdit,
  onSave,
  onDismiss,
  onUndo,
}: {
  card: Card;
  onEdit: () => void;
  onSave: () => void;
  onDismiss: () => void;
  onUndo: () => void;
}) {
  const names = useNames();
  const report = useReport();
  const kind = KINDS[card.kind];
  const title = isProjectCard(card)
    ? projectCardTitle(card)
    : card.kind === 'create'
      ? card.body.name
      : card.current.name;
  // Changes to a project are adjusted by asking again; the rest open a form.
  const editable = card.kind !== 'update_project';
  const open = card.status === 'pending';
  const link = savedLink(card);
  const undoable = card.kind === 'complete' || card.kind === 'log_time';
  const closed = card.status === 'dismissed' || card.status === 'replaced';
  const nothingToSave = !hasSomethingToSave(card);
  const status = card.status === 'saved' ? kind.saved : STATUS_LABEL[card.status];

  const summary = (
    <>
      <p
        className={cn(
          'flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase',
          kind.tone,
        )}
      >
        <kind.Icon aria-hidden size={14} />
        {kind.label}
        {card.edited && open ? (
          <span className="font-medium text-ink-soft normal-case"> · edited by you</span>
        ) : null}
      </p>
      <p className={cn('mt-0.5 font-semibold', closed && 'line-through')}>{title}</p>
      {closed ? null : (
        <div className="mt-1.5">
          {isProjectCard(card) ? (
            <ProjectCardDetails card={card} />
          ) : card.kind === 'create' ? (
            <NewChoreDetails card={card} names={names} />
          ) : card.kind === 'complete' ? (
            <DoneDetails card={card} names={names} />
          ) : (
            <ChangeDetails
              current={card.current}
              changes={card.changes}
              added={newNamesOf(card)}
              names={names}
            />
          )}
        </div>
      )}
    </>
  );

  return (
    <article
      aria-label={`${kind.label}: ${title}`}
      className={cn(
        'rounded-lg border border-l-4 border-line bg-surface shadow-sm',
        kind.edge,
        closed && 'opacity-60 shadow-none',
      )}
    >
      {open && editable ? (
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit ${title}`}
          className="block w-full rounded-t-lg px-3.5 pt-3 pb-2 text-left hover:bg-sunken/60 focus-visible:outline-2 focus-visible:outline-cobalt"
        >
          {summary}
        </button>
      ) : (
        <div className="px-3.5 pt-3 pb-2">{summary}</div>
      )}

      {card.error ? (
        <div role="alert" className="px-3.5 pb-1 text-sm font-medium text-iron">
          {card.error}
          {report ? (
            <button
              type="button"
              onClick={() => report({ kind: 'PROBLEM', error: card.error ?? undefined })}
              className="ml-2 font-semibold underline underline-offset-2"
            >
              Report this
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-1 border-t border-line px-2 py-1.5">
        {open ? (
          <>
            <Button
              size="sm"
              variant="primary"
              onClick={onSave}
              disabled={nothingToSave}
              icon={<Check aria-hidden size={16} />}
            >
              {kind.save}
            </Button>
            {editable ? (
              <Button
                size="sm"
                variant="quiet"
                onClick={onEdit}
                icon={<Pencil aria-hidden size={16} />}
              >
                Edit
              </Button>
            ) : null}
            <IconButton label={`Dismiss ${title}`} onClick={onDismiss} className="ml-auto size-9">
              <X aria-hidden size={18} />
            </IconButton>
          </>
        ) : (
          <>
            <span
              className={cn(
                'px-1.5 py-1.5 text-sm font-medium',
                card.status === 'saved' ? 'text-celadon' : 'text-ink-soft',
              )}
            >
              {card.status === 'saved' ? (
                <Check aria-hidden size={16} className="mr-1 inline" />
              ) : null}
              {status}
            </span>
            {card.status === 'saved' && undoable ? (
              <Button
                size="sm"
                variant="quiet"
                onClick={onUndo}
                icon={<Undo2 aria-hidden size={16} />}
                className="ml-auto"
              >
                Undo
              </Button>
            ) : null}
            {card.status === 'saved' && link ? (
              <Link
                to={link.to}
                className={cn(
                  'px-2 py-1.5 text-sm font-semibold text-cobalt hover:underline',
                  !undoable && 'ml-auto',
                )}
              >
                {link.label}
              </Link>
            ) : null}
          </>
        )}
      </div>
    </article>
  );
}
