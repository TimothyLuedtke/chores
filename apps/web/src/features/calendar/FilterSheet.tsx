import {
  CALENDAR_TIMEFRAMES,
  DEFAULT_CALENDAR_FILTERS,
  FREQUENCY_CLASSES,
  type CalendarFilters,
  type CalendarTimeframe,
  type FrequencyClass,
} from '@chores/shared';
import type { HouseholdLists } from '@/lib/data';
import { Button } from '@/components/Button';
import { Chip, Toggle } from '@/components/Choice';
import { FieldGroup, SelectField } from '@/components/Field';
import { Sheet } from '@/components/Sheet';

const TIMEFRAME_LABELS: Record<CalendarTimeframe, string> = {
  ALL: 'Any time',
  NEXT_7: 'Due in the next 7 days',
  NEXT_30: 'Due in the next 30 days',
  OVERDUE: 'Late only',
};

const FREQUENCY_LABELS: Record<FrequencyClass, string> = {
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
  RARELY: 'Less often',
  ONE_TIME: 'One time',
};

const MINUTE_OPTIONS = [15, 30, 60, 120];

function toggleIn<T>(items: T[], item: T): T[] {
  return items.includes(item) ? items.filter((i) => i !== item) : [...items, item];
}

/** Everything that decides which chores the calendar shows. Each change applies at once. */
export function FilterSheet({
  open,
  onOpenChange,
  filters,
  onChange,
  lists,
  meId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: CalendarFilters;
  onChange: (filters: CalendarFilters) => void;
  lists: HouseholdLists;
  meId: string;
}) {
  const patch = (changes: Partial<CalendarFilters>) => onChange({ ...filters, ...changes });
  const minuteOptions = [
    ...new Set([...MINUTE_OPTIONS, ...(filters.minMinutes ? [filters.minMinutes] : [])]),
  ].sort((a, b) => a - b);

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Calendar filters"
      description="Saved for you, so the calendar opens this way next time."
      footer={
        <>
          <Button onClick={() => onChange(DEFAULT_CALENDAR_FILTERS)}>Reset</Button>
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <SelectField
          label="Whose chores"
          value={filters.whose}
          onChange={(event) => patch({ whose: event.target.value })}
        >
          <option value="everyone">Everyone’s</option>
          <option value="me">Mine</option>
          {lists.activeMembers
            .filter((m) => m.id !== meId)
            .map((member) => (
              <option key={member.id} value={member.id}>
                {member.displayName}’s
              </option>
            ))}
        </SelectField>

        <div className="flex flex-col gap-3">
          <Toggle
            label="Show chores already done"
            checked={filters.showCompleted}
            onChange={(checked) => patch({ showCompleted: checked })}
          />
          <Toggle
            label="Show expected repeats"
            hint="Later dates worked out from each schedule. They move when a chore is done early or late."
            checked={filters.showProjected}
            onChange={(checked) => patch({ showProjected: checked })}
          />
        </div>

        <SelectField
          label="Time frame"
          value={filters.timeframe}
          onChange={(event) => patch({ timeframe: event.target.value as CalendarTimeframe })}
        >
          {CALENDAR_TIMEFRAMES.map((timeframe) => (
            <option key={timeframe} value={timeframe}>
              {TIMEFRAME_LABELS[timeframe]}
            </option>
          ))}
        </SelectField>

        <FieldGroup
          legend="How often they repeat"
          hint="Turn one off to hide those chores. Hiding daily chores clears the most clutter."
        >
          <div className="flex flex-wrap gap-2">
            {FREQUENCY_CLASSES.map((frequency) => (
              <Chip
                key={frequency}
                selected={!filters.hideFrequencies.includes(frequency)}
                onToggle={() =>
                  patch({ hideFrequencies: toggleIn(filters.hideFrequencies, frequency) })
                }
              >
                {FREQUENCY_LABELS[frequency]}
              </Chip>
            ))}
          </div>
        </FieldGroup>

        <SelectField
          label="Shortest chore to show"
          value={filters.minMinutes ?? ''}
          onChange={(event) =>
            patch({ minMinutes: event.target.value === '' ? null : Number(event.target.value) })
          }
        >
          <option value="">Any length</option>
          {minuteOptions.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes} minutes or more
            </option>
          ))}
        </SelectField>

        {lists.areas.length > 0 ? (
          <FieldGroup
            legend="Areas"
            hint="Pick some to show only those. With none picked, every area shows."
          >
            <div className="flex flex-wrap gap-2">
              {lists.areas.map((area) => (
                <Chip
                  key={area.id}
                  selected={filters.areaIds.includes(area.id)}
                  onToggle={() => patch({ areaIds: toggleIn(filters.areaIds, area.id) })}
                >
                  {area.name}
                </Chip>
              ))}
            </div>
          </FieldGroup>
        ) : null}

        {lists.tags.length > 0 ? (
          <FieldGroup legend="Tags">
            <div className="flex flex-wrap gap-2">
              {lists.tags.map((tag) => (
                <Chip
                  key={tag.id}
                  selected={filters.tagIds.includes(tag.id)}
                  onToggle={() => patch({ tagIds: toggleIn(filters.tagIds, tag.id) })}
                >
                  {tag.name}
                </Chip>
              ))}
            </div>
          </FieldGroup>
        ) : null}

        {lists.activeProjects.length > 0 ? (
          <FieldGroup legend="Projects">
            <div className="flex flex-wrap gap-2">
              {lists.activeProjects.map((project) => (
                <Chip
                  key={project.id}
                  selected={filters.projectIds.includes(project.id)}
                  onToggle={() => patch({ projectIds: toggleIn(filters.projectIds, project.id) })}
                >
                  {project.name}
                </Chip>
              ))}
            </div>
          </FieldGroup>
        ) : null}
      </div>
    </Sheet>
  );
}
