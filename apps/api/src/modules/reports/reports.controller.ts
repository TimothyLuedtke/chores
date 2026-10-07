import { Controller, Get, Query } from '@nestjs/common';
import type { HistoryReportDto, SplitReportDto, WorkloadReportDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { HistoryQueryDto, RangeQueryDto, WorkloadQueryDto } from './dto/reports.dto.js';
import { ReportsService } from './reports.service.js';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('history')
  history(
    @CurrentMember() auth: AuthContext,
    @Query() query: HistoryQueryDto,
  ): Promise<HistoryReportDto> {
    return this.reports.history(auth, query.from, query.to, query.groupBy);
  }

  @Get('workload')
  workload(
    @CurrentMember() auth: AuthContext,
    @Query() query: WorkloadQueryDto,
  ): Promise<WorkloadReportDto> {
    return this.reports.workload(auth, query.days);
  }

  @Get('split')
  split(
    @CurrentMember() auth: AuthContext,
    @Query() query: RangeQueryDto,
  ): Promise<SplitReportDto> {
    return this.reports.split(auth, query.from, query.to);
  }
}
