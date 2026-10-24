import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Mic, RotateCcw, Sparkles, Square } from 'lucide-react';
import { Link } from 'react-router';
import { LIMITS } from '@chores/shared';
import { cn } from '@/lib/cn';
import { useMembers, useSession } from '@/lib/data';
import { useReport } from '@/lib/trail';
import { plural } from '@/lib/describe';
import { Button, IconButton } from '@/components/Button';
import { Chip } from '@/components/Choice';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { Sheet } from '@/components/Sheet';
import { CheckOffSheet } from '@/features/chores/CheckOffSheet';
import { ChoreForm } from '@/features/chores/ChoreForm';
import {
  changedFields,
  choreToForm,
  formToBody,
  type ChoreFormValues,
} from '@/features/chores/choreFormValues';
import type { AssistantControls } from './AssistantProvider';
import { ProjectCardEditor } from './ProjectCardEditor';
import { ProposalCard } from './ProposalCard';
import {
  bodyToForm,
  currentSuggestions,
  hasSomethingToSave,
  isOpen,
  isProjectCard,
  newNamesOf,
  withChanges,
  type Card,
  type ChoreCard,
} from './conversation';
import { useDictation } from './useDictation';

/** What each scope is for, said at the top of an empty conversation. */
const INTRO = {
  chores: {
    description:
      'Add chores, change them, or say what’s been done. Nothing is saved until you confirm it.',
    lead: 'Describe chores to add, changes to the ones you have, or what’s been done and by whom. You’ll see each one as a card to check, adjust, and confirm. For example:',
    examples: [
      'Vacuum the living room every Saturday. Sam and I take turns.',
      'I did the dishes last night, and Timberly took out the trash.',
      'Move taking out the bins to Thursday nights.',
    ],
  },
  projects: {
    description:
      'Plan projects, keep them up to date, write them up, and log time. Nothing is saved until you confirm it.',
    lead: 'Describe a project to plan, what’s changed on one, what happened, or time you spent on it. You’ll see each one as a card to check, adjust, and confirm. For example:',
    examples: [
      'Plan painting the hall: two coats, we start next weekend.',
      'I spent two hours on the rack last night, and it’s done.',
      'Add four 8 TB drives at $160 each to the supplies.',
    ],
  },
} as const;

type EditProps<K extends Card['kind']> = {
  card: Extract<Card, { kind: K }>;
  onDone: (change: Partial<Card>) => void;
  onClose: () => void;
};

/** The check-off sheet, opened over the conversation to adjust who did a chore and when. */
function EditCheckOff({ card, onDone, onClose }: EditProps<'complete'>) {
  const { today, member } = useSession();
  const members = useMembers().data ?? [];
  return (
    <CheckOffSheet
      open
      onOpenChange={(open) => !open && onClose()}
      chore={card.current}
      members={members.filter((m) => m.isActive)}
      meId={member.id}
      today={today}
      initial={card.body}
      title={`Adjust: ${card.current.name}`}
      submitLabel="Done"
      onSubmit={(body) =>
        onDone({
          body: {
            doneBy: body.doneBy ?? [member.id],
            doneOn: body.doneOn ?? today,
            actualMinutes: body.actualMinutes ?? null,
          },
        })
      }
    />
  );
}

/** Opens the right form for a card: the check-off sheet, or the chore form. Saves nothing itself. */
function EditCard({
  card,
  onDone,
  onClose,
}: { card: Card } & Omit<EditProps<Card['kind']>, 'card'>) {
  if (isProjectCard(card)) {
    return <ProjectCardEditor card={card} onDone={onDone} onClose={onClose} />;
  }
  return <EditChoreCard card={card} onDone={onDone} onClose={onClose} />;
}

function EditChoreCard({
  card,
  onDone,
  onClose,
}: { card: ChoreCard } & Omit<EditProps<Card['kind']>, 'card'>) {
  return card.kind === 'complete' ? (
    <EditCheckOff card={card} onDone={onDone} onClose={onClose} />
  ) : (
    <EditChore card={card} onDone={onDone} onClose={onClose} />
  );
}

/** The chore form, opened over the conversation to adjust one card. */
function EditChore({ card, onDone, onClose }: EditProps<'create' | 'update'>) {
  const { today } = useSession();
  // The form's starting point, and for a change, the chore it is measured against.
  const [start] = useState<{ initial: ChoreFormValues; baseline: ChoreFormValues | null }>(() =>
    card.kind === 'create'
      ? { initial: bodyToForm(card.body), baseline: null }
      : {
          initial: choreToForm(withChanges(card.current, card.changes)),
          baseline: choreToForm(card.current),
        },
  );

  // The new area and tags the assistant proposed, each kept unless turned off here.
  const [proposed] = useState(() => newNamesOf(card));
  const [keep, setKeep] = useState<Set<string>>(
    () => new Set([proposed.newAreaName ?? '', ...proposed.newTagNames].filter(Boolean)),
  );
  const toggle = (name: string) =>
    setKeep((current) => {
      const next = new Set(current);
      if (!next.delete(name)) next.add(name);
      return next;
    });

  const submit = (values: ChoreFormValues) => {
    const newTagNames = proposed.newTagNames.filter((name) => keep.has(name));
    const keepArea = proposed.newAreaName !== null && keep.has(proposed.newAreaName);
    if (card.kind === 'create') {
      const body = formToBody(values, today, true);
      // An area picked in the form wins over making a new one.
      onDone({
        body,
        newAreaName: keepArea && !body.areaId ? proposed.newAreaName : null,
        newTagNames,
      });
    } else {
      const changes = changedFields(
        formToBody(start.baseline as ChoreFormValues, today, false),
        formToBody(values, today, false),
      );
      onDone({
        changes,
        newAreaName: keepArea && !('areaId' in changes) ? proposed.newAreaName : null,
        newTagNames,
      });
    }
  };

  return (
    <Sheet
      open
      wide
      onOpenChange={(open) => !open && onClose()}
      title={
        card.kind === 'create'
          ? 'Adjust the new chore'
          : `Adjust the change to ${card.current.name}`
      }
      description="Nothing is saved yet. Save it from its card in the conversation."
    >
      {proposed.newAreaName || proposed.newTagNames.length ? (
        <div className="mb-4 rounded-md bg-sunken px-3 py-2.5">
          <p className="text-sm text-ink-soft">
            New, made when you save. Turn one off to leave it out
            {proposed.newAreaName ? ', or pick an area below instead' : ''}.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {proposed.newAreaName ? (
              <Chip
                selected={keep.has(proposed.newAreaName)}
                onToggle={() => toggle(proposed.newAreaName as string)}
              >
                Area: {proposed.newAreaName}
              </Chip>
            ) : null}
            {proposed.newTagNames.map((name) => (
              <Chip key={name} selected={keep.has(name)} onToggle={() => toggle(name)}>
                Tag: {name}
              </Chip>
            ))}
          </div>
        </div>
      ) : null}
      <ChoreForm
        mode={card.kind === 'create' ? 'create' : 'edit'}
        initial={start.initial}
        today={today}
        pending={false}
        error={null}
        onSubmit={submit}
        onCancel={onClose}
        submitLabel="Done"
      />
    </Sheet>
  );
}

/** How long a pause in speech sends what was said, in voice mode. */
export const PAUSE_TO_SEND_MS = 1500;

function Composer({
  sending,
  voice,
  suggestions,
  onSend,
}: {
  sending: boolean;
  /** Listening starts by itself, a pause in speech sends, and a big button offers the next turn. */
  voice: boolean;
  /** Short replies the assistant expects, each sent with one tap. */
  suggestions: string[];
  onSend: (text: string) => void;
}) {
  const [text, setText] = useState('');
  // True while the words in the box came from speech; typing makes them the person's to send.
  const heard = useRef(false);
  const dictation = useDictation((words) => {
    heard.current = true;
    setText((current) => (current.trim() ? `${current.trimEnd()} ${words}` : words));
  });
  const { listening, interim, start, stop } = dictation;

  const submit = useCallback(() => {
    if (!text.trim() || sending) return;
    heard.current = false;
    stop();
    onSend(text);
    setText('');
  }, [onSend, sending, stop, text]);

  // A suggestion is sent as it stands; anything half said or typed is set aside.
  const sendSuggestion = (suggestion: string) => {
    if (sending) return;
    heard.current = false;
    stop();
    setText('');
    onSend(suggestion);
  };

  // Opened to talk: start listening straight away. Where the browser needs a
  // tap first, it does not start, and the big button below offers one.
  const started = useRef(false);
  useEffect(() => {
    if (!voice || started.current) return;
    started.current = true;
    start();
  }, [start, voice]);

  // In voice mode a pause in speech sends: once the words have settled and
  // nothing new is heard for a moment. Typed words wait for Send.
  useEffect(() => {
    if (!voice || !heard.current || interim || !text.trim() || sending) return;
    const timer = setTimeout(submit, PAUSE_TO_SEND_MS);
    return () => clearTimeout(timer);
  }, [interim, sending, submit, text, voice]);

  return (
    <form
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {suggestions.length > 0 && !sending ? (
        <ul aria-label="Suggested replies" className="mb-3 flex flex-wrap gap-2">
          {suggestions.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                onClick={() => sendSuggestion(suggestion)}
                className="rounded-full border border-cobalt/40 bg-cobalt-wash px-3 py-1.5 text-left text-sm font-medium text-cobalt hover:border-cobalt"
              >
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {voice && dictation.supported ? (
        <div className="mb-3 flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={listening ? stop : start}
            disabled={sending}
            aria-pressed={listening}
            className={cn(
              'flex size-16 items-center justify-center rounded-full transition-colors disabled:opacity-50',
              listening
                ? 'animate-pulse bg-iron text-surface'
                : 'bg-cobalt text-on-cobalt hover:bg-cobalt-hover',
            )}
          >
            {listening ? (
              <Square aria-hidden size={22} className="fill-current" />
            ) : (
              <Mic aria-hidden size={28} />
            )}
            <span className="sr-only">{listening ? 'Stop listening' : 'Tap to talk'}</span>
          </button>
          <p aria-live="polite" className="text-sm text-ink-soft">
            {sending
              ? 'Sending…'
              : listening
                ? 'Listening. Pause when you’re done, and it sends.'
                : 'Tap to talk'}
          </p>
        </div>
      ) : null}
      <div className="flex items-end gap-2">
        <label className="sr-only" htmlFor="assistant-message">
          Message to the assistant
        </label>
        <textarea
          id="assistant-message"
          rows={voice ? 1 : 2}
          maxLength={LIMITS.assistantText}
          value={text}
          onChange={(event) => {
            heard.current = false;
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            // Enter sends; Shift+Enter starts a new line.
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={
            listening
              ? 'Listening…'
              : dictation.supported
                ? voice
                  ? 'Or type here'
                  : 'Type, or press the microphone and talk'
                : 'Type, or use your keyboard’s microphone'
          }
          className="min-h-11 min-w-0 flex-1 resize-none rounded-md border border-line-strong bg-surface px-3 py-2.5 text-base placeholder:text-ink-faint focus:border-cobalt focus:outline-2 focus:outline-cobalt"
        />
        {dictation.supported && !voice ? (
          <IconButton
            label={listening ? 'Stop listening' : 'Talk instead of typing'}
            aria-pressed={listening}
            onClick={listening ? stop : start}
            className={cn(
              'border border-line-strong',
              listening && 'border-iron bg-iron-wash text-iron hover:bg-iron-wash',
            )}
          >
            {listening ? (
              <Square aria-hidden size={16} className="fill-current" />
            ) : (
              <Mic aria-hidden size={20} />
            )}
          </IconButton>
        ) : null}
        <IconButton
          type="submit"
          label="Send"
          disabled={!text.trim() || sending}
          className="bg-cobalt text-on-cobalt hover:bg-cobalt-hover hover:text-on-cobalt"
        >
          <ArrowUp aria-hidden size={20} />
        </IconButton>
      </div>
      {interim ? (
        <p aria-live="polite" className="mt-1.5 text-sm text-ink-faint italic">
          {interim}…
        </p>
      ) : null}
      {dictation.problem ? (
        <p role="alert" className="mt-1.5 text-sm font-medium text-iron">
          {dictation.problem}
        </p>
      ) : null}
    </form>
  );
}

/**
 * The conversation with the assistant. The person types or talks; each reply
 * comes with cards for the chores it would add or change, which they can
 * adjust in the chore form and save one by one or all together.
 */
export function AssistantSheet({
  open,
  onOpenChange,
  controls,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  controls: AssistantControls;
}) {
  const { conversation, sending } = controls;
  const report = useReport();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmStartOver, setConfirmStartOver] = useState(false);

  const cards = Object.values(conversation.cards);
  const waiting = cards.filter((card) => isOpen(card) && hasSomethingToSave(card));
  const saving = cards.some((card) => card.status === 'saving');
  const editingCard = editing ? conversation.cards[editing] : undefined;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Assistant"
      description={INTRO[controls.scope].description}
      footer={
        <div className="flex w-full flex-col gap-2">
          {waiting.length > 0 ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-ink-soft">{plural(waiting.length, 'unsaved change')}</p>
              <Button
                size="sm"
                variant="primary"
                pending={saving}
                onClick={() => void controls.saveAll()}
              >
                {waiting.length === 1 ? 'Save it' : `Save all ${waiting.length}`}
              </Button>
            </div>
          ) : null}
          <Composer
            sending={sending}
            voice={controls.voice}
            suggestions={currentSuggestions(conversation)}
            onSend={controls.send}
          />
        </div>
      }
    >
      <div className="flex flex-col gap-4" aria-live="polite">
        {conversation.turns.length === 0 ? (
          <div className="rounded-2xl rounded-bl-sm bg-sunken px-3.5 py-3">
            <p className="flex items-center gap-1.5 font-semibold">
              <Sparkles aria-hidden size={16} className="text-cobalt" />
              What should change?
            </p>
            <p className="mt-1 text-ink-soft">{INTRO[controls.scope].lead}</p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {INTRO[controls.scope].examples.map((example) => (
                <li key={example}>
                  <button
                    type="button"
                    className="text-left text-sm text-cobalt hover:underline"
                    onClick={() => controls.send(example)}
                  >
                    “{example}”
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-ink-soft">
              To open this already listening, from your home screen or your phone’s action button,
              see{' '}
              <Link to="/settings#talk" className="font-semibold text-cobalt hover:underline">
                Talk to the assistant
              </Link>{' '}
              in Settings.
            </p>
          </div>
        ) : (
          <div className="-mb-2 flex justify-end">
            <Button
              size="sm"
              variant="quiet"
              icon={<RotateCcw aria-hidden size={14} />}
              disabled={sending}
              onClick={() =>
                waiting.length > 0 ? setConfirmStartOver(true) : controls.startOver()
              }
            >
              Start over
            </Button>
          </div>
        )}

        {conversation.turns.map((turn) =>
          turn.role === 'user' ? (
            <p
              key={turn.id}
              className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-cobalt px-3.5 py-2 whitespace-pre-wrap text-on-cobalt"
            >
              <span className="sr-only">You said: </span>
              {turn.text}
            </p>
          ) : (
            <div key={turn.id} className="flex flex-col gap-2.5">
              <div
                className={cn(
                  'max-w-[85%] rounded-2xl rounded-bl-sm px-3.5 py-2',
                  turn.failed ? 'border border-iron/40 bg-iron-wash text-iron' : 'bg-sunken',
                )}
              >
                <span className="sr-only">Assistant: </span>
                {turn.text}
                {turn.failed ? (
                  <span className="mt-1 -ml-3 flex flex-wrap gap-1">
                    <Button
                      size="sm"
                      variant="quiet"
                      className="text-iron hover:bg-iron/10"
                      onClick={controls.retry}
                      disabled={sending}
                    >
                      Try again
                    </Button>
                    {report ? (
                      <Button
                        size="sm"
                        variant="quiet"
                        className="text-iron hover:bg-iron/10"
                        onClick={() => report({ kind: 'PROBLEM', error: turn.text })}
                      >
                        Report this
                      </Button>
                    ) : null}
                  </span>
                ) : null}
              </div>
              {turn.cardIds.map((id) => {
                const card = conversation.cards[id];
                return card ? (
                  <ProposalCard
                    key={id}
                    card={card}
                    onEdit={() => setEditing(id)}
                    onSave={() => void controls.save(id)}
                    onUndo={() => void controls.undo(id)}
                    onDismiss={() => controls.dismiss(id)}
                  />
                ) : null;
              })}
              {turn.notes.length > 0 ? (
                <ul className="list-disc rounded-md border border-ochre/40 bg-ochre-wash py-2 pr-3 pl-7 text-sm text-ochre">
                  {turn.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ),
        )}

        {sending ? (
          <p
            role="status"
            className="w-fit animate-pulse rounded-2xl rounded-bl-sm bg-sunken px-3.5 py-2 text-ink-soft"
          >
            Thinking…
          </p>
        ) : null}
        {/* Brings the newest message into view: a new key mounts it again after each one. */}
        <div
          key={`${conversation.turns.length}:${sending}`}
          ref={(element) => element?.scrollIntoView({ block: 'end' })}
        />
      </div>

      {editingCard && isOpen(editingCard) ? (
        <EditCard
          key={editingCard.id}
          card={editingCard}
          onClose={() => setEditing(null)}
          onDone={(change) => {
            controls.edit(editingCard.id, change);
            setEditing(null);
          }}
        />
      ) : null}

      {confirmStartOver ? (
        <ConfirmSheet
          title="Start a new conversation?"
          confirmLabel="Start over"
          onClose={() => setConfirmStartOver(false)}
          onConfirm={() => {
            controls.startOver();
            setConfirmStartOver(false);
          }}
        >
          <p>
            {plural(waiting.length, 'change')} in this conversation{' '}
            {waiting.length === 1 ? 'has' : 'have'} not been saved, and will be lost.
          </p>
        </ConfirmSheet>
      ) : null}
    </Sheet>
  );
}
