import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import type { ProjectDetailDto, ProjectSupplyDto } from '@chores/shared';
import { errorMessage } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useOnline } from '@/lib/useOnline';
import { Button } from '@/components/Button';
import { SelectField, TextArea, TextField } from '@/components/Field';
import { ErrorNote, Section } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { useAddSupply, useDeleteSupply, useUpdateSupply, withSupplyHave } from './api';
import { storeLabel } from './store';
import { usePressedTicks } from './usePressedTicks';

const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });

export function formatCents(cents: number): string {
  return money.format(cents / 100);
}

/** "12.50" or "$12.50" as cents, null when empty, or 'invalid'. */
export function parseCost(text: string): number | null | 'invalid' {
  const cleaned = text.replace(/[$,\s]/g, '');
  if (cleaned === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return 'invalid';
  return Math.round(Number(cleaned) * 100);
}

function SupplySheet({
  supply,
  project,
  onClose,
}: {
  supply: ProjectSupplyDto;
  project: ProjectDetailDto;
  onClose: () => void;
}) {
  const update = useUpdateSupply();
  const remove = useDeleteSupply();
  const [draft, setDraft] = useState({
    name: supply.name,
    quantity: supply.quantity ?? '',
    store: supply.store ?? '',
    cost: supply.costCents === null ? '' : (supply.costCents / 100).toFixed(2),
    stepId: supply.stepId ?? '',
    notes: supply.notes ?? '',
  });
  const cost = parseCost(draft.cost);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim() || cost === 'invalid') return;
    update.mutate(
      {
        id: supply.id,
        body: {
          name: draft.name.trim(),
          quantity: draft.quantity.trim() || null,
          store: draft.store.trim() || null,
          costCents: cost,
          stepId: draft.stepId || null,
          notes: draft.notes.trim() || null,
        },
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()} title="Supply">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextField
          label="What"
          maxLength={120}
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          error={!draft.name.trim() ? 'Enter what is needed' : undefined}
        />
        <div className="flex flex-wrap gap-3">
          <TextField
            label="How many"
            maxLength={40}
            inputClassName="max-w-28"
            value={draft.quantity}
            onChange={(event) => setDraft({ ...draft, quantity: event.target.value })}
          />
          <TextField
            label="Cost"
            inputMode="decimal"
            inputClassName="max-w-32"
            placeholder="0.00"
            value={draft.cost}
            onChange={(event) => setDraft({ ...draft, cost: event.target.value })}
            error={cost === 'invalid' ? 'Enter an amount such as 12.50' : undefined}
          />
        </div>
        <TextField
          label="Where"
          hint="A store, or a link to it. To buy can group by it."
          maxLength={500}
          placeholder="Home Depot"
          value={draft.store}
          onChange={(event) => setDraft({ ...draft, store: event.target.value })}
        />
        {project.steps.length > 0 ? (
          <SelectField
            label="For the step"
            value={draft.stepId}
            onChange={(event) => setDraft({ ...draft, stepId: event.target.value })}
          >
            <option value="">The whole project</option>
            {project.steps.map((step) => (
              <option key={step.id} value={step.id}>
                {step.name}
              </option>
            ))}
          </SelectField>
        ) : null}
        <TextArea
          label="Notes"
          hint="Which model, what to check, anything else."
          maxLength={2000}
          value={draft.notes}
          onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
        />
        {update.error || remove.error ? <ErrorNote error={update.error ?? remove.error} /> : null}
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            variant="danger"
            pending={remove.isPending}
            onClick={() => remove.mutate(supply.id, { onSuccess: onClose })}
          >
            Remove
          </Button>
          <div className="flex gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" pending={update.isPending}>
              Save
            </Button>
          </div>
        </div>
      </form>
    </Sheet>
  );
}

/** What a project needs, ticked off as it is got. */
export function SuppliesSection({ project: saved }: { project: ProjectDetailDto }) {
  const online = useOnline();
  const toast = useToast();
  const add = useAddSupply();
  const update = useUpdateSupply();
  const [draft, setDraft] = useState({ name: '', quantity: '' });
  const [open, setOpen] = useState<ProjectSupplyDto | null>(null);
  const fail = (error: unknown) => toast({ message: errorMessage(error), tone: 'error' });
  const { pressed, press } = usePressedTicks(fail);
  const project = pressed.reduce(
    (shown, { id, ticked }) => withSupplyHave(shown, { id, have: ticked }),
    saved,
  );
  const locked = !online || Boolean(project.archivedAt);
  const supplies = project.supplies;
  const stepName = (id: string | null) => project.steps.find((s) => s.id === id)?.name;
  const costed = supplies.filter((s) => s.costCents !== null);
  const total = costed.reduce((sum, s) => sum + (s.costCents ?? 0), 0);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim()) return;
    add.mutate(
      {
        projectId: project.id,
        body: { name: draft.name.trim(), quantity: draft.quantity.trim() || null },
      },
      { onSuccess: () => setDraft({ name: '', quantity: '' }), onError: fail },
    );
  };

  return (
    <Section
      title="Supplies"
      aside={
        supplies.length > 0 ? (
          <span className="tabular">
            {supplies.filter((s) => s.have).length} of {supplies.length} got
            {costed.length > 0 ? ` · ${formatCents(total)}` : ''}
          </span>
        ) : null
      }
    >
      {supplies.length === 0 ? (
        <p className="py-4 text-ink-soft">Nothing listed. Add parts, tools, and materials here.</p>
      ) : (
        <ul>
          {supplies.map((supply) => (
            <li
              key={supply.id}
              id={`supply-${supply.id}`}
              className="flex items-center gap-1 border-b border-line py-1"
            >
              <input
                type="checkbox"
                aria-label={`Got ${supply.name}`}
                className="size-5 shrink-0 accent-(--celadon)"
                checked={supply.have}
                disabled={locked}
                onChange={(event) => {
                  const have = event.target.checked;
                  press(supply.id, have, () =>
                    update.mutateAsync({ id: supply.id, body: { have } }),
                  );
                }}
              />
              <button
                type="button"
                className="flex min-h-11 min-w-0 flex-1 flex-col items-start rounded-md px-2 py-2 text-left hover:bg-sunken"
                onClick={() => setOpen(supply)}
              >
                <span
                  className={cn(
                    'font-medium',
                    supply.have && 'text-ink-faint line-through decoration-line-strong',
                  )}
                >
                  {supply.name}
                  {supply.quantity ? (
                    <span className="font-normal text-ink-soft"> · {supply.quantity}</span>
                  ) : null}
                </span>
                {stepName(supply.stepId) || supply.store || supply.notes ? (
                  <span className="line-clamp-1 text-sm text-ink-soft">
                    {[
                      supply.store ? `At: ${storeLabel(supply.store)}` : null,
                      stepName(supply.stepId) ? `For: ${stepName(supply.stepId)}` : null,
                      supply.notes,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                ) : null}
              </button>
              {supply.costCents !== null ? (
                <span className="tabular shrink-0 pr-1 text-sm text-ink-faint">
                  {formatCents(supply.costCents)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {locked ? null : (
        <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-2">
          <TextField
            label="Quantity"
            hideLabel
            placeholder="How many"
            maxLength={40}
            inputClassName="w-28"
            value={draft.quantity}
            onChange={(event) => setDraft({ ...draft, quantity: event.target.value })}
          />
          <TextField
            label="New supply"
            hideLabel
            placeholder="Add a supply"
            maxLength={120}
            className="max-w-md min-w-40 flex-1"
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
          <Button
            type="submit"
            icon={<Plus aria-hidden size={16} />}
            pending={add.isPending}
            disabled={!draft.name.trim()}
          >
            Add
          </Button>
        </form>
      )}
      {open ? <SupplySheet supply={open} project={project} onClose={() => setOpen(null)} /> : null}
    </Section>
  );
}
