import { Type } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';
import { REPORT_GROUPS, type ReportGroup } from '@chores/shared';
import { IsISODate } from '../../../common/validators/is-iso-date.js';

export class RangeQueryDto {
  @IsISODate()
  from!: string;

  @IsISODate()
  to!: string;
}

export class HistoryQueryDto extends RangeQueryDto {
  @IsOptional()
  @IsIn(REPORT_GROUPS)
  groupBy?: ReportGroup;
}

export class WorkloadQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([7, 30], { message: 'days must be 7 or 30' })
  days?: number;
}
