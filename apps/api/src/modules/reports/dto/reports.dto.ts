import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  REPORT_GROUPS,
  REPORT_SOURCES,
  type ReportGroup,
  type ReportQuery,
  type ReportSource,
} from '@chores/shared';
import { IsISODate } from '../../../common/validators/is-iso-date.js';

/** A list in a query string arrives as "a,b,c". */
const toList = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.split(',').filter(Boolean) : value;

export class RangeQueryDto {
  @IsISODate()
  from!: string;

  @IsISODate()
  to!: string;
}

/** What a report can be narrowed to. Unknown IDs simply match nothing. */
class FilterQueryDto extends RangeQueryDto {
  @IsOptional()
  @IsIn(REPORT_SOURCES)
  source?: ReportSource;

  @IsOptional()
  @Transform(toList)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  areas?: string[];

  @IsOptional()
  @Transform(toList)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  tags?: string[];

  @IsOptional()
  @Transform(toList)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  projects?: string[];
}

export class HistoryQueryDto extends FilterQueryDto implements ReportQuery {
  @IsOptional()
  @IsIn(REPORT_GROUPS)
  groupBy?: ReportGroup;

  @IsOptional()
  @Transform(toList)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  members?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(7)
  weekStart?: number;
}

export class SplitQueryDto extends FilterQueryDto {}

export class WorkloadQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([7, 30], { message: 'days must be 7 or 30' })
  days?: number;
}
