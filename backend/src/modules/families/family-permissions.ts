import type { FamilyMemberRole } from '../../generated/prisma/enums.js';

export const FAMILY_PERMISSIONS = [
  'family:read',
  'family:manage_content',
  'family:manage_members',
  'family:manage_settings',
] as const;

export type FamilyPermission = (typeof FAMILY_PERMISSIONS)[number];

/**
 * Central permission baseline. Controllers and guards must not re-implement
 * role checks; call hasFamilyPermission() instead.
 */
const FAMILY_ROLE_PERMISSIONS: Readonly<
  Record<FamilyMemberRole, ReadonlySet<FamilyPermission>>
> = {
  owner: new Set(FAMILY_PERMISSIONS),
  parent: new Set(['family:read', 'family:manage_content']),
  viewer: new Set(['family:read']),
};

export function hasFamilyPermission(
  role: FamilyMemberRole,
  permission: FamilyPermission,
): boolean {
  const permissions = FAMILY_ROLE_PERMISSIONS[role];
  return permissions ? permissions.has(permission) : false;
}

export function isFamilyPermission(value: unknown): value is FamilyPermission {
  return (
    typeof value === 'string' &&
    (FAMILY_PERMISSIONS as readonly string[]).includes(value)
  );
}
