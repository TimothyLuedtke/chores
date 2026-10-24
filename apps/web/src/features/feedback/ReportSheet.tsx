import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FEEDBACK_KINDS,
  LIMITS,
  type CreateFeedbackBody,
  type FeedbackDto,
  type FeedbackKind,
} from '@chores/shared';
import { api } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';
import { readTrail, type ReportRequest } from '@/lib/trail';
import { Button } from '@/components/Button';
import { Segmented } from '@/components/Choice';
import { TextArea } from '@/components/Field';
import { ErrorNote } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { FEEDBACK_APP, KINDS, describeVisits, timeOf } from './labels';

const PROMPTS: Record<FeedbackKind, { label: string; hint: string }> = {
  SUGGESTION: {
    label: 'What would you like?',
    hint: 'Something to add, change, or make easier.',
  },
  PROBLEM: {
    label: 'What happened?',
    hint: 'What you were doing, and what you expected instead.',
  },
  NOTE: { label: 'Your note', hint: 'Anything worth writing down for the household.' },
};

/**
 * Writes a suggestion, a note, or a problem report. A problem report offers
 * what happened before it, the screens and errors this tab remembers, each
 * one shown so the person decides what to send.
 */
export function ReportSheet({ request, onClose }: { request: ReportRequest; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [kind, setKind] = useState<FeedbackKind>(
    request.kind ?? (request.error ? 'PROBLEM' : 'SUGGESTION'),
  );
  const [text, setText] = useState('');
  // What happened before, as it stood when the form opened.
  const [trail] = useState(readTrail);
  const [errorsIncluded, setErrorsIncluded] = useState(() => trail.errors.map(() => true));
  const [screensIncluded, setScreensIncluded] = useState(true);

  const send = useMutation({
    mutationFn: (body: CreateFeedbackBody) => api.post<FeedbackDto>('/feedback', body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.feedback.all });
      toast({
        message: 'Thanks. It’s in Feedback for everyone to see.',
        action: { label: 'View', onClick: () => void navigate('/feedback') },
      });
      onClose();
    },
  });

  const submit = () => {
    if (!text.trim()) return;
    send.mutate({
      app: FEEDBACK_APP,
      kind,
      text: text.trim(),
      ...(kind === 'PROBLEM'
        ? {
            context: {
              errors: trail.errors.filter((_, i) => errorsIncluded[i]),
              visits: screensIncluded ? trail.visits : [],
              screen: `${window.innerWidth}×${window.innerHeight}`,
            },
          }
        : {}),
    });
  };

  const prompt = PROMPTS[kind];
  const hasTrail = trail.errors.length > 0 || trail.visits.length > 0;

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title="Feedback"
      description="Everyone in the household can read it."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            pending={send.isPending}
            disabled={!text.trim()}
            onClick={submit}
          >
            Send
          </Button>
        </>
      }
    >
      <Segmented
        label="Kind of feedback"
        className="w-full"
        size="sm"
        options={FEEDBACK_KINDS.map((value) => ({ value, label: KINDS[value].label }))}
        value={kind}
        onChange={setKind}
      />
      <TextArea
        className="mt-4"
        label={prompt.label}
        hint={prompt.hint}
        rows={4}
        maxLength={LIMITS.feedbackText}
        value={text}
        onChange={(event) => setText(event.target.value)}
        autoFocus
      />

      {kind === 'PROBLEM' ? (
        <fieldset className="mt-5">
          <legend className="text-sm font-semibold">Include what happened before this</legend>
          {hasTrail ? (
            <>
              <p className="text-sm text-ink-soft">
                Untick anything you’d rather not send. The app’s version and your browser are added
                too.
              </p>
              <div className="mt-2 flex flex-col">
                {trail.errors.map((error, i) => (
                  <label
                    key={`${error.at}-${i}`}
                    className="flex cursor-pointer items-start gap-3 border-b border-line py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cobalt"
                  >
                    <input
                      type="checkbox"
                      aria-label={`Include the error at ${timeOf(error.at)}: ${error.message}`}
                      className="mt-0.5 size-5 shrink-0 accent-(--cobalt)"
                      checked={errorsIncluded[i] ?? false}
                      onChange={(event) =>
                        setErrorsIncluded((current) =>
                          current.map((on, j) => (j === i ? event.target.checked : on)),
                        )
                      }
                    />
                    <span className="min-w-0 text-sm">
                      <span className="font-medium">
                        {timeOf(error.at)}
                        {error.message === request.error ? ' · the one you reported' : ''}
                      </span>
                      <span className="block text-ink-soft">“{error.message}”</span>
                    </span>
                  </label>
                ))}
                {trail.visits.length > 0 ? (
                  <label className="flex cursor-pointer items-start gap-3 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cobalt">
                    <input
                      type="checkbox"
                      aria-label="Include the screens you visited"
                      className="mt-0.5 size-5 shrink-0 accent-(--cobalt)"
                      checked={screensIncluded}
                      onChange={(event) => setScreensIncluded(event.target.checked)}
                    />
                    <span className="min-w-0 text-sm">
                      <span className="font-medium">Screens</span>
                      <span className="block text-ink-soft">{describeVisits(trail.visits)}</span>
                    </span>
                  </label>
                ) : null}
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-soft">
              Nothing to add from this tab. The app’s version and your browser are added.
            </p>
          )}
        </fieldset>
      ) : null}

      {send.error ? <ErrorNote error={send.error} /> : null}
    </Sheet>
  );
}
