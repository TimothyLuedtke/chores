import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import type {
  AwayPeriodDto,
  HouseholdDto,
  HouseholdInviteDto,
  IssuedLinkDto,
  MemberDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { AppOwner, Roles } from '../../common/decorators/roles.decorator.js';
import {
  CreateAwayPeriodDto,
  CreateMemberDto,
  TargetSplitDto,
  UpdateHouseholdDto,
  UpdateMemberDto,
} from './dto/households.dto.js';
import { HouseholdsService } from './households.service.js';

@Controller()
export class HouseholdsController {
  constructor(private readonly households: HouseholdsService) {}

  @Get('household')
  getHousehold(@CurrentMember() auth: AuthContext): Promise<HouseholdDto> {
    return this.households.getHousehold(auth.householdId);
  }

  @Roles('ADMIN')
  @Patch('household')
  updateHousehold(
    @CurrentMember() auth: AuthContext,
    @Body() dto: UpdateHouseholdDto,
  ): Promise<HouseholdDto> {
    return this.households.updateHousehold(auth.householdId, dto);
  }

  @Roles('ADMIN')
  @Put('household/target-split')
  setTargetSplit(
    @CurrentMember() auth: AuthContext,
    @Body() dto: TargetSplitDto,
  ): Promise<MemberDto[]> {
    return this.households.setTargetSplit(auth.householdId, dto);
  }

  @Roles('ADMIN')
  @Get('household/invite')
  getInvite(@CurrentMember() auth: AuthContext): Promise<HouseholdInviteDto> {
    return this.households.getInvite(auth);
  }

  @Roles('ADMIN')
  @Post('household/invite/reset')
  @HttpCode(200)
  resetInvite(@CurrentMember() auth: AuthContext): Promise<HouseholdInviteDto> {
    return this.households.resetInvite(auth);
  }

  @AppOwner()
  @Post('admin/signup-invites')
  createSignupInvite(): Promise<IssuedLinkDto> {
    return this.households.createSignupInvite();
  }

  @Get('members')
  listMembers(@CurrentMember() auth: AuthContext): Promise<MemberDto[]> {
    return this.households.listMembers(auth.householdId);
  }

  @Roles('ADMIN')
  @Post('members')
  createMember(@CurrentMember() auth: AuthContext, @Body() dto: CreateMemberDto): Promise<MemberDto> {
    return this.households.createNameOnlyMember(auth.householdId, dto.displayName);
  }

  @Roles('ADMIN')
  @Patch('members/:id')
  updateMember(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateMemberDto,
  ): Promise<MemberDto> {
    return this.households.updateMember(auth.householdId, id, dto);
  }

  @Roles('ADMIN')
  @Delete('members/:id')
  @HttpCode(204)
  deactivateMember(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.households.deactivateMember(auth.householdId, id);
  }

  @Roles('ADMIN')
  @Post('members/:id/password-reset')
  createPasswordReset(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<IssuedLinkDto> {
    return this.households.createPasswordReset(auth, id);
  }

  @Get('away-periods')
  listAwayPeriods(@CurrentMember() auth: AuthContext): Promise<AwayPeriodDto[]> {
    return this.households.listAwayPeriods(auth.householdId);
  }

  @Post('away-periods')
  createAwayPeriod(
    @CurrentMember() auth: AuthContext,
    @Body() dto: CreateAwayPeriodDto,
  ): Promise<AwayPeriodDto> {
    return this.households.createAwayPeriod(auth, dto);
  }

  @Delete('away-periods/:id')
  @HttpCode(204)
  deleteAwayPeriod(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.households.deleteAwayPeriod(auth, id);
  }
}
