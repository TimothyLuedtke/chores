import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Check, Pencil, Plus, X } from 'lucide-react';
import type { AssistantChanges, ChoreDetailDto, ChoreDto } from '@chores/shared';
import { cn } from '@/lib/cn';
import { useAreas, useMembers, useTags } from '@/lib/data';
import { describeAssignment, describeSchedule, formatMinutes, joinList } from '@/lib/describe';
import { Button, IconButton } from '@/components/Button';
import { scheduleOf } from '@/features/chores/choreFormValues';
import { bodyToForm, withChanges, type Card } from './conversation';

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
    tags: (ids: string[] | undefined) =>
      ids?.length
        ? joinList(ids.map((id) => tags.find((t) => t.id === id)?.name ?? 'A tag'))
        : 'None',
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
      {body.areaId ? <Row label="Area">{names.area(body.areaId)}</Row> : null}
      {body.tagIds?.length ? <Row label="Tags">{names.tags(body.tagIds)}</Row> : null}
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
  names,
}: {
  current: ChoreDetailDto;
  changes: AssistantChanges;
  names: Names;
}) {
  const after = withChanges(current, changes);
  const has = (keys: readonly string[]) => keys.some((key) => key in changes);
  const minutes = (value: number | null) => (value ? formatMinutes(value) : 'Not set');
  if (Object.keys(changes).length === 0) {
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
      {has(['areaId']) ? (
        <Row label="Area">
          <Change before={names.area(current.areaId)} after={names.area(after.areaId)} />
        </Row>
      ) : null}
      {has(['tagIds']) ? (
        <Row label="Tags">
          <Change before={names.tags(current.tagIds)} after={names.tags(after.tagIds)} />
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

const STATUS_LABEL: Partial<Record<Card['status'], string>> = {
  saving: 'Saving…',
  saved: 'Saved',
  dismissed: 'Dismissed',
  replaced: 'Replaced below',
};

/**
 * One proposed new chore or change, set apart from the messages around it.
 * Pressing it opens the chore form to adjust it; nothing is saved until Save.
 */
export function ProposalCard({
  card,
  onEdit,
  onSave,
  onDismiss,
}: {
  card: Card;
  onEdit: () => void;
  onSave: () => void;
  onDismiss: () => void;
}) {
  const names = useNames();
  const isNew = card.kind === 'create';
  const title = isNew ? card.body.name : card.current.name;
  const open = card.status === 'pending';
  const closed = card.status === 'dismissed' || card.status === 'replaced';
  const nothingToSave = card.kind === 'update' && Object.keys(card.changes).length === 0;
  const status = STATUS_LABEL[card.status];

  const summary = (
    <>
      <p
        className={cn(
          'flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase',
          isNew ? 'text-celadon' : 'text-cobalt',
        )}
      >
        {isNew ? <Plus aria-hidden size={14} /> : <Pencil aria-hidden size={14} />}
        {isNew ? 'New chore' : 'Change'}
        {card.edited && open ? (
          <span className="font-medium text-ink-soft normal-case"> · edited by you</span>
        ) : null}
      </p>
      <p className={cn('mt-0.5 font-semibold', closed && 'line-through')}>{title}</p>
      {closed ? null : (
        <div className="mt-1.5">
          {card.kind === 'create' ? (
            <NewChoreDetails card={card} names={names} />
          ) : (
            <ChangeDetails current={card.current} changes={card.changes} names={names} />
          )}
        </div>
      )}
    </>
  );

  return (
    <article
      aria-label={`${isNew ? 'New chore' : 'Change'}: ${title}`}
      className={cn(
        'rounded-lg border border-l-4 bg-surface shadow-sm',
        isNew ? 'border-line border-l-celadon' : 'border-line border-l-cobalt',
        closed && 'opacity-60 shadow-none',
      )}
    >
      {open ? (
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
        <p role="alert" className="px-3.5 pb-1 text-sm font-medium text-iron">
          {card.error}
        </p>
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
              Save
            </Button>
            <Button
              size="sm"
              variant="quiet"
              onClick={onEdit}
              icon={<Pencil aria-hidden size={16} />}
            >
              Edit
            </Button>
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
            {card.status === 'saved' ? (
              <Link
                to={`/chores/${card.kind === 'create' ? card.savedChoreId : card.choreId}`}
                className="ml-auto px-2 py-1.5 text-sm font-semibold text-cobalt hover:underline"
              >
                Open chore
              </Link>
            ) : null}
          </>
        )}
      </div>
    </article>
  );
}
