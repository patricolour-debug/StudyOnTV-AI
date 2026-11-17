import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface.js';
import type { RequestWithAuth } from '../interfaces/request-with-auth.interface.js';

/**
 * Returns the authentication context attached by ParentAuthGuard. Guards must
 * run before this decorator; an unauthenticated request is a programming error.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    if (!request.auth) {
      throw new Error('Authenticated user context is missing');
    }
    return request.auth;
  },
);
