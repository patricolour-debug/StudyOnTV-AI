import type { FamilyRole } from '../types/family';

/** Client-side affordance only; the backend remains authoritative. */
export function canManageDevices(role: FamilyRole | null | undefined): boolean {
  return role === 'owner' || role === 'parent';
}

export function roleLabel(role: FamilyRole): string {
  switch (role) {
    case 'owner':
      return '家庭创建者';
    case 'parent':
      return '家长';
    case 'viewer':
      return '查看者';
    default:
      return role;
  }
}
