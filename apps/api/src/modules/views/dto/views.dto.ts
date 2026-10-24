import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  CALENDAR_TIMEFRAMES,
  FREQUENCY_CLASSES,
  REPORT_SOURCES,
  type CalendarFilters,
  type CalendarQuery,
  type CalendarTimeframe,
  type FrequencyClass,
  type ReportSource,
} from '@chores/shared';
import { IsISODate } from '../../../common/validators/is-iso-date.js';

/** Query strings carry lists as comma-separated values. */
const toList = ({ value }: { value: unknown }) => {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return value;
  return value === '' ? [] : value.split(',').map((part) => part.trim());
};
const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' || value === true ? true : value === 'false' || value === false ? false : value;
const toNumberOrNull = ({ value }: { value: unknown }) =>
  value === '' || value === null || value === 'null'
    ? null
    : typeof value === 'string'
      ? Number(value)
      : value;

class CalendarFilterFields implements Partial<CalendarFilters> {
  /** Chores, project steps, or both. */
  @IsOptional()
  @IsIn(REPORT_SOURCES)
  source?: ReportSource;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  whose?: string;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  showCompleted?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  showProjected?: boolean;

  @IsOptional()
  @Transform(toList)
  @IsArray()
  @IsIn(FREQUENCY_CLASSES, { each: true })
  hideFrequencies?: FrequencyClass[];

  @IsOptional()
  @IsIn(CALENDAR_TIMEFRAMES)
  timeframe?: CalendarTimeframe;

  @IsOptional()
  @Transform(toList)
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  areaIds?: string[];

  @IsOptional()
  @Transform(toList)
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  tagIds?: string[];

  @IsOptional()
  @Transform(toList)
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  projectIds?: string[];

  @IsOptional()
  @Transform(toNumberOrNull)
  @IsInt()
  @Min(0)
  @Max(24 * 60)
  minMinutes?: number | null;
}

export class CalendarQueryDto extends CalendarFilterFields implements CalendarQuery {
  @IsISODate()
  from!: string;

  @IsISODate()
  to!: string;
}

/** The saved filters. Every field is optional, and missing ones take the default. */
export class CalendarFilterDto extends CalendarFilterFields {}

export class DueSoonQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(90)
  days?: number;
}
