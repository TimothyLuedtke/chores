import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { FeedbackDto, FeedbackSummaryDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { CreateFeedbackDto, FeedbackAppQueryDto, UpdateFeedbackDto } from './feedback.dto.js';
import { FeedbackService } from './feedback.service.js';

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  /** `?app=PROJECTS` for Projects' own; Chores' when left out. */
  @Get()
  list(
    @CurrentMember() auth: AuthContext,
    @Query() query: FeedbackAppQueryDto,
  ): Promise<FeedbackDto[]> {
    return this.feedback.list(auth, query.app);
  }

  @Post()
  create(
    @CurrentMember() auth: AuthContext,
    @Body() dto: CreateFeedbackDto,
    @Headers('user-agent') userAgent?: string,
  ): Promise<FeedbackDto> {
    return this.feedback.create(auth, dto, userAgent);
  }

  @Get('summary')
  summary(
    @CurrentMember() auth: AuthContext,
    @Query() query: FeedbackAppQueryDto,
  ): Promise<FeedbackSummaryDto> {
    return this.feedback.summary(auth, query.app);
  }

  /** Marks one app's feedback as seen: called when its Feedback page opens. */
  @Post('seen')
  @HttpCode(204)
  markSeen(@CurrentMember() auth: AuthContext, @Query() query: FeedbackAppQueryDto): Promise<void> {
    return this.feedback.markSeen(auth, query.app);
  }

  @Patch(':id')
  update(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateFeedbackDto,
  ): Promise<FeedbackDto> {
    return this.feedback.update(auth, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.feedback.remove(auth, id);
  }
}
