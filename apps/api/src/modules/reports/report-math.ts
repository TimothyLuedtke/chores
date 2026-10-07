import type {
  HistoryReportMember,
  ReportGroup,
  ReportGroupRow,
  ReportTotals,
  SplitReportMember,
} from '@chores/shared';

/** One completion, reduced to what the reports add up. */
export interface CompletionFigures {
  choreId: string;
  choreName: string;
  areaId: string | null;
  tagIds: string[];
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  participantIds: string[];
}

export interface ReportLabels {
  areas: Map<string, string>;
  tags: Map<string, string>;
}

interface Running {
  choresDone: number;
  estimated: number;
  actual: number;
  usesEstimate: boolean;
}

const emptyRunning = (): Running => ({
  choresDone: 0,
  estimated: 0,
  actual: 0,
  usesEstimate: false,
});
const round1 = (value: number) => Math.round(value * 10) / 10;
const totals = (r: Running): ReportTotals => ({
  choresDone: r.choresDone,
  estimatedMinutes: round1(r.estimated),
  actualMinutes: round1(r.actual),
  usesEstimate: r.usesEstimate,
});

/**
 * Each participant's share of one completion. Minutes are split evenly among
 * those who did it. Where no actual time was entered, the estimate stands in
 * and the figure is marked as estimated.
 */
export function shareOf(completion: CompletionFigures): {
  estimated: number;
  actual: number;
  usesEstimate: boolean;
} {
  const people = Math.max(1, completion.participantIds.length);
  const estimated = completion.estimatedMinutes ?? 0;
  return {
    estimated: estimated / people,
    actual: (completion.actualMinutes ?? estimated) / people,
    usesEstimate: completion.actualMinutes === null,
  };
}

/** The groups a completion falls into. A chore with several tags counts under each. */
function groupsFor(
  completion: CompletionFigures,
  groupBy: ReportGroup,
  labels: ReportLabels,
): { key: string | null; label: string }[] {
  if (groupBy === 'chore') return [{ key: completion.choreId, label: completion.choreName }];
  if (groupBy === 'area') {
    const name = completion.areaId ? labels.areas.get(completion.areaId) : undefined;
    return [name ? { key: completion.areaId, label: name } : { key: null, label: 'No area' }];
  }
  const tagged = completion.tagIds
    .map((id) => ({ key: id, label: labels.tags.get(id) }))
    .filter((t): t is { key: string; label: string } => t.label !== undefined);
  return tagged.length > 0 ? tagged : [{ key: null, label: 'No tag' }];
}

/**
 * What each member did over a period: completions, estimated minutes, and
 * actual minutes, with a breakdown by area, tag, or chore.
 */
export function buildHistory(
  completions: CompletionFigures[],
  memberIds: string[],
  groupBy: ReportGroup,
  labels: ReportLabels,
): HistoryReportMember[] {
  const perMember = new Map<
    string,
    { total: Running; groups: Map<string, { row: Running; key: string | null; label: string }> }
  >();
  const ensure = (memberId: string) => {
    let entry = perMember.get(memberId);
    if (!entry) {
      entry = { total: emptyRunning(), groups: new Map() };
      perMember.set(memberId, entry);
    }
    return entry;
  };
  for (const memberId of memberIds) ensure(memberId);

  for (const completion of completions) {
    const share = shareOf(completion);
    const groups = groupsFor(completion, groupBy, labels);
    for (const memberId of completion.participantIds) {
      const entry = ensure(memberId);
      add(entry.total, share);
      for (const group of groups) {
        const mapKey = group.key ?? '';
        let groupEntry = entry.groups.get(mapKey);
        if (!groupEntry) {
          groupEntry = { row: emptyRunning(), key: group.key, label: group.label };
          entry.groups.set(mapKey, groupEntry);
        }
        add(groupEntry.row, share);
      }
    }
  }

  return [...perMember.entries()].map(([memberId, entry]) => ({
    memberId,
    ...totals(entry.total),
    groups: [...entry.groups.values()]
      .map((g): ReportGroupRow => ({ key: g.key, label: g.label, ...totals(g.row) }))
      .sort((a, b) => b.actualMinutes - a.actualMinutes || a.label.localeCompare(b.label)),
  }));
}

function add(running: Running, share: ReturnType<typeof shareOf>): void {
  running.choresDone += 1;
  running.estimated += share.estimated;
  running.actual += share.actual;
  running.usesEstimate ||= share.usesEstimate;
}

/** Each member's share of the household's minutes, beside their target. */
export function buildSplit(
  completions: CompletionFigures[],
  members: { id: string; targetSharePct: number | null }[],
): { totalMinutes: number; members: SplitReportMember[] } {
  const minutes = new Map<string, number>(members.map((m) => [m.id, 0]));
  for (const completion of completions) {
    const share = shareOf(completion);
    for (const memberId of completion.participantIds) {
      minutes.set(memberId, (minutes.get(memberId) ?? 0) + share.actual);
    }
  }
  const total = [...minutes.values()].reduce((sum, value) => sum + value, 0);
  const targets = new Map(members.map((m) => [m.id, m.targetSharePct]));
  return {
    totalMinutes: round1(total),
    members: [...minutes.entries()].map(([memberId, value]) => ({
      memberId,
      minutes: round1(value),
      sharePct: total > 0 ? round1((value / total) * 100) : 0,
      targetSharePct: targets.get(memberId) ?? null,
    })),
  };
}
