import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import type { CreateCompletionBody, SnoozeBody, UpdateCompletionBody } from '@chores/shared';
import { IsISODate } from '../../../common/validators/is-iso-date.js';

const MAX_MINUTES = 24 * 60;

export class CreateCompletionDto implements CreateCompletionBody {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Say who did it' })
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  doneBy?: string[];

  @IsOptional()
  @IsISODate()
  doneOn?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MINUTES)
  actualMinutes?: number | null;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsISODate()
  occurrenceDueOn?: string | null;
}

export class UpdateCompletionDto implements UpdateCompletionBody {
  @IsOptional()
  @IsISODate()
  doneOn?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MINUTES)
  actualMinutes?: number | null;
}

export class SnoozeDto implements SnoozeBody {
  @IsISODate()
  until!: string;
}

export class CompletionPageQueryDto {
  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
