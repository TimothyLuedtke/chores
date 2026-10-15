import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import {
  LIMITS,
  type AssistantRequestBody,
  type AssistantResultDto,
  type AssistantStatusDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { AssistantService } from './assistant.service.js';

class AssistantRequestDto implements AssistantRequestBody {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Say or type what to add or change' })
  @MaxLength(LIMITS.assistantText, { message: 'That is too long. Try a few chores at a time' })
  text!: string;
}

@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get()
  status(): AssistantStatusDto {
    return this.assistant.status();
  }

  /** Reads the words and returns proposed changes. Saves nothing. */
  @Post('proposals')
  @HttpCode(200)
  propose(
    @CurrentMember() auth: AuthContext,
    @Body() dto: AssistantRequestDto,
  ): Promise<AssistantResultDto> {
    return this.assistant.propose(auth, dto.text);
  }
}
