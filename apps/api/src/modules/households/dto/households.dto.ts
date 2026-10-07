import { Transform, Type } from 'class-transformer';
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
  ValidateNested,
} from 'class-validator';
import {
  MEMBER_ROLES,
  type CreateAwayPeriodBody,
  type CreateMemberBody,
  type MemberRole,
  type TargetSplitBody,
  type UpdateHouseholdBody,
  type UpdateMemberBody,
} from '@chores/shared';
import { IsISODate } from '../../../common/validators/is-iso-date.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class UpdateHouseholdDto implements UpdateHouseholdBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}

export class CreateMemberDto implements CreateMemberBody {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  displayName!: string;
}

export class UpdateMemberDto implements UpdateMemberBody {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  displayName?: string;

  @IsOptional()
  @IsIn(MEMBER_ROLES)
  role?: MemberRole;

  /** True reactivates a deactivated member. Use DELETE to deactivate. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class TargetShareDto {
  @IsString()
  @MaxLength(64)
  memberId!: string;

  @IsInt()
  @Min(0)
  @Max(100)
  targetSharePct!: number;
}

export class TargetSplitDto implements TargetSplitBody {
  @IsArray()
  @ArrayMinSize(0)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TargetShareDto)
  shares!: TargetShareDto[];
}

export class CreateAwayPeriodDto implements CreateAwayPeriodBody {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  memberId?: string;

  @IsISODate()
  startsOn!: string;

  @IsISODate()
  endsOn!: string;
}
