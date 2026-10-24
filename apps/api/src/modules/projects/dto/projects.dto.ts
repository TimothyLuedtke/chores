import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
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
  PROJECT_STATUSES,
  type CopyProjectBody,
  type CreateProjectBody,
  type CreateProjectNoteBody,
  type CreateProjectSupplyBody,
  type ProjectRelatedBody,
  type ProjectSearchQuery,
  type ProjectStatus,
  type ProjectStepEdit,
  type ProjectStepInput,
  type ProjectStepOrderBody,
  type ProjectSupplyInput,
  type UpdateProjectBody,
  type UpdateProjectNoteBody,
  type UpdateProjectStepBody,
  type UpdateProjectSupplyBody,
} from '@chores/shared';
import { IsISODate } from '../../../common/validators/is-iso-date.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** A step can be long: a weekend, say. Over 1,600 hours is a typing slip. */
const MAX_STEP_MINUTES = 100_000;
/** A million in cents. */
const MAX_COST_CENTS = 100_000_000;

export class ProjectStepInputDto implements ProjectStepInput {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name for the step' })
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(LIMITS.projectText)
  notes?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_STEP_MINUTES)
  estimatedMinutes?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  areaId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  tagIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  memberIds?: string[];

  @IsOptional()
  @IsISODate()
  plannedOn?: string | null;
}

export class ProjectSupplyInputDto implements ProjectSupplyInput {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter what is needed' })
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(40)
  quantity?: string | null;

  /** A store's name or a link, so a link of some length. */
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  store?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_COST_CENTS)
  costCents?: number | null;
}

/** The fields a project is made with and changed by. */
class ProjectFieldsDto {
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(LIMITS.projectText)
  notes?: string | null;

  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: ProjectStatus;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  areaId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  tagIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  memberIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  parentProjectId?: string | null;

  @IsOptional()
  @IsISODate()
  startedOn?: string | null;

  @IsOptional()
  @IsISODate()
  finishedOn?: string | null;

  @IsOptional()
  @IsISODate()
  targetOn?: string | null;
}

export class CreateProjectDto extends ProjectFieldsDto implements CreateProjectBody {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(LIMITS.stepsPerProject)
  @ValidateNested({ each: true })
  @Type(() => ProjectStepInputDto)
  steps?: ProjectStepInputDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(LIMITS.suppliesPerProject)
  @ValidateNested({ each: true })
  @Type(() => ProjectSupplyInputDto)
  supplies?: ProjectSupplyInputDto[];
}

export class ProjectStepEditDto implements ProjectStepEdit {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  id?: string;

  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name for the step' })
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_STEP_MINUTES)
  estimatedMinutes?: number | null;

  @IsOptional()
  @IsISODate()
  plannedOn?: string | null;
}

export class UpdateProjectDto extends ProjectFieldsDto implements UpdateProjectBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsBoolean()
  archived?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(LIMITS.stepsPerProject)
  @ValidateNested({ each: true })
  @Type(() => ProjectStepEditDto)
  steps?: ProjectStepEditDto[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(LIMITS.stepsPerProject)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  removeStepIds?: string[];
}

export class CopyProjectDto implements CopyProjectBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsISODate()
  startOn?: string | null;

  @IsOptional()
  @IsBoolean()
  includeParts?: boolean;

  @IsOptional()
  @IsBoolean()
  asTemplate?: boolean;
}

export class ProjectSearchQueryDto implements ProjectSearchQuery {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Search for at least two letters' })
  @MaxLength(100)
  q!: string;
}

export class ProjectRelatedDto implements ProjectRelatedBody {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(LIMITS.relatedProjects)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  projectIds!: string[];
}

export class UpdateProjectStepDto implements UpdateProjectStepBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name for the step' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(LIMITS.projectText)
  notes?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_STEP_MINUTES)
  estimatedMinutes?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  areaId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  tagIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  memberIds?: string[];

  @IsOptional()
  @IsISODate()
  plannedOn?: string | null;

  @IsOptional()
  @IsBoolean()
  done?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  subProjectId?: string | null;
}

export class ProjectStepOrderDto implements ProjectStepOrderBody {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(LIMITS.stepsPerProject)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  stepIds!: string[];
}

export class CreateProjectSupplyDto
  extends ProjectSupplyInputDto
  implements CreateProjectSupplyBody
{
  @IsOptional()
  @IsString()
  @MaxLength(64)
  stepId?: string | null;
}

export class UpdateProjectSupplyDto implements UpdateProjectSupplyBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter what is needed' })
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(40)
  quantity?: string | null;

  /** A store's name or a link, so a link of some length. */
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  store?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_COST_CENTS)
  costCents?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  stepId?: string | null;

  @IsOptional()
  @IsBoolean()
  have?: boolean;
}

export class CreateProjectNoteDto implements CreateProjectNoteBody {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Write something first' })
  @MaxLength(LIMITS.projectText)
  text!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  stepId?: string | null;
}

export class UpdateProjectNoteDto implements UpdateProjectNoteBody {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Write something first' })
  @MaxLength(LIMITS.projectText)
  text!: string;
}
