import type { RequestWithContext } from '../../../common/logging/request-context.js';
import type { AuthenticatedUser } from './authenticated-user.interface.js';

export interface RequestWithAuth extends RequestWithContext {
  auth?: AuthenticatedUser;
}
