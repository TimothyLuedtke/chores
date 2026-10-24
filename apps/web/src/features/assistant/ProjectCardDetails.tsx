import type { ReactNode } from 'react';
import type { CreateProjectBody, ProjectDetailDto, ProjectUpdates } from '@chores/shared';
import { useHouseholdLists, useSession } from '@/lib/data';
import { formatDay } from '@/lib/dates';
import { formatMinutes, joinList } from '@/lib/describe';
import { STATUS_LABELS } from '@/features/projects/tree';
import { formatTimeOfDay, zonedParts } from '@/features/projects/time';
import { formatCents } from '@/features/projects/SuppliesSection';
import type { ProjectCard } from './conversation';
import { newNamesOf } from './conversation';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_1fr] gap-2 py-0.5 text-sm">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

/** A short list of steps or supplies, with how many more there are. */
function ShortList({ items, max = 6 }: { items: string[]; max?: number }) {
  return (
    <ol className="list-decimal pl-4">
      {items.slice(0, max).map((item, index) => (
        <li key={`${index}:${item}`}>{item}</li>
      ))}
      {items.length > max ? (
        <li className="list-none text-ink-soft">and {items.length - max} more</li>
      ) : null}
    </ol>
  );
}

const stepLine = (step: { name: string; estimatedMinutes?: number | null }) =>
  step.estimatedMinutes ? `${step.name} · ${formatMinutes(step.estimatedMinutes)}` : step.name;

const supplyLine = (supply: {
  name: string;
  quantity?: string | null;
  costCents?: number | null;
}) =>
  [supply.name, supply.quantity, supply.costCents ? formatCents(supply.costCents) : null]
    .filter(Boolean)
    .join(' · ');

function useLabels() {
  const lists = useHouseholdLists();
  return {
    ...lists,
    areaOrNew: (id: string | null | undefined, added: string | null) =>
      added ? `${added} (new)` : (lists.areaName(id ?? null) ?? null),
    tagsWith: (ids: string[] | undefined, added: string[]) => {
      const all = [
        ...(ids ?? []).map((id) => lists.tagName(id) ?? 'A tag'),
        ...added.map((name) => `${name} (new)`),
      ];
      return all.length ? joinList(all) : null;
    },
  };
}

function NewProjectDetails({
  body,
  added,
}: {
  body: CreateProjectBody;
  added: { newAreaName: string | null; newTagNames: string[] };
}) {
  const labels = useLabels();
  const area = labels.areaOrNew(body.areaId, added.newAreaName);
  const tags = labels.tagsWith(body.tagIds, added.newTagNames);
  return (
    <dl>
      <Row label="Status">{STATUS_LABELS[body.status ?? 'PLANNED']}</Row>
      {body.parentProjectId ? (
        <Row label="Part of">{labels.projectName(body.parentProjectId) ?? 'A project'}</Row>
      ) : null}
      {body.notes ? (
        <Row label="Notes">
          <span className="line-clamp-3">{body.notes}</span>
        </Row>
      ) : null}
      {(body.steps ?? []).length > 0 ? (
        <Row label="Steps">
          <ShortList items={(body.steps ?? []).map(stepLine)} />
        </Row>
      ) : null}
      {(body.supplies ?? []).length > 0 ? (
        <Row label="Supplies">
          <ShortList items={(body.supplies ?? []).map(supplyLine)} max={4} />
        </Row>
      ) : null}
      {area ? <Row label="Area">{area}</Row> : null}
      {tags ? <Row label="Tags">{tags}</Row> : null}
      {body.targetOn ? <Row label="Hoping for">{body.targetOn}</Row> : null}
    </dl>
  );
}

function ProjectChangeDetails({
  current,
  updates,
  added,
}: {
  current: ProjectDetailDto;
  updates: ProjectUpdates;
  added: { newAreaName: string | null; newTagNames: string[] };
}) {
  const labels = useLabels();
  const { changes } = updates;
  const stepName = (id: string) => current.steps.find((s) => s.id === id)?.name ?? 'A step';
  const area =
    changes.areaId || added.newAreaName
      ? labels.areaOrNew(changes.areaId, added.newAreaName)
      : null;
  const tags =
    changes.tagIds || added.newTagNames.length
      ? labels.tagsWith(changes.tagIds ?? current.tagIds, added.newTagNames)
      : null;
  return (
    <dl>
      {changes.name ? <Row label="Name">{changes.name}</Row> : null}
      {changes.status ? (
        <Row label="Status">
          {STATUS_LABELS[current.status]} →{' '}
          <span className="font-medium">{STATUS_LABELS[changes.status]}</span>
        </Row>
      ) : null}
      {changes.parentProjectId ? (
        <Row label="Part of">{labels.projectName(changes.parentProjectId) ?? 'A project'}</Row>
      ) : null}
      {changes.notes ? (
        <Row label="Notes">
          <span className="line-clamp-3">{changes.notes}</span>
        </Row>
      ) : null}
      {updates.addSteps.length > 0 ? (
        <Row label="New steps">
          <ShortList items={updates.addSteps.map(stepLine)} />
        </Row>
      ) : null}
      {updates.stepChanges.length > 0 ? (
        <Row label="Steps">
          <ul>
            {updates.stepChanges.map((change) => (
              <li key={change.stepId}>
                {stepName(change.stepId)}:{' '}
                {[
                  change.done === true ? 'done' : change.done === false ? 'not done' : null,
                  change.name ? `renamed “${change.name}”` : null,
                  change.estimatedMinutes
                    ? `about ${formatMinutes(change.estimatedMinutes)}`
                    : null,
                  change.notes ? 'new notes' : null,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </li>
            ))}
          </ul>
        </Row>
      ) : null}
      {updates.addSupplies.length > 0 ? (
        <Row label="Supplies">
          <ShortList items={updates.addSupplies.map(supplyLine)} max={4} />
        </Row>
      ) : null}
      {updates.logNote ? (
        <Row label="Log">
          <span className="line-clamp-3">{updates.logNote}</span>
        </Row>
      ) : null}
      {area ? <Row label="Area">{area}</Row> : null}
      {tags ? <Row label="Tags">{tags}</Row> : null}
      {changes.targetOn ? <Row label="Hoping for">{changes.targetOn}</Row> : null}
    </dl>
  );
}

function TimeDetails({ card }: { card: Extract<ProjectCard, { kind: 'log_time' }> }) {
  const { household, today, member } = useSession();
  const labels = useLabels();
  const tz = household.timezone;
  const { body } = card;
  const minutes = (Date.parse(body.endedAt) - Date.parse(body.startedAt)) / 60_000;
  const day = zonedParts(body.startedAt, tz).date;
  const who = body.memberId ?? member.id;
  return (
    <dl>
      <Row label="Time">{formatMinutes(minutes)}</Row>
      {card.stepName ? <Row label="Step">{card.stepName}</Row> : null}
      <Row label="When">
        {formatDay(day, today)}, {formatTimeOfDay(body.startedAt, tz)} to{' '}
        {formatTimeOfDay(body.endedAt, tz)}
        {card.timeGuessed ? <span className="text-ink-soft"> (a guess: adjust it)</span> : null}
      </Row>
      {labels.members.length > 1 ? <Row label="Who">{labels.nameOf(who)}</Row> : null}
    </dl>
  );
}

/** What a project card proposes, in a few rows. */
export function ProjectCardDetails({ card }: { card: ProjectCard }) {
  if (card.kind === 'create_project') {
    return <NewProjectDetails body={card.body} added={newNamesOf(card)} />;
  }
  if (card.kind === 'update_project') {
    return (
      <ProjectChangeDetails
        current={card.current}
        updates={card.updates}
        added={newNamesOf(card)}
      />
    );
  }
  return <TimeDetails card={card} />;
}

/** The name a project card goes by. */
export function projectCardTitle(card: ProjectCard): string {
  if (card.kind === 'create_project') return card.body.name;
  if (card.kind === 'update_project') return card.current.name;
  return card.projectName;
}
