import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil } from 'lucide-react';
import {
  LIMITS,
  type AssistantChanges,
  type AssistantResultDto,
  type ChoreDetailDto,
  type ChoreDto,
} from '@chores/shared';
import { api, errorMessage } from '@/lib/apiClient';
import { useAreas, useMembers, useTags } from '@/lib/data';
import {
  describeAssignment,
  describeSchedule,
  formatMinutes,
  joinList,
  plural,
} from '@/lib/describe';
import { Button, ButtonLink } from '@/components/Button';
import { TextArea } from '@/components/Field';
import { EmptyState, ErrorNote, Loaded, Page, PageHeader, Section } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { scheduleOf } from '@/features/chores/choreFormValues';
import { invalidateChoreData } from '@/features/chores/mutations';
import {
  bodyToForm,
  draftFormPath,
  draftSetFrom,
  loadDrafts,
  saveDrafts,
  withChanges,
  type Draft,
  type DraftSet,
} from './drafts';
import { useAssistantStatus } from './status';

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

/** Turns ids into names for the review cards. */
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

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6rem_1fr] gap-2 py-1 text-sm">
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

const who = (
  chore: Pick<ChoreDto, 'assignmentKind' | 'ownerMemberId' | 'rotation' | 'rotationRule'>,
  names: Names,
) => describeAssignment(chore, names.member);

function CreateDetails({
  draft,
  names,
}: {
  draft: Extract<Draft, { kind: 'create' }>;
  names: Names;
}) {
  const { body } = draft;
  const schedule = scheduleOf(bodyToForm(body), body.startDate);
  return (
    <dl>
      <Row label="When">{describeSchedule(schedule)}</Row>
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
        <Row label="Steps">{joinList(body.subtasks.map((s) => s.name))}</Row>
      ) : null}
      {body.notes ? <Row label="Notes">{body.notes}</Row> : null}
    </dl>
  );
}

function UpdateDetails({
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

function DraftCard({
  draft,
  names,
  onToggle,
}: {
  draft: Draft;
  names: Names;
  onToggle: (include: boolean) => void;
}) {
  const title = draft.kind === 'create' ? draft.body.name : draft.current.name;
  return (
    <li className="border-b border-line py-4">
      <div className="flex items-start gap-3">
        {draft.applied ? (
          <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-celadon text-surface">
            <Check aria-hidden size={14} />
          </span>
        ) : (
          <input
            type="checkbox"
            className="mt-1 size-5 shrink-0 accent-(--cobalt)"
            checked={draft.include}
            onChange={(event) => onToggle(event.target.checked)}
            aria-label={`Include: ${title}`}
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">
            {draft.kind === 'create' ? 'New chore' : 'Change'}
            {draft.applied ? ' · Saved' : ''}
          </p>
          <h3 className="text-base font-semibold">
            {draft.kind === 'update' ? (
              <Link to={`/chores/${draft.choreId}`} className="hover:underline">
                {title}
              </Link>
            ) : (
              title
            )}
          </h3>
          {draft.heard ? (
            <p className="mt-0.5 text-sm text-ink-faint italic">“{draft.heard}”</p>
          ) : null}
          <div className="mt-2">
            {draft.kind === 'create' ? (
              <CreateDetails draft={draft} names={names} />
            ) : (
              <UpdateDetails current={draft.current} changes={draft.changes} names={names} />
            )}
          </div>
          {draft.error ? (
            <p role="alert" className="mt-2 text-sm font-medium text-iron">
              {draft.error}
            </p>
          ) : null}
          {!draft.applied ? (
            <ButtonLink
              to={draftFormPath(draft)}
              variant="quiet"
              size="sm"
              className="mt-1 -ml-3"
              icon={<Pencil aria-hidden size={16} />}
            >
              Edit before saving
            </ButtonLink>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function Review({
  set,
  onChange,
  onDone,
}: {
  set: DraftSet;
  onChange: (set: DraftSet) => void;
  onDone: () => void;
}) {
  const names = useNames();
  const queryClient = useQueryClient();
  const toast = useToast();
  const waiting = set.drafts.filter((draft) => draft.include && !draft.applied);
  const saved = set.drafts.filter((draft) => draft.applied).length;

  // One at a time, in order, so a failure is shown on its own card and the rest still save.
  const apply = useMutation({
    mutationFn: async () => {
      let drafts = set.drafts;
      for (const draft of waiting) {
        let update: Partial<Draft>;
        try {
          if (draft.kind === 'create') await api.post('/chores', draft.body);
          else await api.patch(`/chores/${draft.choreId}`, draft.changes);
          update = { applied: true, error: null };
        } catch (error) {
          update = { error: errorMessage(error) };
        }
        drafts = drafts.map((d) => (d.id === draft.id ? ({ ...d, ...update } as Draft) : d));
        onChange({ ...set, drafts });
      }
      return drafts;
    },
    onSettled: () => void invalidateChoreData(queryClient),
    onSuccess: (drafts) => {
      const done = drafts.filter((d) => d.applied).length - saved;
      const failed = drafts.filter((d) => d.include && !d.applied).length;
      if (done > 0) toast({ message: `Saved ${plural(done, 'change')}` });
      if (failed === 0) onDone();
    },
  });

  const toggle = (id: string, include: boolean) =>
    onChange({
      ...set,
      drafts: set.drafts.map((draft) => (draft.id === id ? { ...draft, include } : draft)),
    });

  return (
    <Section
      title="Check these before saving"
      aside={set.drafts.length > 0 ? plural(set.drafts.length, 'change') : undefined}
    >
      {set.notUnderstood.length > 0 ? (
        <div className="mt-4 rounded-md border border-ochre/40 bg-ochre-wash p-3 text-sm text-ochre">
          <p className="font-semibold">Not done</p>
          <ul className="mt-1 list-disc pl-5">
            {set.notUnderstood.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {set.drafts.length === 0 ? (
        <EmptyState title="Nothing to add or change.">
          Try saying which chore, how often, and who does it.
        </EmptyState>
      ) : (
        <>
          <ul aria-label="Proposed changes">
            {set.drafts.map((draft) => (
              <DraftCard
                key={draft.id}
                draft={draft}
                names={names}
                onToggle={(include) => toggle(draft.id, include)}
              />
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              variant="primary"
              pending={apply.isPending}
              disabled={waiting.length === 0}
              onClick={() => apply.mutate()}
            >
              Save {plural(waiting.length, 'change')}
            </Button>
            <Button variant="quiet" onClick={onDone} disabled={apply.isPending}>
              {saved > 0 ? 'Done' : 'Discard all'}
            </Button>
          </div>
        </>
      )}
    </Section>
  );
}

export function AssistantPage() {
  const navigate = useNavigate();
  const status = useAssistantStatus();
  const [set, setSet] = useState<DraftSet | null>(() => loadDrafts());
  const [text, setText] = useState(() => set?.text ?? '');

  const update = (next: DraftSet | null) => {
    setSet(next);
    saveDrafts(next);
  };

  const read = useMutation({
    mutationFn: (words: string) =>
      api.post<AssistantResultDto>('/assistant/proposals', { text: words }),
    onSuccess: (result, words) => update(draftSetFrom(words, result)),
  });

  return (
    <Page>
      <PageHeader
        title="Say what to change"
        lead="Add chores or change them by describing them. Nothing is saved until you check it."
        back={{ to: '/chores', label: 'Chores' }}
      />
      <Loaded query={status} rows={2}>
        {({ available }) =>
          !available ? (
            <EmptyState title="This is not set up on this server.">
              Whoever runs the app can switch it on by choosing an AI provider in its settings.
            </EmptyState>
          ) : (
            <>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (text.trim()) read.mutate(text.trim());
                }}
              >
                <TextArea
                  label="What should change?"
                  hint={`Tap the microphone on your keyboard to speak, or type. For example: “Vacuum every Saturday, Sam and I take turns. Clean the gutters in April and October. Move the bins to Thursday nights.”`}
                  rows={5}
                  maxLength={LIMITS.assistantText}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
                {read.error ? <ErrorNote error={read.error} /> : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    variant={set ? 'secondary' : 'primary'}
                    pending={read.isPending}
                    disabled={!text.trim()}
                  >
                    {set ? 'Read it again' : 'Read it'}
                  </Button>
                </div>
              </form>
              {set && !read.isPending ? (
                <div className="mt-8">
                  <Review
                    set={set}
                    onChange={update}
                    onDone={() => {
                      update(null);
                      void navigate('/chores');
                    }}
                  />
                </div>
              ) : null}
            </>
          )
        }
      </Loaded>
    </Page>
  );
}
