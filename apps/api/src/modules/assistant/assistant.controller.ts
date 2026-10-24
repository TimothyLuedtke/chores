import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  ASSISTANT_SCOPES,
  LIMITS,
  type AssistantDraftInput,
  type AssistantScope,
  type AssistantMessageInput,
  type AssistantReplyDto,
  type AssistantRequestBody,
  type AssistantStatusDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { AssistantService } from './assistant.service.js';

class AssistantMessageDto implements AssistantMessageInput {
  @IsIn(['user', 'assistant'])
  role!: 'user' | 'assistant';

  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(LIMITS.assistantText, { message: 'That is too long. Try a few chores at a time' })
  text!: string;
}

class AssistantRequestDto implements AssistantRequestBody {
  @IsArray()
  @ArrayMinSize(1, { message: 'Say or type what to add or change' })
  @ArrayMaxSize(LIMITS.assistantMessages)
  @ValidateNested({ each: true })
  @Type(() => AssistantMessageDto)
  messages!: AssistantMessageDto[];

  // Shown to the model as context only, and read field by field by the service.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(LIMITS.assistantDrafts)
  @IsObject({ each: true })
  drafts?: AssistantDraftInput[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  focusChoreId?: string | null;

  @IsOptional()
  @IsIn(ASSISTANT_SCOPES)
  scope?: AssistantScope;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  focusProjectId?: string | null;
}

@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get()
  status(): AssistantStatusDto {
    return this.assistant.status();
  }

  /** Answers the last message of a conversation with a reply and proposed changes. Saves nothing. */
  @Post('messages')
  @HttpCode(200)
  reply(
    @CurrentMember() auth: AuthContext,
    @Body() dto: AssistantRequestDto,
  ): Promise<AssistantReplyDto> {
    return this.assistant.reply(auth, dto);
  }
}
