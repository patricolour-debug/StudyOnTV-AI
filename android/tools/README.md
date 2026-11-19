# DEV-02 signature compatibility vector

`device-signature-vector.json` is a fixed P-256/SHA-256 DER ECDSA vector in the
same Base64URL format the Android client produces. Verify it with the actual
DEV-01 backend verifier:

```bash
node --experimental-strip-types android/tools/verify-device-vector.mjs
```

The script imports `backend/src/modules/devices/device-crypto.ts` and must print
`DEV-02 signature vector accepted by backend verifyDeviceSignature`.
