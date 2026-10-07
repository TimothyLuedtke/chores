import type { AwayPeriodDto, HouseholdDto, MemberDto } from '@chores/shared';
import { dateToISO } from '../../common/dates.js';
import type { AwayPeriod, Household, Member } from '../../generated/prisma/client.js';

export function toHouseholdDto(
  household: Pick<Household, 'id' | 'name' | 'timezone'>,
): HouseholdDto {
  return { id: household.id, name: household.name, timezone: household.timezone };
}

export function toMemberDto(member: Member): MemberDto {
  return {
    id: member.id,
    displayName: member.displayName,
    role: member.role,
    targetSharePct: member.targetSharePct,
    isActive: member.isActive,
    hasLogin: member.userId !== null,
  };
}

export function toAwayPeriodDto(period: AwayPeriod): AwayPeriodDto {
  return {
    id: period.id,
    memberId: period.memberId,
    startsOn: dateToISO(period.startsOn),
    endsOn: dateToISO(period.endsOn),
  };
}
