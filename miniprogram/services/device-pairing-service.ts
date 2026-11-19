import type { AuthService } from './auth-service';
import type { ConfirmPairingData } from '../types/device';
import { isValidPairingCode } from '../utils/validation';

export interface PairingConfirmer {
  confirm(familyId: string, pairingCode: string): Promise<ConfirmPairingData>;
}

export class DevicePairingService implements PairingConfirmer {
  constructor(private readonly auth: AuthService) {}

  confirm(familyId: string, pairingCode: string): Promise<ConfirmPairingData> {
    if (!familyId || !isValidPairingCode(pairingCode)) {
      return Promise.reject(new Error('配对码无效'));
    }
    return this.auth.authorizedRequest<ConfirmPairingData>(
      `/devices/pairing/confirm?family_id=${encodeURIComponent(familyId)}`,
      'POST',
      { pairing_code: pairingCode },
    );
  }
}
