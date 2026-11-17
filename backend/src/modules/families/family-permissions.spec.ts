import { describe, expect, it } from 'vitest';
import type { FamilyMemberRole } from '../../generated/prisma/enums.js';
import {
  FAMILY_PERMISSIONS,
  hasFamilyPermission,
  isFamilyPermission,
  type FamilyPermission,
} from './family-permissions.js';

describe('family permissions', () => {
  it('gives owner every defined permission', () => {
    for (const permission of FAMILY_PERMISSIONS) {
      expect(hasFamilyPermission('owner', permission)).toBe(true);
    }
  });

  it('allows parent to read and manage content only', () => {
    expect(hasFamilyPermission('parent', 'family:read')).toBe(true);
    expect(hasFamilyPermission('parent', 'family:manage_content')).toBe(true);
    expect(hasFamilyPermission('parent', 'family:manage_members')).toBe(false);
    expect(hasFamilyPermission('parent', 'family:manage_settings')).toBe(false);
  });

  it('allows viewer to read only', () => {
    expect(hasFamilyPermission('viewer', 'family:read')).toBe(true);
    expect(hasFamilyPermission('viewer', 'family:manage_content')).toBe(false);
    expect(hasFamilyPermission('viewer', 'family:manage_members')).toBe(false);
    expect(hasFamilyPermission('viewer', 'family:manage_settings')).toBe(false);
  });

  it('recognizes only declared permissions', () => {
    for (const permission of FAMILY_PERMISSIONS) {
      expect(isFamilyPermission(permission)).toBe(true);
    }
    expect(isFamilyPermission(undefined)).toBe(false);
    expect(isFamilyPermission('family:unknown')).toBe(false);
  });

  it('rejects unknown roles and permissions', () => {
    expect(
      hasFamilyPermission('unknown-role' as FamilyMemberRole, 'family:read'),
    ).toBe(false);
    expect(
      hasFamilyPermission('owner', 'family:unknown' as FamilyPermission),
    ).toBe(false);
  });
});
