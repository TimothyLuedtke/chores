import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import type { GoogleConnectionDto, UpdateGoogleConnectionBody } from '@chores/shared';
import { api, errorMessage } from '@/lib/apiClient';
import { formatTimestamp } from '@/lib/dates';
import { qk } from '@/lib/queryKeys';
import { useOnline } from '@/lib/useOnline';
import { Button } from '@/components/Button';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { Toggle } from '@/components/Choice';
import { Loaded, Section } from '@/components/Page';
import { useToast } from '@/components/Toast';

const OUTCOME_MESSAGES: Record<string, { message: string; tone?: 'error' }> = {
  connected: { message: 'Google Calendar connected. Your chores will appear there shortly.' },
  denied: {
    message: 'Google Calendar was not connected, because access was not given.',
    tone: 'error',
  },
  error: { message: 'Google Calendar could not be connected. Try again.', tone: 'error' },
};

/**
 * The optional link to Google Calendar. Chores are copied one way, into a
 * calendar named "Chores" that the app creates and is the only one it can touch.
 */
export function GoogleSection() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const online = useOnline();
  const [searchParams, setSearchParams] = useSearchParams();

  // Google sends the person back here with the outcome in the address.
  const outcome = searchParams.get('google');
  useEffect(() => {
    if (!outcome) return;
    const note = OUTCOME_MESSAGES[outcome];
    if (note) toast({ ...note, duration: 7000 });
    const next = new URLSearchParams(searchParams);
    next.delete('google');
    setSearchParams(next, { replace: true });
    void queryClient.invalidateQueries({ queryKey: qk.google });
  }, [outcome, queryClient, searchParams, setSearchParams, toast]);

  const connection = useQuery({
    queryKey: qk.google,
    queryFn: () => api.get<GoogleConnectionDto>('/google/connection'),
    // While a sync is under way, look again every few seconds for the result.
    refetchInterval: (query) => (query.state.data?.syncPending ? 4000 : false),
  });

  const setData = (data: GoogleConnectionDto) => queryClient.setQueryData(qk.google, data);
  const fail = (error: unknown) => toast({ message: errorMessage(error), tone: 'error' });
  const update = useMutation({
    mutationFn: (body: UpdateGoogleConnectionBody) =>
      api.patch<GoogleConnectionDto>('/google/connection', body),
    onSuccess: setData,
    onError: fail,
  });
  const sync = useMutation({
    mutationFn: () => api.post<GoogleConnectionDto>('/google/sync'),
    onSuccess: setData,
    onError: fail,
  });
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const disconnect = useMutation({
    mutationFn: () => api.delete('/google/connection'),
    onSuccess: () => {
      setConfirmingDisconnect(false);
      void queryClient.invalidateQueries({ queryKey: qk.google });
      toast({ message: 'Google Calendar disconnected' });
    },
  });

  // Connecting leaves the app for Google's consent screen. Check the session
  // first: leaving with an expired one would land on a bare error page.
  const [connecting, setConnecting] = useState(false);
  const connect = async () => {
    setConnecting(true);
    try {
      await api.get('/google/connection');
      window.location.assign('/api/v1/google/connect');
    } catch (error) {
      setConnecting(false);
      fail(error);
    }
  };

  return (
    <Section title="Google Calendar">
      <Loaded query={connection} rows={2}>
        {(data) => {
          if (!data.available) {
            return (
              <p className="mt-3 max-w-prose text-ink-soft">
                Google Calendar is not set up on this copy of Chores. Whoever runs it can add Google
                credentials to turn it on. The calendar inside the app works either way.
              </p>
            );
          }
          if (!data.connected) {
            return (
              <div className="mt-3">
                <p className="max-w-prose text-ink-soft">
                  See your chores beside everything else in Google Calendar. Chores adds one
                  calendar, named “Chores”, to your Google account and keeps it up to date. It
                  cannot see or change your other calendars, and changes made in Google do not come
                  back here.
                </p>
                <p className="mt-2 max-w-prose text-ink-soft">
                  This is optional, and only for you. Nothing else in Chores needs a Google account.
                </p>
                <Button
                  variant="primary"
                  className="mt-4"
                  pending={connecting}
                  disabled={!online}
                  onClick={() => void connect()}
                >
                  Connect Google Calendar
                </Button>
              </div>
            );
          }
          return (
            <div className="mt-3 flex flex-col gap-4">
              <p>
                Connected
                {data.googleEmail ? (
                  <>
                    {' '}
                    as <span className="font-semibold">{data.googleEmail}</span>
                  </>
                ) : null}
                .
              </p>
              <Toggle
                label="Daily summary"
                hint="One all-day event each day for the coming week, listing the chores due that day."
                checked={data.summaryEnabled}
                disabled={update.isPending || !online}
                onChange={(checked) => update.mutate({ summaryEnabled: checked })}
              />
              <Toggle
                label="Events for single chores"
                hint="An event on the due date for each chore marked to have its own, such as monthly and one-time jobs."
                checked={data.eventsEnabled}
                disabled={update.isPending || !online}
                onChange={(checked) => update.mutate({ eventsEnabled: checked })}
              />
              <div className="rounded-md bg-sunken px-3 py-2.5 text-sm">
                {data.syncPending ? (
                  <p role="status" className="text-ink-soft">
                    Updating your calendar now.
                  </p>
                ) : data.lastSyncStatus === 'ERROR' ? (
                  <p role="alert" className="font-medium text-iron">
                    The last update did not go through. {data.lastSyncDetail}
                  </p>
                ) : data.lastSyncAt ? (
                  <p className="text-ink-soft">Last updated {formatTimestamp(data.lastSyncAt)}.</p>
                ) : (
                  <p className="text-ink-soft">Not updated yet.</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  icon={<RefreshCw aria-hidden size={16} />}
                  pending={sync.isPending}
                  disabled={data.syncPending || !online}
                  onClick={() => sync.mutate()}
                >
                  Update now
                </Button>
                <Button
                  variant="danger"
                  pending={disconnect.isPending}
                  disabled={!online}
                  onClick={() => {
                    disconnect.reset();
                    setConfirmingDisconnect(true);
                  }}
                >
                  Disconnect
                </Button>
              </div>
            </div>
          );
        }}
      </Loaded>
      {confirmingDisconnect ? (
        <ConfirmSheet
          title="Disconnect Google Calendar?"
          confirmLabel="Disconnect"
          pending={disconnect.isPending}
          error={disconnect.error}
          onClose={() => setConfirmingDisconnect(false)}
          onConfirm={() => disconnect.mutate()}
        >
          <p>
            The “Chores” calendar and every event in it are deleted from your Google account, and
            Chores gives up its access. Your chores here are not affected, and you can connect again
            at any time.
          </p>
        </ConfirmSheet>
      ) : null}
    </Section>
  );
}
