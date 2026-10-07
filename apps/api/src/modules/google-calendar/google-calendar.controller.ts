import { Body, Controller, Delete, Get, HttpCode, Patch, Post, Query, Res } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import type { GoogleConnectionDto, UpdateGoogleConnectionBody } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { AppConfig } from '../../config/app-config.service.js';
import { GoogleCalendarService } from './google-calendar.service.js';

class UpdateGoogleConnectionDto implements UpdateGoogleConnectionBody {
  @IsOptional()
  @IsBoolean()
  summaryEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  eventsEnabled?: boolean;
}

class CallbackQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  error?: string;

  // Google adds these to the redirect. They are accepted and ignored.
  @IsOptional()
  @IsString()
  scope?: string;

  @IsOptional()
  @IsString()
  authuser?: string;

  @IsOptional()
  @IsString()
  prompt?: string;

  @IsOptional()
  @IsString()
  hd?: string;

  @IsOptional()
  @IsString()
  iss?: string;
}

@Controller('google')
export class GoogleCalendarController {
  constructor(
    private readonly google: GoogleCalendarService,
    private readonly config: AppConfig,
  ) {}

  /** Sends the member to Google's consent screen. */
  @Get('connect')
  async connect(@CurrentMember() auth: AuthContext, @Res() res: Response): Promise<void> {
    res.redirect(await this.google.connectUrl(auth));
  }

  /** Google returns here. Stores the connection and sends the member back to settings. */
  @Get('callback')
  async callback(
    @CurrentMember() auth: AuthContext,
    @Query() query: CallbackQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const outcome = await this.google.handleCallback(auth, query);
    res.redirect(`${this.config.appUrl}/settings?google=${outcome}`);
  }

  @Get('connection')
  getConnection(@CurrentMember() auth: AuthContext): Promise<GoogleConnectionDto> {
    return this.google.getConnection(auth);
  }

  @Patch('connection')
  updateConnection(
    @CurrentMember() auth: AuthContext,
    @Body() dto: UpdateGoogleConnectionDto,
  ): Promise<GoogleConnectionDto> {
    return this.google.updateConnection(auth, dto);
  }

  @Post('sync')
  @HttpCode(200)
  syncNow(@CurrentMember() auth: AuthContext): Promise<GoogleConnectionDto> {
    return this.google.syncNow(auth);
  }

  @Delete('connection')
  @HttpCode(204)
  disconnect(@CurrentMember() auth: AuthContext): Promise<void> {
    return this.google.disconnect(auth);
  }
}
