import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  INTERVAL_UNITS,
  type CadencePresetBody,
  type ImportStarterChoresBody,
  type IntervalUnit,
  type NameBody,
  type UpdateAreaBody,
  type UpdateProjectBody,
} from '@chores/shared';
import { IsISODate } from '../../../common/validators/is-iso-date.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class NameDto implements NameBody {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  name!: string;
}

export class UpdateAreaDto implements UpdateAreaBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;
}

export class CadencePresetDto implements CadencePresetBody {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  name!: string;

  @IsInt()
  @Min(1)
  @Max(999)
  intervalCount!: number;

  @IsIn(INTERVAL_UNITS)
  intervalUnit!: IntervalUnit;
}

export class UpdateCadencePresetDto implements Partial<CadencePresetBody> {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  intervalCount?: number;

  @IsOptional()
  @IsIn(INTERVAL_UNITS)
  intervalUnit?: IntervalUnit;
}

export class UpdateProjectDto implements UpdateProjectBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

export class ImportStarterChoresDto implements ImportStarterChoresBody {
  @IsArray()
  @ArrayMinSize(1, { message: 'Pick at least one chore' })
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  keys!: string[];

  @IsOptional()
  @IsISODate()
  startDate?: string;
}
