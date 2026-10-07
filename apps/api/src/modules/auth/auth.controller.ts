import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import type { InviteInfoDto, MeDto, MemberDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { AppConfig } from '../../config/app-config.service.js';
import { AuthService } from './auth.service.js';
import {
  ChangePasswordDto,
  LoginDto,
  ResetPasswordDto,
  SignupDto,
  UpdateProfileDto,
} from './dto/auth.dto.js';
import { SESSION_LIFETIME_MS, SessionService } from './session.service.js';

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly config: AppConfig,
  ) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('auth/signup')
  async signup(@Body() dto: SignupDto, @Res({ passthrough: true }) res: Response): Promise<MeDto> {
    const token = await this.auth.signup(dto);
    return this.startSession(token, res);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('auth/login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response): Promise<MeDto> {
    const token = await this.auth.login(dto);
    return this.startSession(token, res);
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(
    @CurrentMember() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.sessions.end(auth.sessionId);
    res.clearCookie(this.config.sessionCookieName, this.cookieOptions());
  }

  @Get('auth/me')
  me(@CurrentMember() auth: AuthContext): Promise<MeDto> {
    return this.auth.me(auth);
  }

  @Patch('auth/me')
  updateProfile(
    @CurrentMember() auth: AuthContext,
    @Body() dto: UpdateProfileDto,
  ): Promise<MemberDto> {
    return this.auth.updateProfile(auth, dto.displayName);
  }

  // Guessing the current password is rate limited like guessing it at sign-in.
  @UseGuards(ThrottlerGuard)
  @Put('auth/password')
  @HttpCode(204)
  changePassword(
    @CurrentMember() auth: AuthContext,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    return this.auth.changePassword(auth, dto);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('auth/reset/:token')
  @HttpCode(204)
  resetPassword(@Param('token') token: string, @Body() dto: ResetPasswordDto): Promise<void> {
    return this.auth.resetPassword(token, dto.password);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Get('invites/:token')
  inviteInfo(@Param('token') token: string): Promise<InviteInfoDto> {
    return this.auth.inviteInfo(token);
  }

  private async startSession(token: string, res: Response): Promise<MeDto> {
    res.cookie(this.config.sessionCookieName, token, {
      ...this.cookieOptions(),
      maxAge: SESSION_LIFETIME_MS,
    });
    const auth = await this.sessions.resolve(token);
    // The session was created a moment ago, so this cannot be null.
    return this.auth.me(auth as AuthContext);
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      secure: this.config.isHttps,
      sameSite: 'lax' as const,
      path: '/',
    };
  }
}
