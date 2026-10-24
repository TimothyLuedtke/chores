import { cn } from '@/lib/cn';
import { dueLabel } from '@/lib/dates';

/** When a step is planned for: "Today", "Sat", "2 days late" in red. */
export function StepDate({ plannedOn, today }: { plannedOn: string; today: string }) {
  const late = plannedOn < today;
  return (
    <span className={cn('text-sm', late ? 'font-medium text-iron' : 'text-ink-soft')}>
      <span className="sr-only">Planned for </span>
      {dueLabel(plannedOn, today)}
    </span>
  );
}
