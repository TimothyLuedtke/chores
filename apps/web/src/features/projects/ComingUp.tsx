import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { ComingUpStepDto } from '@chores/shared';
import { errorMessage } from '@/lib/apiClient';
import { useSession } from '@/lib/data';
import { useOnline } from '@/lib/useOnline';
import { Segmented } from '@/components/Choice';
import { Section } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { useApp } from '@/app/appHead';
import { useComingUp, useUpdateStep } from './api';
import { PeopleStack } from './People';
import { StepDate } from './StepDate';

const WHOSE = [
  { value: 'all', label: 'Everyone' },
  { value: 'mine', label: 'Mine' },
] as const;

/** Whether a step belongs under "Mine": the signed-in person is named on it. */
export function isMine(item: ComingUpStepDto, memberId: string): boolean {
  return item.step.memberIds.includes(memberId);
}

/**
 * Late steps and those planned for the coming week, from every project under
 * way, soonest first, ticked off right here. Hidden when nothing is planned.
 */
export function ComingUp() {
  const { member, today } = useSession();
  const comingUp = useComingUp();
  const [params, setParams] = useSearchParams();
  const mine = params.get('mine') === '1';

  const all = comingUp.data ?? [];
  if (all.length === 0) return null;
  const shown = mine ? all.filter((item) => isMine(item, member.id)) : all;

  return (
    <Section
      title="Coming up"
      aside={
        <Segmented
          label="Whose steps"
          size="sm"
          options={WHOSE}
          value={mine ? 'mine' : 'all'}
          onChange={(value) => {
            const next = new URLSearchParams(params);
            if (value === 'mine') next.set('mine', '1');
            else next.delete('mine');
            setParams(next, { replace: true });
          }}
        />
      }
    >
      {shown.length === 0 ? (
        <p className="py-3 text-ink-soft">Nothing planned for you this week.</p>
      ) : (
        <StepRows items={shown} today={today} label="Steps coming up" />
      )}
    </Section>
  );
}

/**
 * Where a step opens: its project, at the step. Inside Projects that is a
 * page of its own; from Chores it is Projects' address.
 */
export function useStepLink(): (step: { id: string; projectId: string }) => {
  to?: string;
  href?: string;
} {
  const app = useApp();
  const { apps } = useSession();
  return (step) => {
    const path = `/${step.projectId}#step-${step.id}`;
    if (app === 'Projects') return { to: path };
    return { href: `${(apps.projects ?? '').replace(/\/$/, '')}${path}` };
  };
}

/** Steps as rows: ticked off right there, opened at their project, with who and when. */
export function StepRows({
  items,
  today,
  label,
}: {
  items: ComingUpStepDto[];
  today: string;
  label: string;
}) {
  const online = useOnline();
  const toast = useToast();
  const update = useUpdateStep();
  const linkFor = useStepLink();
  // Ticked here, shown ticked at once; the row goes when the list refreshes.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const untick = (stepId: string) =>
    setTicked((current) => new Set([...current].filter((id) => id !== stepId)));
  const late = items.filter((item) => (item.step.plannedOn ?? '') < today).length;
  const rowLink =
    'flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-md px-2 py-1.5 hover:bg-sunken';

  return (
    <>
      {late > 0 ? (
        <p className="sr-only">{late === 1 ? '1 step is late.' : `${late} steps are late.`}</p>
      ) : null}
      <ul aria-label={label}>
        {items.map(({ step, projectName }) => {
          const link = linkFor(step);
          const text = (
            <>
              <span className="truncate font-medium">{step.name}</span>
              <span className="truncate text-sm text-ink-soft">{projectName}</span>
            </>
          );
          return (
            <li key={step.id} className="flex items-center gap-2 border-b border-line py-1">
              <input
                type="checkbox"
                aria-label={`${step.name} done`}
                className="size-5 shrink-0 accent-(--celadon)"
                checked={ticked.has(step.id)}
                disabled={!online || ticked.has(step.id)}
                onChange={() => {
                  setTicked((current) => new Set(current).add(step.id));
                  update.mutate(
                    { id: step.id, body: { done: true } },
                    {
                      onSuccess: () => toast({ message: `Done: ${step.name}` }),
                      onError: (error) => {
                        untick(step.id);
                        toast({ message: errorMessage(error), tone: 'error' });
                      },
                    },
                  );
                }}
              />
              {link.to ? (
                <Link to={link.to} className={rowLink}>
                  {text}
                </Link>
              ) : (
                <a href={link.href} className={rowLink}>
                  {text}
                </a>
              )}
              <PeopleStack memberIds={step.memberIds} />
              {step.plannedOn ? (
                <span className="shrink-0">
                  <StepDate plannedOn={step.plannedOn} today={today} />
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * Today's project steps, for the Today page in either app: late ones and
 * those planned for today, yours first. Hidden when there are none, or when
 * this copy has no Projects.
 */
export function TodaySteps() {
  const { apps, member, today } = useSession();
  const comingUp = useComingUp(apps.projects !== null);
  const items = (comingUp.data ?? [])
    .filter((item) => (item.step.plannedOn ?? '') <= today)
    .sort((a, b) => Number(isMine(b, member.id)) - Number(isMine(a, member.id)));
  if (!apps.projects || items.length === 0) return null;
  return (
    <Section title="Project steps" aside={<span className="tabular">{items.length}</span>}>
      <StepRows items={items} today={today} label="Project steps for today" />
    </Section>
  );
}
