import { Body, Controller, Delete, Get, HttpCode, Patch, Post, Req, Res } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import type { Request, Response } from 'express';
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

/** Reads one query parameter as a short string, or nothing. */
function queryText(value: unknown, maxLength: number): string | undefined {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength
    ? value
    : undefined;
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
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    // Google decides what it adds to this address, and adds to it over time.
    // Only these three parameters are read, and the rest are ignored.
    const outcome = await this.google.handleCallback(auth, {
      code: queryText(req.query.code, 2000),
      state: queryText(req.query.state, 500),
      error: queryText(req.query.error, 200),
    });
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
