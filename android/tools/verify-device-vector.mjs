import { readFileSync } from 'node:fs';
import { verifyDeviceSignature } from '../../backend/src/modules/devices/device-crypto.ts';

const vector = JSON.parse(
  readFileSync(new URL('./device-signature-vector.json', import.meta.url), 'utf8'),
);
const valid = verifyDeviceSignature(
  vector.publicKey,
  vector.payload,
  vector.signature,
);
if (!valid) {
  console.error('DEV-02 signature vector failed backend verification');
  process.exit(1);
}
console.log('DEV-02 signature vector accepted by backend verifyDeviceSignature');
