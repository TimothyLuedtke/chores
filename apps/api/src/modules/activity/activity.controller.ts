import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { ChoreDto, CompletionDto, CompletionPage, CompletionResultDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { ActivityService } from './activity.service.js';
import {
  CompletionPageQueryDto,
  CreateCompletionDto,
  SnoozeDto,
  UpdateCompletionDto,
} from './dto/activity.dto.js';

@Controller()
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  @Post('chores/:id/completions')
  complete(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: CreateCompletionDto,
  ): Promise<CompletionResultDto> {
    return this.activity.complete(auth, id, dto);
  }

  @Get('chores/:id/completions')
  listCompletions(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Query() query: CompletionPageQueryDto,
  ): Promise<CompletionPage> {
    return this.activity.listCompletions(auth, id, query.cursor, query.limit);
  }

  @Patch('completions/:id')
  updateCompletion(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateCompletionDto,
  ): Promise<CompletionDto> {
    return this.activity.updateCompletion(auth, id, dto);
  }

  @Delete('completions/:id')
  deleteCompletion(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<ChoreDto> {
    return this.activity.deleteCompletion(auth, id);
  }

  @Post('chores/:id/skip')
  @HttpCode(200)
  skip(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<ChoreDto> {
    return this.activity.skip(auth, id);
  }

  @Delete('chores/:id/skip')
  unskip(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<ChoreDto> {
    return this.activity.unskip(auth, id);
  }

  @Put('chores/:id/snooze')
  snooze(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: SnoozeDto,
  ): Promise<ChoreDto> {
    return this.activity.snooze(auth, id, dto.until);
  }

  @Delete('chores/:id/snooze')
  unsnooze(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<ChoreDto> {
    return this.activity.unsnooze(auth, id);
  }

  @Post('chores/:id/suggestion/accept')
  @HttpCode(200)
  acceptSuggestion(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<ChoreDto> {
    return this.activity.acceptSuggestion(auth, id);
  }

  @Post('chores/:id/suggestion/dismiss')
  @HttpCode(200)
  dismissSuggestion(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ChoreDto> {
    return this.activity.dismissSuggestion(auth, id);
  }
}
