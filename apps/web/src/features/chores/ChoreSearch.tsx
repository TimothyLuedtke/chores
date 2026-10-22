import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  CalendarClock,
  Clock,
  Hash,
  History,
  LayoutGrid,
  ListChecks,
  Search,
  User,
  X,
} from 'lucide-react';
import type { ChoreDto, ChoreListQuery } from '@chores/shared';
import { cn } from '@/lib/cn';
import { useSession, type HouseholdLists } from '@/lib/data';
import { closest, fuzzyMatch, type Range } from '@/lib/fuzzy';
import { Highlighted } from '@/components/Highlighted';
import { rememberSearch, recentSearches, searchChores } from './searchChores';

/** What picking a suggestion does. */
type Action =
  | { type: 'open'; choreId: string }
  | { type: 'filter'; changes: Partial<ChoreListQuery> }
  | { type: 'search'; text: string };

type Icon = 'recent' | 'today' | 'overdue' | 'person' | 'list' | 'area' | 'tag' | 'search';

export interface Suggestion {
  id: string;
  group: string;
  icon: Icon;
  /** What it says, with the parts that matched marked. */
  text: string;
  ranges?: Range[];
  /** Words after the matched name, such as "’s turn". */
  suffix?: string;
  /** A short note at the right, such as the chore's area. */
  aside?: string;
  action: Action;
}

const ICONS: Record<Icon, ReactNode> = {
  recent: <History aria-hidden size={16} />,
  today: <CalendarClock aria-hidden size={16} />,
  overdue: <Clock aria-hidden size={16} />,
  person: <User aria-hidden size={16} />,
  list: <ListChecks aria-hidden size={16} />,
  area: <LayoutGrid aria-hidden size={16} />,
  tag: <Hash aria-hidden size={16} />,
  search: <Search aria-hidden size={16} />,
};

const MAX_CHORES = 5;
const MAX_OTHERS = 2;

const QUICK_VIEWS: Suggestion[] = [
  {
    id: 'due-today',
    group: 'Quick views',
    icon: 'today',
    text: 'Due today',
    action: { type: 'filter', changes: { status: 'DUE_TODAY' } },
  },
  {
    id: 'overdue',
    group: 'Quick views',
    icon: 'overdue',
    text: 'Overdue',
    action: { type: 'filter', changes: { status: 'OVERDUE' } },
  },
  {
    id: 'mine',
    group: 'Quick views',
    icon: 'person',
    text: 'My turn',
    action: { type: 'filter', changes: { assignee: 'me' } },
  },
  {
    id: 'as-needed',
    group: 'Quick views',
    icon: 'list',
    text: 'As needed',
    action: { type: 'filter', changes: { repeatKind: 'AS_NEEDED' } },
  },
];

/**
 * The suggestions for what has been typed so far: chores to open, areas, tags,
 * and people to filter by, and when nothing matches, the closest name. Before
 * anything is typed, recent searches and quick views.
 */
export function suggestionsFor(
  query: string,
  chores: ChoreDto[],
  lists: HouseholdLists,
  meId: string,
  recent: string[],
): Suggestion[] {
  const text = query.trim();
  if (!text) {
    return [
      ...recent.map((search, i): Suggestion => ({
        id: `recent-${i}`,
        group: 'Recent searches',
        icon: 'recent',
        text: search,
        action: { type: 'search', text: search },
      })),
      ...QUICK_VIEWS,
    ];
  }

  const hits = searchChores(chores, text, lists);
  const list: Suggestion[] = hits.slice(0, MAX_CHORES).map(({ chore, ranges }) => ({
    id: `chore-${chore.id}`,
    group: 'Chores',
    icon: 'list',
    text: chore.name,
    ranges,
    aside: lists.areaName(chore.areaId) ?? undefined,
    action: { type: 'open', choreId: chore.id },
  }));

  const best = <T,>(items: T[], name: (item: T) => string) =>
    items
      .map((item) => ({ item, match: fuzzyMatch(text, name(item)) }))
      .filter((r) => r.match)
      .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
      .slice(0, MAX_OTHERS)
      .map((r) => ({ item: r.item, ranges: r.match?.ranges ?? [] }));

  for (const { item, ranges } of best(lists.areas, (a) => a.name)) {
    list.push({
      id: `area-${item.id}`,
      group: 'Filter by area',
      icon: 'area',
      text: item.name,
      ranges,
      action: { type: 'filter', changes: { areaId: item.id } },
    });
  }
  for (const { item, ranges } of best(lists.tags, (t) => t.name)) {
    list.push({
      id: `tag-${item.id}`,
      group: 'Filter by tag',
      icon: 'tag',
      text: item.name,
      ranges,
      action: { type: 'filter', changes: { tagId: item.id } },
    });
  }
  for (const { item, ranges } of best(lists.activeMembers, (m) => m.displayName)) {
    const mine = item.id === meId;
    list.push({
      id: `member-${item.id}`,
      group: 'Whose turn',
      icon: 'person',
      text: mine ? 'My turn' : item.displayName,
      ranges: mine ? undefined : ranges,
      suffix: mine ? undefined : '’s turn',
      action: { type: 'filter', changes: { assignee: mine ? 'me' : item.id } },
    });
  }

  if (hits.length === 0) {
    const guess = closest(
      text,
      chores.map((chore) => chore.name),
    );
    if (guess) {
      list.unshift({
        id: 'did-you-mean',
        group: 'No chores match',
        icon: 'search',
        text: `Did you mean “${guess}”?`,
        action: { type: 'search', text: guess },
      });
    }
  }
  return list;
}

/**
 * Search for the chore list. It forgives typos and finds a chore by its name,
 * area, tags, or notes; the list below narrows as you type. The suggestions
 * open a chore, filter by an area, tag, or person, repeat a recent search, or,
 * when nothing matches, offer the closest name.
 */
export function ChoreSearch({
  chores,
  lists,
  value,
  onChange,
  onFilter,
}: {
  /** The chores the list shows before searching. */
  chores: ChoreDto[];
  lists: HouseholdLists;
  value: string;
  onChange: (query: string) => void;
  /** Applies a filter in place of the search, which it clears. */
  onFilter: (changes: Partial<ChoreListQuery>) => void;
}) {
  const { member } = useSession();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState(recentSearches);

  // Press "/" anywhere on the page to search, as on many sites.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '');
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const suggestions = suggestionsFor(value, chores, lists, member.id, recent);
  const showing = open && suggestions.length > 0;
  const activeId = showing && active >= 0 ? `${listId}-${active}` : undefined;

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const remember = (text: string) => {
    rememberSearch(text);
    setRecent(recentSearches());
  };

  const choose = (suggestion: Suggestion) => {
    const { action } = suggestion;
    close();
    if (action.type === 'search') {
      onChange(action.text);
      remember(action.text);
    } else if (action.type === 'filter') {
      onFilter(action.changes);
      input.current?.blur();
    } else {
      remember(value);
      void navigate(`/chores/${action.choreId}`);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => {
        const next = current + step;
        if (next < -1) return suggestions.length - 1;
        return next >= suggestions.length ? -1 : next;
      });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = suggestions[active];
      if (showing && chosen) {
        choose(chosen);
      } else {
        remember(value);
        close();
      }
    } else if (event.key === 'Escape') {
      if (showing) close();
      else if (value) onChange('');
    }
  };

  return (
    <div className="relative">
      <Search
        aria-hidden
        size={18}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-faint"
      />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search chores"
        aria-expanded={showing}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        autoComplete="off"
        enterKeyHint="search"
        placeholder="Search chores"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={close}
        onKeyDown={onKeyDown}
        className="h-11 w-full rounded-md border border-line-strong bg-surface pr-11 pl-10 text-base placeholder:text-ink-faint focus:border-cobalt focus:outline-2 focus:outline-cobalt [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear the search"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onChange('');
            // Back to recent searches and quick views.
            setOpen(true);
            input.current?.focus();
          }}
          className="absolute top-1/2 right-1 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-ink-soft hover:bg-sunken hover:text-ink"
        >
          <X aria-hidden size={18} />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-line px-1.5 text-xs text-ink-faint lg:block">
          /
        </kbd>
      )}

      {showing ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Suggestions"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-[60dvh] overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-sheet"
        >
          {suggestions.map((suggestion, index) => (
            <div key={suggestion.id} role="presentation">
              {suggestion.group !== suggestions[index - 1]?.group ? (
                <div
                  role="presentation"
                  className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-ink-faint uppercase"
                >
                  {suggestion.group}
                </div>
              ) : null}
              <div
                id={`${listId}-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                // Keeps the search box focused, so the choice is not lost to its blur.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(suggestion)}
                onKeyDown={(event) => event.key === 'Enter' && choose(suggestion)}
                onMouseEnter={() => setActive(index)}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-1.5',
                  index === active ? 'bg-cobalt-wash' : 'hover:bg-sunken',
                )}
              >
                <span className="shrink-0 text-ink-soft">{ICONS[suggestion.icon]}</span>
                <span className="min-w-0 flex-1 truncate">
                  <Highlighted text={suggestion.text} ranges={suggestion.ranges} />
                  {suggestion.suffix}
                </span>
                {suggestion.aside ? (
                  <span className="shrink-0 text-sm text-ink-faint">{suggestion.aside}</span>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
