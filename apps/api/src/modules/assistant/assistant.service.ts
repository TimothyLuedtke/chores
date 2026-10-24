import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  LIMITS,
  type AssistantMessageInput,
  type AssistantProposalDto,
  type AssistantReplyDto,
  type AssistantRequestBody,
  type AssistantStatusDto,
  type ChoreDto,
  type ProjectDetailDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { AppError, conflict, validationFailed } from '../../common/errors.js';
import { AppConfig } from '../../config/app-config.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ChoresService } from '../chores/chores.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import { AI_PROVIDER, AiProviderError, type AiProvider } from './ai-provider.js';
import { ANSWER_SCHEMA, INSTRUCTIONS } from './answer-schema.js';
import { PROJECT_ANSWER_SCHEMA, PROJECT_INSTRUCTIONS } from './project-answer-schema.js';
import { checkProjectAnswer, readProjectDrafts, type ProjectFacts } from './project-proposals.js';
import { checkAnswer, readDrafts, type HouseholdFacts } from './proposals.js';

const HOUR = 60 * 60 * 1000;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Only what the model needs to recognise a chore and describe a change to it. */
function choreForModel(chore: ChoreDto) {
  return {
    id: chore.id,
    name: chore.name,
    areaId: chore.areaId,
    tagIds: chore.tagIds,
    estimatedMinutes: chore.ownEstimatedMinutes,
    startDate: chore.startDate,
    repeatKind: chore.repeatKind,
    intervalCount: chore.intervalCount,
    intervalUnit: chore.intervalUnit,
    recurrenceBasis: chore.recurrenceBasis,
    weekdays: chore.weekdays,
    dayOfMonth: chore.dayOfMonth,
    nthWeek: chore.nthWeek,
    nthWeekday: chore.nthWeekday,
    months: chore.months,
    assignmentKind: chore.assignmentKind,
    ownerMemberId: chore.ownerMemberId,
    rotationRule: chore.rotationRule,
    rotationMemberIds: [...chore.rotation]
      .sort((a, b) => a.position - b.position)
      .map((entry) => entry.memberId),
    // What it takes to understand "I did the dishes, it was Timberly's turn".
    turnMemberId: chore.state.turnMemberId,
    dueOn: chore.state.effectiveDueOn,
    status: chore.state.status,
    lastDoneOn: chore.state.lastDoneOn,
  };
}

/** Only what the model needs to work on the project the person has open. */
function projectForModel(project: ProjectDetailDto) {
  const cut = (value: string | null, max: number) =>
    value && value.length > max ? `${value.slice(0, max - 1)}…` : value;
  return {
    id: project.id,
    name: project.name,
    notes: cut(project.notes, 2000),
    status: project.status,
    areaId: project.areaId,
    tagIds: project.tagIds,
    parentProjectId: project.parentProjectId,
    targetOn: project.targetOn,
    steps: project.steps.map((step) => ({
      id: step.id,
      name: step.name,
      notes: cut(step.notes, 300),
      estimatedMinutes: step.estimatedMinutes,
      done: step.done,
      trackedMinutes: step.trackedMinutes,
    })),
    supplies: project.supplies.map((supply) => ({
      name: supply.name,
      quantity: supply.quantity,
      have: supply.have,
    })),
    // The latest few, which is what "what did we decide" is usually about.
    log: project.log.slice(0, 10).map((note) => ({
      date: note.createdAt.slice(0, 10),
      text: cut(note.text, 300),
    })),
  };
}

/** The conversation as the model reads it, after the household's facts. */
function conversationText(messages: AssistantMessageInput[]): string {
  const turns = messages
    .map(({ role, text }) => {
      const tag = role === 'user' ? 'person' : 'assistant';
      return `<${tag}>\n${text}\n</${tag}>`;
    })
    .join('\n');
  return `<conversation>\n${turns}\n</conversation>`;
}

/** The time of day in a time zone, as HH:MM. */
function clockIn(timezone: string, now: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
}

/** Says what came of a turn when the model said nothing itself. */
function fallbackReply(proposals: number, notes: number): string {
  if (proposals > 0) return 'Here is what I would change. Check each one before saving.';
  if (notes > 0) return 'I could not do that.';
  return 'I did not find anything to add or change in that.';
}

/**
 * A short conversation about the household's chores, or about its projects.
 * Each turn sends the conversation, the unsaved proposals, and the household's
 * chores or projects with its member, area, and tag names to the configured AI
 * provider, and saves nothing: the person reviews each proposal and applies it
 * through the usual endpoints.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);
  /** When each member's recent requests were sent. Kept in memory: a restart forgives. */
  private readonly recent = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly chores: ChoresService,
    private readonly projects: ProjectsService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider | null,
  ) {}

  status(): AssistantStatusDto {
    return { available: this.provider !== null };
  }

  async reply(auth: AuthContext, request: AssistantRequestBody): Promise<AssistantReplyDto> {
    if (!this.provider) throw conflict('The assistant is not set up on this server.');
    const messages = request.messages.filter((message) => message.text !== '');
    if (messages.at(-1)?.role !== 'user') {
      throw validationFailed('Say or type what to add or change', 'messages');
    }
    const length = messages.reduce((total, message) => total + message.text.length, 0);
    if (length > LIMITS.assistantConversation) {
      throw validationFailed('This conversation is too long. Start a new one', 'messages');
    }
    this.takeTurn(auth.memberId);
    if (request.scope === 'projects') return this.replyAboutProjects(auth, request, messages);

    const today = this.clock.today(auth.timezone);
    const [members, areas, tags, chores] = await Promise.all([
      this.prisma.member.findMany({
        where: { householdId: auth.householdId, isActive: true },
        select: { id: true, displayName: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.area.findMany({
        where: { householdId: auth.householdId },
        select: { id: true, name: true },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.tag.findMany({
        where: { householdId: auth.householdId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.chores.loadAll(auth),
    ]);
    const speaker = members.find((m) => m.id === auth.memberId);

    const facts: HouseholdFacts = {
      today,
      speakerId: auth.memberId,
      memberIds: new Set(members.map((m) => m.id)),
      areaIds: new Set(areas.map((a) => a.id)),
      tagIds: new Set(tags.map((t) => t.id)),
      areaByName: new Map(areas.map((a) => [a.name.toLowerCase(), a.id])),
      tagByName: new Map(tags.map((t) => [t.name.toLowerCase(), t.id])),
      chores: new Map(chores.map((chore) => [chore.id, chore])),
    };
    const drafts = readDrafts(request.drafts ?? [], facts);
    const focusChoreId =
      request.focusChoreId && facts.chores.has(request.focusChoreId) ? request.focusChoreId : null;

    const household = {
      today,
      weekday: WEEKDAYS[(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7],
      timezone: auth.timezone,
      speaker: speaker ? { id: speaker.id, name: speaker.displayName } : null,
      members: members.map((m) => ({ id: m.id, name: m.displayName })),
      areas,
      tags,
      chores: chores.map(choreForModel),
      focusChoreId,
      pending: drafts.forModel,
    };
    const input = `${JSON.stringify(household)}\n\n${conversationText(messages)}`;
    const started = Date.now();
    const answer = await this.ask(INSTRUCTIONS, ANSWER_SCHEMA, input);
    const checked = checkAnswer(answer, facts, drafts.pending);
    this.logTurn('chores', checked, started);

    const proposals: AssistantProposalDto[] = await Promise.all(
      checked.proposals.map(async (proposal) =>
        proposal.kind === 'create'
          ? proposal
          : { ...proposal, current: await this.chores.get(auth, proposal.choreId) },
      ),
    );
    return {
      reply: checked.reply || fallbackReply(proposals.length, checked.notUnderstood.length),
      proposals,
      notUnderstood: checked.notUnderstood,
      suggestions: checked.suggestions,
    };
  }

  /**
   * A turn about projects: planning one, keeping it up to date, writing it
   * up, and logging time spent on it.
   */
  private async replyAboutProjects(
    auth: AuthContext,
    request: AssistantRequestBody,
    messages: AssistantMessageInput[],
  ): Promise<AssistantReplyDto> {
    const now = this.clock.now();
    const today = this.clock.today(auth.timezone);
    const [members, areas, tags, projects, steps] = await Promise.all([
      this.prisma.member.findMany({
        where: { householdId: auth.householdId, isActive: true },
        select: { id: true, displayName: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.area.findMany({
        where: { householdId: auth.householdId },
        select: { id: true, name: true },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.tag.findMany({
        where: { householdId: auth.householdId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.projects.list(auth),
      this.prisma.projectStep.findMany({
        where: { project: { householdId: auth.householdId } },
        select: { id: true, projectId: true, name: true },
      }),
    ]);
    const speaker = members.find((m) => m.id === auth.memberId);
    // Templates are not work: the assistant neither plans in them nor logs time to them.
    const open = projects.filter((p) => !p.archivedAt && !p.isTemplate);
    const facts: ProjectFacts = {
      today,
      now,
      timezone: auth.timezone,
      speakerId: auth.memberId,
      memberIds: new Set(members.map((m) => m.id)),
      areaIds: new Set(areas.map((a) => a.id)),
      tagIds: new Set(tags.map((t) => t.id)),
      areaByName: new Map(areas.map((a) => [a.name.toLowerCase(), a.id])),
      tagByName: new Map(tags.map((t) => [t.name.toLowerCase(), t.id])),
      projects: new Map(open.map((p) => [p.id, p])),
      tree: projects.map((p) => ({ id: p.id, parentProjectId: p.parentProjectId })),
      steps: new Map(steps.map((s) => [s.id, { projectId: s.projectId, name: s.name }])),
    };
    const drafts = readProjectDrafts(request.drafts ?? [], facts);
    const focus =
      request.focusProjectId && facts.projects.has(request.focusProjectId)
        ? await this.projects.get(auth, request.focusProjectId)
        : null;

    const household = {
      today,
      weekday: WEEKDAYS[(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7],
      timeNow: clockIn(auth.timezone, now),
      timezone: auth.timezone,
      speaker: speaker ? { id: speaker.id, name: speaker.displayName } : null,
      members: members.map((m) => ({ id: m.id, name: m.displayName })),
      areas,
      tags,
      projects: open.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        parentProjectId: p.parentProjectId,
      })),
      focusProject: focus ? projectForModel(focus) : null,
      pending: drafts.forModel,
    };
    const input = `${JSON.stringify(household)}\n\n${conversationText(messages)}`;
    const started = Date.now();
    const answer = await this.ask(PROJECT_INSTRUCTIONS, PROJECT_ANSWER_SCHEMA, input);
    const checked = checkProjectAnswer(answer, facts, drafts.pending);
    this.logTurn('projects', checked, started);

    const proposals: AssistantProposalDto[] = await Promise.all(
      checked.proposals.map(async (proposal): Promise<AssistantProposalDto> =>
        proposal.kind === 'update_project'
          ? { ...proposal, current: await this.projects.get(auth, proposal.projectId) }
          : proposal,
      ),
    );
    return {
      reply: checked.reply || fallbackReply(proposals.length, checked.notUnderstood.length),
      proposals,
      notUnderstood: checked.notUnderstood,
      suggestions: checked.suggestions,
    };
  }

  private async ask(
    instructions: string,
    schema: Record<string, unknown>,
    input: string,
  ): Promise<unknown> {
    if (!this.provider) throw conflict('The assistant is not set up on this server.');
    try {
      return await this.provider.generateJson({ instructions, input, schema });
    } catch (error) {
      throw this.toAppError(error);
    }
  }

  /** The words themselves are never logged. */
  private logTurn(
    scope: 'chores' | 'projects',
    checked: { proposals: unknown[]; notUnderstood: string[]; suggestions: string[] },
    started: number,
  ): void {
    this.logger.log(
      `${this.provider?.label} (${scope}): ${checked.proposals.length} proposals, ` +
        `${checked.notUnderstood.length} notes, ${checked.suggestions.length} suggestions, ` +
        `${Date.now() - started} ms`,
    );
  }

  /** Counts a request against the member's hourly allowance, or refuses it. */
  private takeTurn(memberId: string): void {
    const now = this.clock.now().getTime();
    const times = (this.recent.get(memberId) ?? []).filter((t) => now - t < HOUR);
    if (times.length >= this.config.aiHourlyLimit) {
      this.recent.set(memberId, times);
      throw new AppError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'That is a lot of requests for one hour. Try again a little later.',
      );
    }
    times.push(now);
    this.recent.set(memberId, times);
  }

  private toAppError(error: unknown): AppError {
    if (!(error instanceof AiProviderError)) {
      this.logger.error(error instanceof Error ? (error.stack ?? error.message) : error);
      return new AppError(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'INTERNAL_ERROR',
        'The assistant hit a problem. Try again.',
      );
    }
    this.logger.warn(`${this.provider?.label}: ${error.kind}: ${error.message}`);
    switch (error.kind) {
      case 'TRANSIENT':
        return new AppError(
          HttpStatus.SERVICE_UNAVAILABLE,
          'INTERNAL_ERROR',
          'The assistant is busy right now. Try again in a minute.',
        );
      case 'AUTH':
        return new AppError(
          HttpStatus.SERVICE_UNAVAILABLE,
          'INTERNAL_ERROR',
          "The assistant is not working: the server's AI key was refused. Tell whoever runs the app.",
        );
      case 'REJECTED':
        return new AppError(
          HttpStatus.SERVICE_UNAVAILABLE,
          'INTERNAL_ERROR',
          'The AI provider turned this down, usually because its account is out of credit or a setting is wrong. Whoever runs the app can see why in the server log.',
        );
      case 'NO_ANSWER':
        return new AppError(
          HttpStatus.BAD_GATEWAY,
          'INTERNAL_ERROR',
          'The assistant could not make sense of that. Try saying it another way.',
        );
      default:
        return new AppError(
          HttpStatus.BAD_GATEWAY,
          'INTERNAL_ERROR',
          'The assistant hit a problem. Try again.',
        );
    }
  }
}
