import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { StartTimerDto as StartTimerResult, TimeEntryDto, TimersDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import {
  CreateTimeEntryDto,
  SplitTimeEntryDto,
  StartTimerDto,
  StopTimerDto,
  TimeEntryQueryDto,
  UpdateTimeEntryDto,
} from './dto/time.dto.js';
import { TimeService } from './time.service.js';

@Controller()
export class TimeController {
  constructor(private readonly time: TimeService) {}

  // -- Timers ---------------------------------------------------------------

  /** Everyone's running timers, with the server's time to count up from. */
  @Get('timers')
  running(@CurrentMember() auth: AuthContext): Promise<TimersDto> {
    return this.time.running(auth);
  }

  /** Starts the caller's timer, stopping theirs if one is running. */
  @Post('timers')
  start(@CurrentMember() auth: AuthContext, @Body() dto: StartTimerDto): Promise<StartTimerResult> {
    return this.time.start(auth, dto);
  }

  @Post('timers/stop')
  @HttpCode(200)
  stop(@CurrentMember() auth: AuthContext, @Body() dto: StopTimerDto): Promise<TimeEntryDto> {
    return this.time.stop(auth, dto);
  }

  // -- Time entries ---------------------------------------------------------

  @Get('time-entries')
  list(
    @CurrentMember() auth: AuthContext,
    @Query() query: TimeEntryQueryDto,
  ): Promise<TimeEntryDto[]> {
    return this.time.list(auth, query);
  }

  @Post('time-entries')
  create(
    @CurrentMember() auth: AuthContext,
    @Body() dto: CreateTimeEntryDto,
  ): Promise<TimeEntryDto> {
    return this.time.create(auth, dto);
  }

  @Patch('time-entries/:id')
  update(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateTimeEntryDto,
  ): Promise<TimeEntryDto> {
    return this.time.update(auth, id, dto);
  }

  /** Shares a finished entry's time between the project's steps. */
  @Post('time-entries/:id/split')
  split(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: SplitTimeEntryDto,
  ): Promise<TimeEntryDto[]> {
    return this.time.split(auth, id, dto);
  }

  @Delete('time-entries/:id')
  @HttpCode(204)
  remove(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.time.remove(auth, id);
  }
}
