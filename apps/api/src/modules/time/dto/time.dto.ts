import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  LIMITS,
  type CreateTimeEntryBody,
  type StartTimerBody,
  type SplitTimeEntryBody,
  type StopTimerBody,
  type TimeEntryQuery,
  type UpdateTimeEntryBody,
} from '@chores/shared';
import { IsInstant } from '../../../common/validators/is-instant.js';
import { IsISODate } from '../../../common/validators/is-iso-date.js';

const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

export class StartTimerDto implements StartTimerBody {
  @IsString()
  @MaxLength(64)
  projectId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  stepId?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(LIMITS.timeEntryNote)
  note?: string | null;
}

export class StopTimerDto implements StopTimerBody {
  @IsOptional()
  @IsInstant()
  endedAt?: string;
}

export class CreateTimeEntryDto implements CreateTimeEntryBody {
  @IsString()
  @MaxLength(64)
  projectId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  stepId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  memberId?: string;

  @IsInstant()
  startedAt!: string;

  @IsInstant()
  endedAt!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(LIMITS.timeEntryNote)
  note?: string | null;
}

export class UpdateTimeEntryDto implements UpdateTimeEntryBody {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  projectId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  stepId?: string | null;

  @IsOptional()
  @IsInstant()
  startedAt?: string;

  @IsOptional()
  @IsInstant()
  endedAt?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(LIMITS.timeEntryNote)
  note?: string | null;
}

class SplitPartDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  stepId!: string | null;

  @IsInt()
  @Min(1)
  @Max(LIMITS.timeEntryHours * 60)
  minutes!: number;
}

export class SplitTimeEntryDto implements SplitTimeEntryBody {
  @IsArray()
  @ArrayMinSize(1, { message: 'Give at least one step some of the time' })
  @ArrayMaxSize(LIMITS.stepsPerProject)
  @ValidateNested({ each: true })
  @Type(() => SplitPartDto)
  parts!: SplitPartDto[];
}

export class TimeEntryQueryDto implements TimeEntryQuery {
  @IsISODate()
  from!: string;

  @IsISODate()
  to!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  projectId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  memberId?: string;
}
