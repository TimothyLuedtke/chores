import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type {
  AssistantProposalDto,
  AssistantResultDto,
  AssistantStatusDto,
  ChoreDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { AppError, conflict } from '../../common/errors.js';
import { AppConfig } from '../../config/app-config.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ChoresService } from '../chores/chores.service.js';
import { AI_PROVIDER, AiProviderError, type AiProvider } from './ai-provider.js';
import { ANSWER_SCHEMA, INSTRUCTIONS } from './answer-schema.js';
import { checkAnswer, type HouseholdFacts } from './proposals.js';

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
  };
}

/**
 * Reads chores described in words and proposes changes. It sends the words
 * and the household's chore, member, area, and tag names to the configured AI
 * provider, and saves nothing: the person reviews each proposal and applies it
 * through the usual chore endpoints.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);
  /** When each member's recent requests were sent. Kept in memory: a restart forgives. */
  private readonly recent = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly chores: ChoresService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider | null,
  ) {}

  status(): AssistantStatusDto {
    return { available: this.provider !== null };
  }

  async propose(auth: AuthContext, text: string): Promise<AssistantResultDto> {
    if (!this.provider) throw conflict('The assistant is not set up on this server.');
    this.takeTurn(auth.memberId);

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

    const household = {
      today,
      weekday: WEEKDAYS[(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7],
      timezone: auth.timezone,
      speaker: speaker ? { id: speaker.id, name: speaker.displayName } : null,
      members: members.map((m) => ({ id: m.id, name: m.displayName })),
      areas,
      tags,
      chores: chores.map(choreForModel),
    };
    const input = `${JSON.stringify(household)}\n\n<words>\n${text}\n</words>`;

    const started = Date.now();
    let answer: unknown;
    try {
      answer = await this.provider.generateJson({
        instructions: INSTRUCTIONS,
        input,
        schema: ANSWER_SCHEMA,
      });
    } catch (error) {
      throw this.toAppError(error);
    }

    const facts: HouseholdFacts = {
      today,
      memberIds: new Set(members.map((m) => m.id)),
      areaIds: new Set(areas.map((a) => a.id)),
      tagIds: new Set(tags.map((t) => t.id)),
      chores: new Map(chores.map((chore) => [chore.id, chore])),
    };
    const checked = checkAnswer(answer, facts);
    // The words themselves are never logged.
    this.logger.log(
      `${this.provider.label}: ${checked.proposals.length} proposals, ` +
        `${checked.notUnderstood.length} notes, ${Date.now() - started} ms`,
    );

    const proposals: AssistantProposalDto[] = await Promise.all(
      checked.proposals.map(async (proposal) =>
        proposal.kind === 'create'
          ? proposal
          : { ...proposal, current: await this.chores.get(auth, proposal.choreId) },
      ),
    );
    return { proposals, notUnderstood: checked.notUnderstood };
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
