export interface AuthenticatedUser {
  userId: string;
  sessionId: string;
  tokenId: string;
  tokenType: 'parent_access';
}
