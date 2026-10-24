import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react';
import {
  DEFAULT_CALENDAR_FILTERS,
  type CalendarFeedDto,
  type CalendarFilters,
  type ISODate,
} from '@chores/shared';
import { api } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useHouseholdLists, useSession } from '@/lib/data';
import { addDays, formatDate, localeWeekStart } from '@/lib/dates';
import { qk } from '@/lib/queryKeys';
import { Button, IconButton } from '@/components/Button';
import { Chip, Segmented } from '@/components/Choice';
import { ErrorNote, LoadingRows, Page, PageHeader } from '@/components/Page';
import { Legend, stepItem, type CalendarItem } from './CalendarEntry';
import { AgendaView, DayList, LateList, MonthGrid, WeekView, groupByDate } from './CalendarViews';
import { FilterSheet } from './FilterSheet';
import {
  AGENDA_DAYS,
  CALENDAR_PRESETS,
  activeFilterCount,
  hasFilterParams,
  parseAnchor,
  parseFilters,
  parseView,
  rangeFor,
  sameFilters,
  stepAnchor,
  writeFilters,
  type CalendarView,
} from './calendarFilters';

/** How far back to look for chores that are late. The API allows 400 days in one request. */
const LATE_LOOK_BACK_DAYS = 365;

const SOURCE_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'chores', label: 'Chores' },
  { value: 'projects', label: 'Projects' },
] as const;

const VIEW_OPTIONS = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'agenda', label: 'List' },
] as const;

function rangeTitle(view: CalendarView, anchor: ISODate, from: ISODate, to: ISODate): string {
  if (view === 'month') return formatDate(anchor, 'monthYear');
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${formatDate(from, 'short', !sameYear)} to ${formatDate(to, 'short', true)}`;
}

/**
 * The calendar, in Chores and Projects alike: chores and project steps
 * planned for a day, or either alone. Without Projects there are only chores,
 * and no switch.
 */
export function CalendarPage() {
  const { today, member, apps } = useSession();
  const lists = useHouseholdLists();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const weekStartsOn = useMemo(() => localeWeekStart(), []);

  // A phone opens on the list of days, which reads better than a tiny grid.
  const defaultView: CalendarView =
    typeof window !== 'undefined' && window.matchMedia?.('(max-width: 639px)').matches
      ? 'agenda'
      : 'month';
  const view = parseView(searchParams, defaultView);
  const anchor = parseAnchor(searchParams, today);
  const { from, to } = rangeFor(view, anchor, weekStartsOn);

  // The filters in the address bar win. Without any, the ones saved for this person are used.
  const saved = useQuery({
    queryKey: qk.calendar.filter,
    queryFn: () => api.get<CalendarFilters>('/me/calendar-filter'),
    staleTime: Infinity,
  });
  const inUrl = hasFilterParams(searchParams);
  const chosen = inUrl ? parseFilters(searchParams) : (saved.data ?? DEFAULT_CALENDAR_FILTERS);
  const hasProjects = apps.projects !== null;
  const filters: CalendarFilters = hasProjects ? chosen : { ...chosen, source: 'chores' };
  const ready = inUrl || saved.isFetched;

  const save = useMutation({
    mutationFn: (next: CalendarFilters) => api.put<CalendarFilters>('/me/calendar-filter', next),
  });
  // Saving waits for a pause, because a person often flips several filters in
  // a row. Leaving the page before the pause ends saves at once instead.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unsaved = useRef<CalendarFilters | null>(null);
  const saveFilters = save.mutate;
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (unsaved.current) saveFilters(unsaved.current);
    },
    [saveFilters],
  );

  const navigate = (changes: {
    view?: CalendarView;
    date?: ISODate | null;
    filters?: CalendarFilters;
  }) => {
    let next = new URLSearchParams(searchParams);
    if (changes.view) next.set('view', changes.view);
    if (changes.date === null) next.delete('date');
    else if (changes.date) next.set('date', changes.date);
    if (changes.filters) {
      next = writeFilters(next, changes.filters);
      queryClient.setQueryData(qk.calendar.filter, changes.filters);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      unsaved.current = changes.filters;
      saveTimer.current = setTimeout(() => {
        if (unsaved.current) saveFilters(unsaved.current);
        unsaved.current = null;
      }, 800);
    }
    // Changing the view keeps the page where it is, not back at the top.
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  const params = { from, to, ...filters };
  const feed = useQuery({
    queryKey: qk.calendar.feed(params),
    queryFn: () => api.get<CalendarFeedDto>('/calendar', params),
    enabled: ready,
    placeholderData: (previous) => previous,
  });

  // A late chore sits on the day it was due, which may be before the days in
  // view. When today is in view, those are fetched too and listed first, so
  // nothing late is out of sight.
  const lookBack = addDays(today, -LATE_LOOK_BACK_DAYS);
  const showsToday = from <= today && today <= to;
  const lateParams = {
    ...filters,
    from: lookBack,
    to: addDays(from, -1),
    showCompleted: false,
    showProjected: false,
  };
  const lateFeed = useQuery({
    queryKey: qk.calendar.feed(lateParams),
    queryFn: () => api.get<CalendarFeedDto>('/calendar', lateParams),
    enabled: ready && showsToday && lookBack < from,
    placeholderData: (previous) => previous,
  });
  const late: CalendarItem[] = showsToday
    ? [
        ...(lateFeed.data?.entries ?? []).filter(
          (entry) => entry.kind === 'DUE' && entry.status === 'OVERDUE',
        ),
        ...(lateFeed.data?.steps ?? [])
          .filter((step) => !step.done && step.date < today)
          .map((step) => stepItem(step, today)),
      ]
    : [];

  const byDate = useMemo(
    () =>
      groupByDate([
        ...(feed.data?.entries ?? []),
        ...(feed.data?.steps ?? []).map((step) => stepItem(step, feed.data?.today ?? today)),
      ]),
    [feed.data, today],
  );
  const showSteps = hasProjects && filters.source !== 'chores';
  const [selected, setSelected] = useState<ISODate | null>(null);
  const month = anchor.slice(0, 7);
  const selectedDay =
    selected && selected >= from && selected <= to
      ? selected
      : today >= from && today <= to
        ? today
        : null;

  const narrowing = activeFilterCount(filters);
  const feedToday = feed.data?.today ?? today;

  return (
    <Page wide>
      <PageHeader title="Calendar" />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <div className="flex items-center">
          <IconButton
            label={
              view === 'month' ? 'Earlier month' : view === 'week' ? 'Earlier week' : 'Earlier'
            }
            onClick={() => navigate({ date: stepAnchor(view, anchor, -1) })}
          >
            <ChevronLeft aria-hidden size={20} />
          </IconButton>
          <IconButton
            label={view === 'month' ? 'Later month' : view === 'week' ? 'Later week' : 'Later'}
            onClick={() => navigate({ date: stepAnchor(view, anchor, 1) })}
          >
            <ChevronRight aria-hidden size={20} />
          </IconButton>
          <p aria-live="polite" className="tabular ml-1.5 text-lg [font-stretch:88%] font-[650]">
            {rangeTitle(
              view,
              anchor,
              view === 'agenda' ? anchor : from,
              view === 'agenda' ? addDays(anchor, AGENDA_DAYS - 1) : to,
            )}
          </p>
        </div>
        <Button size="sm" disabled={anchor === today} onClick={() => navigate({ date: null })}>
          Today
        </Button>
        <div className="ml-auto flex items-center gap-2">
          <Segmented
            label="Calendar layout"
            size="sm"
            options={VIEW_OPTIONS}
            value={view}
            onChange={(value) => navigate({ view: value })}
          />
          <Button
            size="sm"
            icon={<SlidersHorizontal aria-hidden size={16} />}
            className={cn(narrowing > 0 && 'border-cobalt bg-cobalt-wash text-cobalt')}
            onClick={() => setFiltersOpen(true)}
          >
            Filters
            {narrowing > 0 ? <span className="tabular">{narrowing}</span> : null}
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {hasProjects ? (
          <Segmented
            label="Show"
            size="sm"
            options={SOURCE_OPTIONS}
            value={filters.source}
            onChange={(source) => navigate({ filters: { ...filters, source } })}
          />
        ) : null}
        {CALENDAR_PRESETS.map((preset) => {
          // A preset keeps whether chores, projects, or both are showing.
          const presetFilters = { ...preset.filters, source: filters.source };
          const selected = sameFilters(filters, presetFilters);
          return (
            <Chip
              key={preset.key}
              selected={selected}
              onToggle={() =>
                selected
                  ? navigate({ filters: { ...DEFAULT_CALENDAR_FILTERS, source: filters.source } })
                  : navigate({
                      filters: presetFilters,
                      view: preset.view,
                      date: preset.key === 'my-week' ? null : undefined,
                    })
              }
            >
              {preset.label}
            </Chip>
          );
        })}
        {save.isError ? (
          <span className="text-sm text-iron">These filters could not be saved for next time.</span>
        ) : null}
      </div>

      {late.length > 0 ? (
        <LateList entries={late} today={feedToday} members={lists.members} />
      ) : null}

      <div className={cn('mt-5 transition-opacity', feed.isPlaceholderData && 'opacity-60')}>
        {feed.data?.truncated ? (
          <p role="status" className="mb-3 rounded-md bg-ochre-wash px-3 py-2 text-sm text-ochre">
            There are more expected repeats than fit here. Pick a shorter time or add a filter to
            see them all.
          </p>
        ) : null}
        {feed.isError ? (
          <ErrorNote error={feed.error} onRetry={() => void feed.refetch()} />
        ) : !feed.data ? (
          <LoadingRows rows={5} />
        ) : view === 'month' ? (
          <>
            <MonthGrid
              from={from}
              to={to}
              month={month}
              today={feedToday}
              byDate={byDate}
              members={lists.members}
              selected={selectedDay}
              onSelect={setSelected}
            />
            <Legend
              showCompleted={filters.showCompleted}
              showProjected={filters.showProjected}
              showSteps={showSteps}
            />
            {selectedDay ? (
              <DayList
                date={selectedDay}
                today={feedToday}
                entries={byDate.get(selectedDay) ?? []}
                members={lists.members}
              />
            ) : null}
          </>
        ) : view === 'week' ? (
          <WeekView from={from} today={feedToday} byDate={byDate} members={lists.members} />
        ) : (
          <AgendaView today={feedToday} byDate={byDate} members={lists.members} />
        )}
        {feed.data && view === 'week' ? (
          <div className="hidden lg:block">
            <Legend
              showCompleted={filters.showCompleted}
              showProjected={filters.showProjected}
              showSteps={showSteps}
            />
          </div>
        ) : null}
      </div>

      <FilterSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        filters={filters}
        onChange={(next) => navigate({ filters: next })}
        lists={lists}
        meId={member.id}
      />
    </Page>
  );
}
