import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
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
  ValidateNested,
} from 'class-validator';
import {
  LIMITS,
  ASSIGNMENT_KINDS,
  CHORE_SORTS,
  CHORE_STATUSES,
  INTERVAL_UNITS,
  RECURRENCE_BASES,
  REPEAT_KINDS,
  ROTATION_RULES,
  type AssignmentKind,
  type ChoreListQuery,
  type ChoreSort,
  type ChoreStatus,
  type CreateChoreBody,
  type CreateSubtaskBody,
  type IntervalUnit,
  type RecurrenceBasis,
  type RepeatKind,
  type RotationBody,
  type RotationRule,
  type SubtaskOrderBody,
  type UpdateChoreBody,
  type UpdateSubtaskBody,
} from '@chores/shared';
import { IsISODate } from '../../../common/validators/is-iso-date.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};
const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' || value === true ? true : value === 'false' || value === false ? false : value;

const MAX_MINUTES = 24 * 60;

export class SubtaskInputDto implements CreateSubtaskBody {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name for the subtask' })
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MINUTES)
  estimatedMinutes?: number | null;
}

export class UpdateSubtaskDto implements UpdateSubtaskBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name for the subtask' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MINUTES)
  estimatedMinutes?: number | null;
}

export class SubtaskOrderDto implements SubtaskOrderBody {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  subtaskIds!: string[];
}

/** Every chore field. Which are required depends on the kind, checked in the service. */
class ChoreFieldsDto {
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(5000)
  notes?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MINUTES)
  estimatedMinutes?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  areaId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  projectId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  tagIds?: string[];

  @IsOptional()
  @IsBoolean()
  onCalendar?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  intervalCount?: number | null;

  @IsOptional()
  @IsIn(INTERVAL_UNITS)
  intervalUnit?: IntervalUnit | null;

  @IsOptional()
  @IsIn(RECURRENCE_BASES)
  recurrenceBasis?: RecurrenceBasis | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays?: number[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  dayOfMonth?: number | null;

  @IsOptional()
  @IsIn([1, 2, 3, 4, -1], { message: 'nthWeek must be 1 to 4, or -1 for the last' })
  nthWeek?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(7)
  nthWeekday?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(12)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(12, { each: true })
  months?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  ownerMemberId?: string | null;

  @IsOptional()
  @IsIn(ROTATION_RULES)
  rotationRule?: RotationRule | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  rotationMemberIds?: string[];
}

export class CreateChoreDto extends ChoreFieldsDto implements CreateChoreBody {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(120)
  name!: string;

  @IsISODate()
  startDate!: string;

  @IsIn(REPEAT_KINDS)
  repeatKind!: RepeatKind;

  @IsIn(ASSIGNMENT_KINDS)
  assignmentKind!: AssignmentKind;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(LIMITS.subtasksPerChore)
  @ValidateNested({ each: true })
  @Type(() => SubtaskInputDto)
  subtasks?: SubtaskInputDto[];
}

export class UpdateChoreDto extends ChoreFieldsDto implements UpdateChoreBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsISODate()
  startDate?: string;

  @IsOptional()
  @IsIn(REPEAT_KINDS)
  repeatKind?: RepeatKind;

  @IsOptional()
  @IsIn(ASSIGNMENT_KINDS)
  assignmentKind?: AssignmentKind;

  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

export class RotationDto implements RotationBody {
  @IsArray()
  @ArrayMinSize(1, { message: 'Pick at least one member' })
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  memberIds!: string[];

  @IsIn(ROTATION_RULES)
  rule!: RotationRule;
}

export class ChoreListQueryDto implements ChoreListQuery {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  assignee?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  areaId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  tagId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  projectId?: string;

  @IsOptional()
  @IsIn(CHORE_STATUSES)
  status?: ChoreStatus;

  @IsOptional()
  @IsIn(REPEAT_KINDS)
  repeatKind?: RepeatKind;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  archived?: boolean;

  @IsOptional()
  @IsIn(CHORE_SORTS)
  sort?: ChoreSort;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';
}
