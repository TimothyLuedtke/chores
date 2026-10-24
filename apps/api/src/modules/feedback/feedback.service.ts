import { Injectable } from '@nestjs/common';
import type {
  FeedbackApp,
  FeedbackContextDto,
  FeedbackDto,
  FeedbackSummaryDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { forbidden, notFound } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { AppConfig } from '../../config/app-config.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { CreateFeedbackDto, UpdateFeedbackDto } from './feedback.dto.js';

const WITH_NAMES = {
  author: { select: { displayName: true } },
  repliedBy: { select: { displayName: true } },
} as const;

type FeedbackRow = Prisma.FeedbackGetPayload<{ include: typeof WITH_NAMES }>;

/** More than a household writes, and few enough to show on one page. */
const MAX_LISTED = 500;

/** The stored context, read back defensively: it is JSON, written by an older version perhaps. */
function contextOf(value: Prisma.JsonValue | null): FeedbackContextDto | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    visits: Array.isArray(raw.visits) ? (raw.visits as FeedbackContextDto['visits']) : [],
    errors: Array.isArray(raw.errors) ? (raw.errors as FeedbackContextDto['errors']) : [],
    screen: text(raw.screen),
    appVersion: text(raw.appVersion),
    browser: text(raw.browser),
  };
}

function toDto(row: FeedbackRow): FeedbackDto {
  return {
    id: row.id,
    app: row.app,
    kind: row.kind,
    text: row.text,
    status: row.status,
    authorMemberId: row.authorMemberId,
    authorName: row.author.displayName,
    reply: row.reply,
    repliedByName: row.repliedBy?.displayName ?? null,
    repliedAt: row.repliedAt?.toISOString() ?? null,
    context: contextOf(row.context),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Suggestions, notes, and problem reports. Every member of a household sees
 * that household's feedback, and its admins set the status and reply. Nothing
 * here leaves the server.
 */
@Injectable()
export class FeedbackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly config: AppConfig,
    private readonly events: DomainEvents,
  ) {}

  /** One app's feedback: each app's Feedback page lists only its own. */
  async list(auth: AuthContext, app: FeedbackApp = 'CHORES'): Promise<FeedbackDto[]> {
    const rows = await this.prisma.feedback.findMany({
      where: { householdId: auth.householdId, app },
      include: WITH_NAMES,
      orderBy: { createdAt: 'desc' },
      take: MAX_LISTED,
    });
    return rows.map(toDto);
  }

  async create(
    auth: AuthContext,
    dto: CreateFeedbackDto,
    userAgent: string | undefined,
  ): Promise<FeedbackDto> {
    const now = this.clock.now();
    // Only a problem report carries what led up to it. The version and the
    // browser come from the server, not from what the page claims.
    const context =
      dto.kind === 'PROBLEM'
        ? {
            visits: dto.context?.visits ?? [],
            errors: dto.context?.errors ?? [],
            screen: dto.context?.screen ?? null,
            appVersion: this.config.appVersion,
            browser: userAgent ? userAgent.slice(0, 300) : null,
          }
        : undefined;
    const row = await this.prisma.feedback.create({
      data: {
        householdId: auth.householdId,
        authorMemberId: auth.memberId,
        app: dto.app ?? 'CHORES',
        kind: dto.kind,
        text: dto.text,
        context: context as Prisma.InputJsonValue | undefined,
        lastChangedByMemberId: auth.memberId,
        createdAt: now,
        updatedAt: now,
      },
      include: WITH_NAMES,
    });
    this.events.emit(auth.householdId, 'feedback', row.id, 'created');
    return toDto(row);
  }

  /** Feedback in the caller's household. Another household's is not found. */
  private async find(auth: AuthContext, id: string): Promise<FeedbackRow> {
    const row = await this.prisma.feedback.findFirst({
      where: { id, householdId: auth.householdId },
      include: WITH_NAMES,
    });
    if (!row) throw notFound('Feedback');
    return row;
  }

  private canManage(auth: AuthContext): boolean {
    return auth.role === 'ADMIN';
  }

  async update(auth: AuthContext, id: string, dto: UpdateFeedbackDto): Promise<FeedbackDto> {
    const row = await this.find(auth, id);
    if (!this.canManage(auth)) throw forbidden('Only an admin can change this.');
    const now = this.clock.now();
    const reply = dto.reply === undefined ? undefined : dto.reply || null;
    const replyChanged = reply !== undefined && reply !== row.reply;
    const updated = await this.prisma.feedback.update({
      where: { id: row.id },
      data: {
        status: dto.status,
        ...(replyChanged
          ? {
              reply,
              repliedByMemberId: reply ? auth.memberId : null,
              repliedAt: reply ? now : null,
            }
          : {}),
        lastChangedByMemberId: auth.memberId,
        updatedAt: now,
      },
      include: WITH_NAMES,
    });
    this.events.emit(row.householdId, 'feedback', row.id, 'updated');
    return toDto(updated);
  }

  async remove(auth: AuthContext, id: string): Promise<void> {
    const row = await this.find(auth, id);
    if (row.authorMemberId !== auth.memberId && !this.canManage(auth)) {
      throw forbidden('Only whoever wrote it, or an admin, can remove this.');
    }
    await this.prisma.feedback.delete({ where: { id: row.id } });
    this.events.emit(row.householdId, 'feedback', row.id, 'deleted');
  }

  /**
   * One app's feedback that others added or changed since the caller last
   * opened that app's Feedback page.
   */
  async summary(auth: AuthContext, app: FeedbackApp = 'CHORES'): Promise<FeedbackSummaryDto> {
    const member = await this.prisma.member.findUniqueOrThrow({
      where: { id: auth.memberId },
      select: { feedbackSeenAt: true, projectsFeedbackSeenAt: true },
    });
    const seenAt = app === 'PROJECTS' ? member.projectsFeedbackSeenAt : member.feedbackSeenAt;
    const unseen = await this.prisma.feedback.count({
      where: {
        householdId: auth.householdId,
        app,
        lastChangedByMemberId: { not: auth.memberId },
        ...(seenAt ? { updatedAt: { gt: seenAt } } : {}),
      },
    });
    return { unseen };
  }

  async markSeen(auth: AuthContext, app: FeedbackApp = 'CHORES'): Promise<void> {
    const now = this.clock.now();
    await this.prisma.member.update({
      where: { id: auth.memberId },
      data: app === 'PROJECTS' ? { projectsFeedbackSeenAt: now } : { feedbackSeenAt: now },
    });
  }
}
