import { RefreshTokenDto } from './refresh-token.dto.js';

/** Logout uses the same opaque refresh-token payload as refresh. */
export class LogoutDto extends RefreshTokenDto {}
