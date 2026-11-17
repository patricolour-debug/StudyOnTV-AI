import type { RequestWithAuth } from '../../auth/interfaces/request-with-auth.interface.js';
import type { FamilyPermission } from '../family-permissions.js';
import type { FamilyContext } from './family-context.interface.js';

export interface RequestWithFamily extends RequestWithAuth {
  familyContext?: FamilyContext;
  familyAccess?: {
    permission?: FamilyPermission;
  };
}
