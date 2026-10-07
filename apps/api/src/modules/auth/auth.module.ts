import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { SessionService } from './session.service.js';

/**
 * Sign-up, sign-in, sessions, and password changes. Global because the
 * session guard and the live gateway both resolve sessions.
 */
@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, SessionService],
  exports: [SessionService],
})
export class AuthModule {}
