import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCopy, MessageSquarePlus, Trash2 } from 'lucide-react';
import {
  FEEDBACK_STATUSES,
  LIMITS,
  type FeedbackDto,
  type FeedbackStatus,
  type FeedbackSummaryDto,
  type UpdateFeedbackBody,
} from '@chores/shared';
import { api, errorMessage } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useIsAdmin, useSession } from '@/lib/data';
import { formatTimestamp } from '@/lib/dates';
import { plural } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { useReport } from '@/lib/trail';
import { Button, IconButton } from '@/components/Button';
import { Segmented } from '@/components/Choice';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { SelectField, TextArea } from '@/components/Field';
import { EmptyState, ErrorNote, Loaded, Page, PageHeader, Section } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { KINDS, STATUSES, describeVisits, isOpenStatus, timeOf } from './labels';

/** How many pieces of feedback others added or changed since this member last looked. */
export function useFeedbackUnseen(): number {
  const summary = useQuery({
    queryKey: qk.feedback.summary,
    queryFn: () => api.get<FeedbackSummaryDto>('/feedback/summary'),
    staleTime: 60_000,
  });
  return summary.data?.unseen ?? 0;
}

/** The open items as plain text, to paste into a conversation about fixing them. */
export function feedbackAsText(items: FeedbackDto[]): string {
  const lines = [`Chores feedback: ${plural(items.length, 'open item')}`, ''];
  items.forEach((item, index) => {
    const from = item.householdName ? ` (${item.householdName})` : '';
    lines.push(
      `${index + 1}. [${KINDS[item.kind].label}] from ${item.authorName}${from}, ${formatTimestamp(item.createdAt)}, ${STATUSES[item.status]}`,
    );
    for (const line of item.text.split('\n')) lines.push(`   ${line}`);
    if (item.reply) lines.push(`   Reply from ${item.repliedByName ?? 'an admin'}: ${item.reply}`);
    const context = item.context;
    if (context) {
      for (const error of context.errors) {
        lines.push(`   Error at ${timeOf(error.at)} on ${error.path}: "${error.message}"`);
      }
      if (context.visits.length) lines.push(`   Screens: ${describeVisits(context.visits)}`);
      const about = [
        context.appVersion && `version ${context.appVersion}`,
        context.screen && `window ${context.screen}`,
        context.browser,
      ].filter(Boolean);
      if (about.length) lines.push(`   ${about.join(' · ')}`);
    }
    lines.push('');
  });
  return lines.join('\n').trimEnd();
}

function Details({ item }: { item: FeedbackDto }) {
  const context = item.context;
  if (!context) return null;
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer font-semibold text-ink-soft">Details</summary>
      <dl className="mt-1.5 flex flex-col gap-1.5 text-ink-soft">
        {context.errors.map((error, i) => (
          <div key={`${error.at}-${i}`}>
            <dt className="font-medium text-ink">
              Error at {timeOf(error.at)}, on {error.path}
            </dt>
            <dd>“{error.message}”</dd>
          </div>
        ))}
        {context.visits.length ? (
          <div>
            <dt className="font-medium text-ink">Screens</dt>
            <dd>{describeVisits(context.visits)}</dd>
          </div>
        ) : null}
        <div>
          <dt className="font-medium text-ink">Version and device</dt>
          <dd className="break-words">
            {[context.appVersion ?? 'version unknown', context.screen, context.browser]
              .filter(Boolean)
              .join(' · ')}
          </dd>
        </div>
      </dl>
    </details>
  );
}

/** Status and reply, for an admin. Saves both at once. */
function Manage({ item, onDone }: { item: FeedbackDto; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<FeedbackStatus>(item.status);
  const [reply, setReply] = useState(item.reply ?? '');
  const save = useMutation({
    mutationFn: (body: UpdateFeedbackBody) => api.patch<FeedbackDto>(`/feedback/${item.id}`, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.feedback.all });
      onDone();
    },
  });
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-md border border-line bg-sunken/50 p-3">
      <SelectField
        label="Status"
        value={status}
        onChange={(event) => setStatus(event.target.value as FeedbackStatus)}
      >
        {FEEDBACK_STATUSES.map((value) => (
          <option key={value} value={value}>
            {STATUSES[value]}
          </option>
        ))}
      </SelectField>
      <TextArea
        label="Reply"
        hint="Optional. Everyone in the household sees it."
        rows={2}
        maxLength={LIMITS.feedbackText}
        value={reply}
        onChange={(event) => setReply(event.target.value)}
      />
      {save.error ? <ErrorNote error={save.error} /> : null}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="primary"
          pending={save.isPending}
          onClick={() => save.mutate({ status, reply })}
        >
          Save
        </Button>
        <Button size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function FeedbackItem({
  item,
  canManage,
  canRemove,
  onRemove,
}: {
  item: FeedbackDto;
  canManage: boolean;
  canRemove: boolean;
  onRemove: () => void;
}) {
  const [managing, setManaging] = useState(false);
  const { label, Icon } = KINDS[item.kind];
  return (
    <li className="border-b border-line py-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span
              className={cn(
                'inline-flex items-center gap-1 font-semibold',
                item.kind === 'PROBLEM' ? 'text-iron' : 'text-cobalt',
              )}
            >
              <Icon aria-hidden size={15} />
              {label}
            </span>
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-xs font-semibold',
                item.status === 'NEW' && 'bg-ochre-wash text-ochre',
                item.status === 'PLANNED' && 'bg-cobalt-wash text-cobalt',
                item.status === 'DONE' && 'bg-celadon-wash text-celadon',
                item.status === 'WONT_DO' && 'bg-sunken text-ink-soft',
              )}
            >
              {STATUSES[item.status]}
            </span>
          </p>
          <p className="mt-0.5 text-sm text-ink-faint">
            {item.authorName}
            {item.householdName ? `, ${item.householdName}` : ''} ·{' '}
            {formatTimestamp(item.createdAt)}
          </p>
        </div>
        {canRemove ? (
          <IconButton label="Remove this feedback" onClick={onRemove} className="-mt-2 -mr-2">
            <Trash2 aria-hidden size={18} />
          </IconButton>
        ) : null}
      </div>
      <p className="mt-2 whitespace-pre-wrap">{item.text}</p>
      {item.reply ? (
        <div className="mt-2 rounded-md border-l-4 border-cobalt bg-cobalt-wash/60 px-3 py-2 text-sm">
          <p className="font-semibold text-cobalt">
            {item.repliedByName ?? 'An admin'} replied
            {item.repliedAt ? `, ${formatTimestamp(item.repliedAt)}` : ''}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap">{item.reply}</p>
        </div>
      ) : null}
      <Details item={item} />
      {canManage ? (
        managing ? (
          <Manage item={item} onDone={() => setManaging(false)} />
        ) : (
          <Button
            variant="quiet"
            size="sm"
            className="mt-1 -ml-3"
            onClick={() => setManaging(true)}
          >
            {item.reply ? 'Change status or reply' : 'Reply or change status'}
          </Button>
        )
      ) : null}
    </li>
  );
}

/**
 * Suggestions, notes, and problem reports for the household to see, with what
 * came of each. Admins set the status and reply.
 */
export function FeedbackPage() {
  const { member, user } = useSession();
  const isAdmin = useIsAdmin();
  const report = useReport();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [everyone, setEveryone] = useState(false);
  const [removing, setRemoving] = useState<FeedbackDto | null>(null);

  const list = useQuery({
    queryKey: qk.feedback.list(everyone),
    queryFn: () => api.get<FeedbackDto[]>(everyone ? '/feedback?everyone=true' : '/feedback'),
  });

  // Opening the page, and anything new arriving while it is open, counts as seen.
  const seen = useMutation({
    mutationFn: () => api.post('/feedback/seen'),
    onSuccess: () =>
      queryClient.setQueryData<FeedbackSummaryDto>(qk.feedback.summary, { unseen: 0 }),
  });
  const { mutate: markSeen } = seen;
  useEffect(() => {
    if (list.dataUpdatedAt) markSeen();
  }, [list.dataUpdatedAt, markSeen]);

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/feedback/${id}`),
    onSuccess: () => {
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: qk.feedback.all });
    },
  });

  const copyOpen = async (items: FeedbackDto[]) => {
    try {
      await navigator.clipboard.writeText(feedbackAsText(items));
      toast({ message: `Copied ${plural(items.length, 'open item')}` });
    } catch (error) {
      toast({ message: errorMessage(error), tone: 'error' });
    }
  };

  // An admin, or the app's owner, who can see other households' feedback too.
  const canManage = user.isAppOwner || isAdmin;

  return (
    <Page>
      <PageHeader
        title="Feedback"
        lead="Suggestions, notes, and problems. Everyone in the household can read them."
        back={{ to: '/more', label: 'More', phoneOnly: true }}
        actions={
          report ? (
            <Button
              variant="primary"
              icon={<MessageSquarePlus aria-hidden size={18} />}
              onClick={() => report({ kind: 'SUGGESTION' })}
            >
              New
            </Button>
          ) : null
        }
      />
      {user.isAppOwner ? (
        <Segmented
          label="Whose feedback"
          className="mb-4"
          size="sm"
          options={[
            { value: 'mine', label: 'This household' },
            { value: 'all', label: 'Every household' },
          ]}
          value={everyone ? 'all' : 'mine'}
          onChange={(value) => setEveryone(value === 'all')}
        />
      ) : null}
      <Loaded query={list}>
        {(items) => {
          const open = items.filter((item) => isOpenStatus(item.status));
          const closed = items.filter((item) => !isOpenStatus(item.status));
          const row = (item: FeedbackDto) => (
            <FeedbackItem
              key={item.id}
              item={item}
              canManage={canManage}
              canRemove={item.authorMemberId === member.id || canManage}
              onRemove={() => setRemoving(item)}
            />
          );
          if (items.length === 0) {
            return (
              <EmptyState
                title="Nothing yet."
                action={
                  report ? (
                    <Button onClick={() => report({ kind: 'SUGGESTION' })}>
                      Write the first one
                    </Button>
                  ) : null
                }
              >
                Suggest something, note something down, or report something that isn’t working. When
                something goes wrong, the error itself has a Report this link.
              </EmptyState>
            );
          }
          return (
            <>
              <Section
                title="Open"
                aside={
                  isAdmin && open.length > 0 ? (
                    <Button
                      size="sm"
                      variant="quiet"
                      icon={<ClipboardCopy aria-hidden size={16} />}
                      onClick={() => void copyOpen(open)}
                    >
                      Copy open items
                    </Button>
                  ) : (
                    <span className="tabular">{open.length}</span>
                  )
                }
              >
                {open.length > 0 ? (
                  <ul>{open.map(row)}</ul>
                ) : (
                  <p className="py-4 text-ink-soft">
                    Nothing open. Everything has been dealt with.
                  </p>
                )}
              </Section>
              {closed.length > 0 ? (
                <details className="mt-8">
                  <summary className="cursor-pointer border-b-2 border-ink pb-1.5 text-lg font-semibold">
                    Done and closed{' '}
                    <span className="tabular text-sm text-ink-soft">({closed.length})</span>
                  </summary>
                  <ul>{closed.map(row)}</ul>
                </details>
              ) : null}
            </>
          );
        }}
      </Loaded>

      {removing ? (
        <ConfirmSheet
          title="Remove this feedback?"
          confirmLabel="Remove"
          pending={remove.isPending}
          error={remove.error}
          onClose={() => setRemoving(null)}
          onConfirm={() => remove.mutate(removing.id)}
        >
          <p>It goes for everyone in the household, along with any reply.</p>
        </ConfirmSheet>
      ) : null}
    </Page>
  );
}
