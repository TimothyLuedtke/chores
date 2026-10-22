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
import { CreateFeedbackDto, FeedbackListQueryDto, UpdateFeedbackDto } from './feedback.dto.js';
import { FeedbackService } from './feedback.service.js';

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  list(
    @CurrentMember() auth: AuthContext,
    @Query() query: FeedbackListQueryDto,
  ): Promise<FeedbackDto[]> {
    return this.feedback.list(auth, query.everyone === true);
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
  summary(@CurrentMember() auth: AuthContext): Promise<FeedbackSummaryDto> {
    return this.feedback.summary(auth);
  }

  /** Marks everything as seen: called when the Feedback page opens. */
  @Post('seen')
  @HttpCode(204)
  markSeen(@CurrentMember() auth: AuthContext): Promise<void> {
    return this.feedback.markSeen(auth);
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
