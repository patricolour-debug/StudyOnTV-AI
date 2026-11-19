export const PAIRING_CODE_PATTERN = /^[A-Za-z0-9_-]{1,512}$/;

/** Android QR content is the raw pairing code, never a URL or JSON wrapper. */
export function isValidPairingCode(value: unknown): value is string {
  return typeof value === 'string' && PAIRING_CODE_PATTERN.test(value);
}

export function normalizeScannedCode(value: unknown): string | null {
  return isValidPairingCode(value) ? value : null;
}
