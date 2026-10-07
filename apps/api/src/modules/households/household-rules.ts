import { LIMITS } from '@chores/shared';
import { conflict } from '../../common/errors.js';
import type { Tx } from '../../prisma/prisma.service.js';

/**
 * Makes changes to a household's members wait for each other. Two admins
 * removing each other at the same moment would otherwise both pass the
 * "is there another admin" check and leave the household with none.
 */
export async function lockHousehold(tx: Tx, householdId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Household" WHERE id = ${householdId} FOR UPDATE`;
}

/** Refuses a new member once the household is full. Call with the household locked. */
export async function assertRoomForMember(tx: Tx, householdId: string): Promise<void> {
  const active = await tx.member.count({ where: { householdId, isActive: true } });
  if (active >= LIMITS.members) {
    throw conflict(`A household can have ${LIMITS.members} members.`);
  }
}
