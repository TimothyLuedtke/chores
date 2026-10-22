import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  FEEDBACK_KINDS,
  FEEDBACK_STATUSES,
  LIMITS,
  type CreateFeedbackBody,
  type FeedbackContextBody,
  type FeedbackError,
  type FeedbackKind,
  type FeedbackStatus,
  type FeedbackVisit,
  type UpdateFeedbackBody,
} from '@chores/shared';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' || value === true ? true : value === 'false' || value === false ? false : value;

class FeedbackVisitDto implements FeedbackVisit {
  @IsDateString()
  at!: string;

  @IsString()
  @MaxLength(300)
  path!: string;

  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(200)
  title!: string | null;
}

class FeedbackErrorDto implements FeedbackError {
  @IsDateString()
  at!: string;

  @IsString()
  @MaxLength(300)
  path!: string;

  @IsString()
  @MaxLength(500)
  message!: string;
}

class FeedbackContextInputDto implements FeedbackContextBody {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(LIMITS.feedbackTrail)
  @ValidateNested({ each: true })
  @Type(() => FeedbackVisitDto)
  visits?: FeedbackVisitDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(LIMITS.feedbackTrail)
  @ValidateNested({ each: true })
  @Type(() => FeedbackErrorDto)
  errors?: FeedbackErrorDto[];

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(40)
  screen?: string | null;
}

export class CreateFeedbackDto implements CreateFeedbackBody {
  @IsIn(FEEDBACK_KINDS)
  kind!: FeedbackKind;

  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Write a few words about it' })
  @MaxLength(LIMITS.feedbackText)
  text!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => FeedbackContextInputDto)
  context?: FeedbackContextInputDto;
}

export class UpdateFeedbackDto implements UpdateFeedbackBody {
  @IsOptional()
  @IsIn(FEEDBACK_STATUSES)
  status?: FeedbackStatus;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(LIMITS.feedbackText)
  reply?: string | null;
}

export class FeedbackListQueryDto {
  /** The app's owner only: every household's feedback, not just their own. */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  everyone?: boolean;
}
