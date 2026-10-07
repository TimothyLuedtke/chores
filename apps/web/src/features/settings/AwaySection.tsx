import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import type { AwayPeriodDto, CreateAwayPeriodBody } from '@chores/shared';
import { ApiError, api, errorMessage } from '@/lib/apiClient';
import { useAwayPeriods, useHouseholdLists, useIsAdmin, useSession } from '@/lib/data';
import { addDays, formatDate } from '@/lib/dates';
import { qk } from '@/lib/queryKeys';
import { MemberName } from '@/components/Avatar';
import { Button, IconButton } from '@/components/Button';
import { SelectField, TextField } from '@/components/Field';
import { ErrorNote, Loaded, Section } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { invalidateChoreData } from '@/features/chores/mutations';

/**
 * Days when someone is away. Their turns pass to the next person, and chores
 * that are theirs alone wait until the day after they are back.
 */
export function AwaySection() {
  const { member, today } = useSession();
  const isAdmin = useIsAdmin();
  const lists = useHouseholdLists();
  const queryClient = useQueryClient();
  const toast = useToast();
  const away = useAwayPeriods();

  // Anyone can set dates for themselves and for a member who does not sign in. An admin can for anyone.
  const allowed = lists.activeMembers.filter((m) => isAdmin || m.id === member.id || !m.hasLogin);
  const [memberId, setMemberId] = useState(member.id);
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState(addDays(today, 6));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: qk.away });
    void invalidateChoreData(queryClient);
  };
  const add = useMutation({
    mutationFn: (body: CreateAwayPeriodBody) => api.post<AwayPeriodDto>('/away-periods', body),
    onSuccess: () => {
      refresh();
      toast({ message: 'Away dates added' });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/away-periods/${id}`),
    onSuccess: refresh,
    onError: (error) => toast({ message: errorMessage(error), tone: 'error' }),
  });

  const apiError = add.error instanceof ApiError ? add.error : null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!startsOn || !endsOn || endsOn < startsOn) return;
    add.mutate({ memberId, startsOn, endsOn });
  };

  return (
    <Section title="Away dates">
      <p className="mt-3 max-w-prose text-ink-soft">
        While someone is away, shared chores skip their turn, and chores that are theirs alone wait
        until the day after they are back.
      </p>
      <Loaded query={away} rows={2}>
        {(periods) => {
          const current = periods
            .filter((p) => p.endsOn >= today)
            .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
          if (current.length === 0)
            return <p className="mt-3 text-ink-soft">Nobody has away dates coming up.</p>;
          return (
            <ul className="mt-3 border-t border-line">
              {current.map((period) => {
                const who = lists.members.find((m) => m.id === period.memberId);
                const canRemove = allowed.some((m) => m.id === period.memberId);
                return (
                  <li
                    key={period.id}
                    className="flex min-h-12 items-center gap-3 border-b border-line"
                  >
                    {who ? (
                      <MemberName
                        member={who}
                        members={lists.members}
                        className="w-32 shrink-0 font-medium"
                      />
                    ) : null}
                    <span className="tabular min-w-0 flex-1 text-ink-soft">
                      {formatDate(period.startsOn, 'long')}
                      {period.endsOn !== period.startsOn
                        ? ` to ${formatDate(period.endsOn, 'long')}`
                        : null}
                      {period.startsOn <= today ? (
                        <span className="ml-3 font-medium text-ochre">Away now</span>
                      ) : null}
                    </span>
                    {canRemove ? (
                      <IconButton
                        label={`Remove away dates for ${who?.displayName ?? 'this member'}`}
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(period.id)}
                      >
                        <Trash2 aria-hidden size={18} />
                      </IconButton>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          );
        }}
      </Loaded>

      <form
        onSubmit={submit}
        className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_auto_auto_auto]"
        noValidate
      >
        {allowed.length > 1 ? (
          <SelectField
            label="Who"
            value={memberId}
            onChange={(event) => setMemberId(event.target.value)}
          >
            {allowed.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === member.id ? `${m.displayName} (you)` : m.displayName}
              </option>
            ))}
          </SelectField>
        ) : (
          <span className="hidden sm:block" />
        )}
        <TextField
          label="First day away"
          type="date"
          value={startsOn}
          onChange={(event) => {
            setStartsOn(event.target.value);
            if (endsOn < event.target.value) setEndsOn(event.target.value);
          }}
          error={apiError?.fieldMessage('startsOn')}
        />
        <TextField
          label="Last day away"
          type="date"
          min={startsOn}
          value={endsOn}
          onChange={(event) => setEndsOn(event.target.value)}
          error={
            endsOn < startsOn ? 'Pick the first day or later' : apiError?.fieldMessage('endsOn')
          }
        />
        <Button type="submit" pending={add.isPending}>
          Add away dates
        </Button>
      </form>
      {add.error && (apiError?.details.length ?? 0) === 0 ? <ErrorNote error={add.error} /> : null}
    </Section>
  );
}
