import type { AuthService } from './auth-service';
import type { CurrentFamiliesData } from '../types/family';

export interface FamilyReader {
  getCurrentFamilies(): Promise<CurrentFamiliesData>;
}

export class FamilyService implements FamilyReader {
  constructor(private readonly auth: AuthService) {}

  getCurrentFamilies(): Promise<CurrentFamiliesData> {
    return this.auth.authorizedRequest<CurrentFamiliesData>('/families/current', 'GET');
  }
}
