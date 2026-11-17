import { SetMetadata } from '@nestjs/common';
import type { FamilyPermission } from './family-permissions.js';

export const FAMILY_PERMISSION_METADATA = 'family_permission';
export const FAMILY_ACCESS_OPTIONAL_METADATA = 'family_access_optional';

/** Declares the permission required for a route guarded by FamilyAccessGuard. */
export function RequireFamilyPermission(
  permission: FamilyPermission,
): ReturnType<typeof SetMetadata> {
  return SetMetadata(FAMILY_PERMISSION_METADATA, permission);
}

/**
 * Allows a route to omit a target family (for example GET /families/current
 * without family_id). The service must still only return the user's own data.
 */
export function FamilyAccessOptional(): ReturnType<typeof SetMetadata> {
  return SetMetadata(FAMILY_ACCESS_OPTIONAL_METADATA, true);
}
