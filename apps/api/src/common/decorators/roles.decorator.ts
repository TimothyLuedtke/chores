import { SetMetadata } from '@nestjs/common';
import type { MemberRole } from '@chores/shared';

export const ROLES = 'roles';
export const APP_OWNER = 'appOwner';

/** Restricts a route to members with one of these roles. */
export const Roles = (...roles: MemberRole[]) => SetMetadata(ROLES, roles);

/** Restricts a route to the app owner. */
export const AppOwner = () => SetMetadata(APP_OWNER, true);
