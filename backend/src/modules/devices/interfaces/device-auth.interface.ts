import type { RequestWithContext } from '../../../common/logging/request-context.js';

export interface DeviceAuthenticatedUser {
  deviceId: string;
  credentialId: string;
  familyId: string;
}

export interface RequestWithDevice extends RequestWithContext {
  deviceAuth?: DeviceAuthenticatedUser;
}
