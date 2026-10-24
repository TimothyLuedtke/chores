import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFieldArray, useForm, type FieldPath } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  INTERVAL_UNITS,
  REPEAT_KINDS,
  defaultOnCalendar,
  type AssignmentKind,
  type ISODate,
  type RepeatKind,
  type TagDto,
} from '@chores/shared';
import { ApiError, api } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useHouseholdLists, usePresets } from '@/lib/data';
import { MONTH_SHORT, WEEKDAY_NAMES, WEEKDAY_SHORT } from '@/lib/dates';
import { describeSchedule, formatMinutes } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { Avatar } from '@/components/Avatar';
import { Button, ButtonLink, IconButton } from '@/components/Button';
import { Chip, Segmented, Toggle } from '@/components/Choice';
import { FieldGroup, SelectField, TextArea, TextField } from '@/components/Field';
import { ErrorNote } from '@/components/Page';
import {
  choreFormSchema,
  scheduleOf,
  subtaskMinutes,
  type ChoreFormValues,
} from './choreFormValues';
import { REPEAT_HINTS, REPEAT_LABELS, RULE_LABELS, UNIT_LABELS } from './labels';

const ASSIGNMENT_OPTIONS: { value: AssignmentKind; label: string }[] = [
  { value: 'ANYONE', label: 'Anyone' },
  { value: 'FIXED', label: 'One person' },
  { value: 'ROTATING', label: 'Take turns' },
];

const ASSIGNMENT_HINTS: Record<AssignmentKind, string> = {
  ANYONE: 'Whoever gets to it first. It shows on everyone’s Today list.',
  FIXED: 'Always the same person.',
  ROTATING: 'It passes to the next person each time it is done.',
};

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-9 first:mt-0">
      <h2 className="border-b-2 border-ink pb-1.5 text-lg">{title}</h2>
      <div className="mt-4 flex flex-col gap-5">{children}</div>
    </section>
  );
}

export interface ChoreFormProps {
  initial: ChoreFormValues;
  mode: 'create' | 'edit';
  today: ISODate;
  onSubmit: (values: ChoreFormValues) => void;
  pending: boolean;
  /** The error from the last save, if it failed. */
  error: unknown;
  /** Where Cancel goes on a page. */
  cancelTo?: string;
  /**
   * Set when the form sits inside a sheet: Cancel calls this, and the buttons
   * sit under the form instead of along the bottom of the screen.
   */
  onCancel?: () => void;
  /** The submit button's words, when they differ from adding or saving a chore. */
  submitLabel?: string;
}

export function ChoreForm({
  initial,
  mode,
  today,
  onSubmit,
  pending,
  error,
  cancelTo = '/chores',
  onCancel,
  submitLabel,
}: ChoreFormProps) {
  const lists = useHouseholdLists();
  const presets = usePresets().data ?? [];
  const queryClient = useQueryClient();

  const form = useForm<ChoreFormValues>({
    resolver: zodResolver(choreFormSchema),
    defaultValues: initial,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const { register, handleSubmit, watch, setValue, setError, formState, control } = form;
  const errors = formState.errors;
  const values = watch();
  const subtasks = useFieldArray({ control, name: 'subtasks' });

  const set = <K extends FieldPath<ChoreFormValues>>(
    name: K,
    value: Parameters<typeof setValue<K>>[1],
  ) => setValue(name, value, { shouldDirty: true, shouldValidate: formState.isSubmitted });

  // The server's field messages go beside the fields they are about.
  useEffect(() => {
    if (!(error instanceof ApiError)) return;
    for (const detail of error.details) {
      if (detail.field in initial) {
        setError(detail.field as FieldPath<ChoreFormValues>, { message: detail.message });
      }
    }
  }, [error, initial, setError]);

  // A new chore gets its own Google Calendar event when it is monthly or
  // rarer, until the person decides for themselves.
  const calendarTouched = useRef(mode === 'edit');
  const schedule = scheduleOf(values, today);
  const calendarDefault = defaultOnCalendar(schedule);
  useEffect(() => {
    if (!calendarTouched.current) setValue('onCalendar', calendarDefault);
  }, [calendarDefault, setValue]);

  const repeats = values.repeatKind !== 'AS_NEEDED' && values.repeatKind !== 'ONE_TIME';
  const canRotate = lists.activeMembers.length >= 2;

  // --- Tags: pick from the list, or add one on the spot. ---
  const [newTag, setNewTag] = useState('');
  const addTag = useMutation({
    mutationFn: (name: string) => api.post<TagDto>('/tags', { name }),
    onSuccess: (tag) => {
      queryClient.setQueryData<TagDto[]>(qk.tags, (current) =>
        current && !current.some((t) => t.id === tag.id) ? [...current, tag] : current,
      );
      void queryClient.invalidateQueries({ queryKey: qk.tags });
      set('tagIds', [...new Set([...values.tagIds, tag.id])]);
      setNewTag('');
    },
  });
  const submitNewTag = () => {
    const name = newTag.trim();
    if (!name) return;
    const existing = lists.tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      set('tagIds', [...new Set([...values.tagIds, existing.id])]);
      setNewTag('');
    } else {
      addTag.mutate(name);
    }
  };

  // A tag typed but never added is still meant: it is added on saving, not dropped.
  const submit = async (submitted: ChoreFormValues) => {
    const name = newTag.trim();
    if (!name) {
      onSubmit(submitted);
      return;
    }
    let tag = lists.tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (!tag) {
      try {
        tag = await addTag.mutateAsync(name);
      } catch {
        // The tag box shows why; the chore waits until it is fixed or cleared.
        return;
      }
    }
    setNewTag('');
    onSubmit({ ...submitted, tagIds: [...new Set([...submitted.tagIds, tag.id])] });
  };

  // --- Rotation: the chosen people in turn order, then everyone else. ---
  const rotation = values.rotationMemberIds;
  const rotationRows = [
    ...rotation.map((id) => lists.members.find((m) => m.id === id)).filter((m) => m !== undefined),
    ...lists.activeMembers.filter((m) => !rotation.includes(m.id)),
  ];
  const moveRotation = (index: number, by: number) => {
    const next = [...rotation];
    const [moved] = next.splice(index, 1);
    if (moved === undefined) return;
    next.splice(index + by, 0, moved);
    set('rotationMemberIds', next);
  };

  const partsTotal = subtaskMinutes(values.subtasks);
  const errorCount = Object.keys(errors).length;
  const unplaced =
    error instanceof ApiError
      ? error.details.filter((d) => !(d.field in initial)).length > 0 || error.details.length === 0
      : Boolean(error);

  return (
    <form onSubmit={handleSubmit(submit)} noValidate className={onCancel ? undefined : 'pb-24'}>
      <FormSection title="What">
        <TextField
          label="Name"
          hint="A chore, or a task: anything that needs doing."
          autoFocus={mode === 'create'}
          maxLength={120}
          error={errors.name?.message}
          {...register('name')}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField
            label="Area"
            // Controlled, so the right option shows even if the list of areas arrives after the chore.
            value={values.areaId}
            onChange={(event) => set('areaId', event.target.value)}
            error={errors.areaId?.message}
          >
            <option value="">No area</option>
            {lists.areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Estimated minutes"
            hint={
              partsTotal !== null
                ? `The parts below add up to ${formatMinutes(partsTotal)}, which is used instead.`
                : undefined
            }
            type="number"
            inputMode="numeric"
            min={0}
            max={1440}
            error={errors.estimatedMinutes?.message}
            {...register('estimatedMinutes')}
          />
        </div>
        <FieldGroup
          legend="Tags"
          hint="Group chores that go well together, such as everything that needs the vacuum."
        >
          <div className="flex flex-wrap gap-2">
            {lists.tags.map((tag) => (
              <Chip
                key={tag.id}
                selected={values.tagIds.includes(tag.id)}
                onToggle={() =>
                  set(
                    'tagIds',
                    values.tagIds.includes(tag.id)
                      ? values.tagIds.filter((id) => id !== tag.id)
                      : [...values.tagIds, tag.id],
                  )
                }
              >
                {tag.name}
              </Chip>
            ))}
          </div>
          <div className="flex max-w-xs items-end gap-2">
            <TextField
              label="New tag"
              hideLabel
              placeholder="New tag"
              className="flex-1"
              maxLength={40}
              // Phone keyboards otherwise offer "Next", which moves on without adding it.
              enterKeyHint="done"
              value={newTag}
              onChange={(event) => setNewTag(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submitNewTag();
                }
              }}
              error={addTag.error ? (addTag.error as Error).message : undefined}
            />
            <Button onClick={submitNewTag} pending={addTag.isPending} disabled={!newTag.trim()}>
              Add tag
            </Button>
          </div>
        </FieldGroup>
        {lists.activeProjects.length > 0 || values.projectId ? (
          <SelectField
            label="Project"
            hint="A label for chores that belong to one bigger job."
            error={errors.projectId?.message}
            value={values.projectId}
            onChange={(event) => set('projectId', event.target.value)}
          >
            <option value="">No project</option>
            {lists.workProjects
              .filter((p) => !p.archivedAt || p.id === values.projectId)
              .map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
          </SelectField>
        ) : null}
        <TextArea
          label="Notes"
          hint="Anything worth remembering: where the supplies are, how to do it."
          error={errors.notes?.message}
          {...register('notes')}
        />
      </FormSection>

      <FormSection title="When">
        <SelectField
          label="Repeats"
          hint={REPEAT_HINTS[values.repeatKind]}
          value={values.repeatKind}
          onChange={(event) => set('repeatKind', event.target.value as RepeatKind)}
        >
          {REPEAT_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {REPEAT_LABELS[kind]}
            </option>
          ))}
        </SelectField>

        {values.repeatKind === 'INTERVAL' ? (
          <>
            <FieldGroup legend="How often" error={errors.intervalCount?.message}>
              {presets.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {presets.map((preset) => (
                    <Chip
                      key={preset.id}
                      selected={
                        values.intervalCount.trim() === String(preset.intervalCount) &&
                        values.intervalUnit === preset.intervalUnit
                      }
                      onToggle={() => {
                        set('intervalCount', String(preset.intervalCount));
                        set('intervalUnit', preset.intervalUnit);
                      }}
                    >
                      {preset.name}
                    </Chip>
                  ))}
                </div>
              ) : null}
              <div className="flex items-center gap-2">
                <span className="text-ink-soft">Every</span>
                <input
                  aria-label="Number of days, weeks, months, or years"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={999}
                  aria-invalid={errors.intervalCount ? true : undefined}
                  className="tabular h-11 w-20 rounded-md border border-line-strong bg-surface px-3 aria-invalid:border-iron"
                  {...register('intervalCount')}
                />
                <select
                  aria-label="Unit"
                  className="h-11 rounded-md border border-line-strong bg-surface px-3"
                  {...register('intervalUnit')}
                >
                  {INTERVAL_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {UNIT_LABELS[unit]}
                    </option>
                  ))}
                </select>
              </div>
            </FieldGroup>
            <FieldGroup
              legend="Count the next one from"
              hint={
                values.recurrenceBasis === 'COMPLETION_DATE'
                  ? 'Doing it late pushes the next one back. Good for cleaning.'
                  : 'The next one stays on schedule whenever this one gets done. Good for bills and bin day.'
              }
            >
              <Segmented
                label="Count the next one from"
                value={values.recurrenceBasis}
                onChange={(value) => set('recurrenceBasis', value)}
                options={[
                  { value: 'COMPLETION_DATE', label: 'The day it was done' },
                  { value: 'DUE_DATE', label: 'The day it was due' },
                ]}
              />
            </FieldGroup>
          </>
        ) : null}

        {values.repeatKind === 'WEEKDAYS' ? (
          <FieldGroup legend="Days of the week" error={errors.weekdays?.message}>
            <div className="flex flex-wrap gap-2">
              {WEEKDAY_SHORT.map((name, index) => {
                const day = index + 1;
                const selected = values.weekdays.includes(day);
                return (
                  <Chip
                    key={day}
                    selected={selected}
                    className="min-w-13 justify-center"
                    onToggle={() =>
                      set(
                        'weekdays',
                        selected
                          ? values.weekdays.filter((d) => d !== day)
                          : [...values.weekdays, day],
                      )
                    }
                  >
                    <span aria-hidden>{name}</span>
                    <span className="sr-only">{WEEKDAY_NAMES[index]}</span>
                  </Chip>
                );
              })}
            </div>
          </FieldGroup>
        ) : null}

        {values.repeatKind === 'DAY_OF_MONTH' ? (
          <TextField
            label="Day of the month"
            hint="In a shorter month, the last day is used: 31 means the last day of every month."
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            inputClassName="max-w-24"
            error={errors.dayOfMonth?.message}
            {...register('dayOfMonth')}
          />
        ) : null}

        {values.repeatKind === 'NTH_WEEKDAY' ? (
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Which one" error={errors.nthWeek?.message} {...register('nthWeek')}>
              <option value="1">First</option>
              <option value="2">Second</option>
              <option value="3">Third</option>
              <option value="4">Fourth</option>
              <option value="-1">Last</option>
            </SelectField>
            <SelectField label="Day" error={errors.nthWeekday?.message} {...register('nthWeekday')}>
              {WEEKDAY_NAMES.map((name, index) => (
                <option key={name} value={index + 1}>
                  {name}
                </option>
              ))}
            </SelectField>
          </div>
        ) : null}

        {repeats ? (
          <div className="flex flex-col gap-3">
            <Toggle
              label="Only in certain months"
              hint="For seasonal chores, such as mowing or clearing gutters."
              checked={values.limitMonths}
              onChange={(checked) => set('limitMonths', checked)}
            />
            {values.limitMonths ? (
              <FieldGroup legend="Months" error={errors.months?.message}>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {MONTH_SHORT.map((name, index) => {
                    const month = index + 1;
                    const selected = values.months.includes(month);
                    return (
                      <Chip
                        key={month}
                        selected={selected}
                        className="justify-center"
                        onToggle={() =>
                          set(
                            'months',
                            selected
                              ? values.months.filter((m) => m !== month)
                              : [...values.months, month],
                          )
                        }
                      >
                        {name}
                      </Chip>
                    );
                  })}
                </div>
              </FieldGroup>
            ) : null}
          </div>
        ) : null}

        {values.repeatKind !== 'AS_NEEDED' ? (
          <TextField
            label={values.repeatKind === 'ONE_TIME' ? 'Due on' : 'First due'}
            hint={
              values.repeatKind === 'ONE_TIME'
                ? undefined
                : mode === 'edit'
                  ? 'Set a later day to restart the schedule from there.'
                  : values.repeatKind === 'INTERVAL'
                    ? undefined
                    : 'The first matching day on or after this date.'
            }
            type="date"
            inputClassName="max-w-52"
            error={errors.startDate?.message}
            {...register('startDate')}
          />
        ) : null}

        {errorCount === 0 || !formState.isSubmitted ? (
          <p className="rounded-md bg-sunken px-3 py-2.5 text-sm text-ink-soft">
            <span className="font-semibold text-ink">{describeSchedule(schedule)}.</span>{' '}
            {values.repeatKind === 'AS_NEEDED' ? 'It has no due date.' : null}
          </p>
        ) : null}
      </FormSection>

      <FormSection title="Who">
        <FieldGroup legend="Who does it" hint={ASSIGNMENT_HINTS[values.assignmentKind]}>
          <Segmented
            label="Who does it"
            value={values.assignmentKind}
            onChange={(value) => {
              set('assignmentKind', value);
              if (value === 'ROTATING' && values.rotationMemberIds.length === 0) {
                set(
                  'rotationMemberIds',
                  lists.activeMembers.map((m) => m.id),
                );
              }
            }}
            options={
              canRotate
                ? ASSIGNMENT_OPTIONS
                : ASSIGNMENT_OPTIONS.filter((o) => o.value !== 'ROTATING')
            }
          />
        </FieldGroup>

        {values.assignmentKind === 'FIXED' ? (
          <SelectField
            label="Person"
            error={errors.ownerMemberId?.message}
            value={values.ownerMemberId}
            onChange={(event) => set('ownerMemberId', event.target.value)}
          >
            <option value="">Choose a person</option>
            {lists.members
              .filter((m) => m.isActive || m.id === values.ownerMemberId)
              .map((member) => (
                <option key={member.id} value={member.id}>
                  {member.displayName}
                </option>
              ))}
          </SelectField>
        ) : null}

        {values.assignmentKind === 'ROTATING' ? (
          <>
            <FieldGroup
              legend="People, in turn order"
              hint="The first person goes first."
              error={errors.rotationMemberIds?.message}
            >
              <ul className="border-t border-line">
                {rotationRows.map((member) => {
                  const index = rotation.indexOf(member.id);
                  const chosen = index !== -1;
                  return (
                    <li
                      key={member.id}
                      className="flex min-h-12 items-center gap-2 border-b border-line"
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cobalt">
                        <input
                          type="checkbox"
                          className="size-5 shrink-0 accent-(--cobalt)"
                          checked={chosen}
                          onChange={() =>
                            set(
                              'rotationMemberIds',
                              chosen
                                ? rotation.filter((id) => id !== member.id)
                                : [...rotation, member.id],
                            )
                          }
                        />
                        <span
                          className={cn(
                            'tabular w-5 text-sm text-ink-faint',
                            !chosen && 'invisible',
                          )}
                        >
                          {index + 1}
                        </span>
                        <Avatar member={member} members={lists.members} />
                        <span className={cn('truncate font-medium', !chosen && 'text-ink-soft')}>
                          {member.displayName}
                        </span>
                      </label>
                      {chosen ? (
                        <>
                          <IconButton
                            label={`Move ${member.displayName} earlier`}
                            disabled={index === 0}
                            onClick={() => moveRotation(index, -1)}
                          >
                            <ArrowUp aria-hidden size={18} />
                          </IconButton>
                          <IconButton
                            label={`Move ${member.displayName} later`}
                            disabled={index === rotation.length - 1}
                            onClick={() => moveRotation(index, 1)}
                          >
                            <ArrowDown aria-hidden size={18} />
                          </IconButton>
                        </>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </FieldGroup>
            <FieldGroup legend="Whose turn is next" hint={RULE_LABELS[values.rotationRule].hint}>
              <Segmented
                label="Whose turn is next"
                value={values.rotationRule}
                onChange={(value) => set('rotationRule', value)}
                options={[
                  { value: 'IN_TURN', label: RULE_LABELS.IN_TURN.label },
                  { value: 'FEWEST_DONE', label: RULE_LABELS.FEWEST_DONE.label },
                ]}
              />
            </FieldGroup>
          </>
        ) : null}
      </FormSection>

      {mode === 'create' ? (
        <FormSection title="Parts">
          <p className="-mt-1 text-ink-soft">
            Break a big chore into steps to tick off as you go, such as “toilet”, “sink”, and
            “floor” for the bathroom. The ticks clear each time the chore is done.
          </p>
          {subtasks.fields.length > 0 ? (
            <ul className="flex flex-col gap-4">
              {subtasks.fields.map((field, index) => (
                <li key={field.id} className="rounded-lg border border-line bg-surface p-3">
                  <div className="flex items-start gap-2">
                    <TextField
                      label={`Part ${index + 1}`}
                      hideLabel
                      placeholder={`Part ${index + 1}`}
                      className="min-w-0 flex-1"
                      maxLength={120}
                      error={errors.subtasks?.[index]?.name?.message}
                      {...register(`subtasks.${index}.name`)}
                    />
                    <TextField
                      label={`Minutes for part ${index + 1}`}
                      hideLabel
                      placeholder="Min"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      className="w-20"
                      error={errors.subtasks?.[index]?.estimatedMinutes?.message}
                      {...register(`subtasks.${index}.estimatedMinutes`)}
                    />
                    <IconButton
                      label={`Remove part ${index + 1}`}
                      onClick={() => subtasks.remove(index)}
                    >
                      <Trash2 aria-hidden size={18} />
                    </IconButton>
                  </div>
                  <TextArea
                    label={`Notes for part ${index + 1}`}
                    hideLabel
                    placeholder="Notes (optional)"
                    rows={1}
                    className="mt-2"
                    {...register(`subtasks.${index}.notes`)}
                  />
                </li>
              ))}
            </ul>
          ) : null}
          <div>
            <Button
              icon={<Plus aria-hidden size={18} />}
              onClick={() => subtasks.append({ name: '', notes: '', estimatedMinutes: '' })}
            >
              Add a part
            </Button>
          </div>
        </FormSection>
      ) : null}

      <FormSection title="Google Calendar">
        <Toggle
          label="Give it its own calendar event"
          hint="For anyone who has connected Google Calendar. Chores without their own event still appear in the daily summary."
          checked={values.onCalendar}
          onChange={(checked) => {
            calendarTouched.current = true;
            set('onCalendar', checked);
          }}
        />
      </FormSection>

      {unplaced ? <ErrorNote error={error} /> : null}

      <div
        className={
          onCancel
            ? 'sticky -bottom-5 z-10 -mx-5 mt-6 border-t border-line bg-surface'
            : 'fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] z-20 border-t border-line bg-surface/95 backdrop-blur lg:bottom-0 lg:left-60'
        }
      >
        <div
          className={
            onCancel
              ? 'flex items-center justify-end gap-2 px-5 py-3'
              : 'mx-auto flex max-w-3xl items-center justify-end gap-2 px-4 py-2.5 sm:px-6 lg:px-10'
          }
        >
          {formState.isSubmitted && errorCount > 0 ? (
            <p role="alert" className="mr-auto text-sm font-medium text-iron">
              {errorCount === 1
                ? 'One thing needs fixing above.'
                : `${errorCount} things need fixing above.`}
            </p>
          ) : null}
          {onCancel ? (
            <Button onClick={onCancel}>Cancel</Button>
          ) : (
            <ButtonLink to={cancelTo}>Cancel</ButtonLink>
          )}
          <Button type="submit" variant="primary" pending={pending}>
            {submitLabel ?? (mode === 'create' ? 'Add chore' : 'Save changes')}
          </Button>
        </div>
      </div>
    </form>
  );
}
