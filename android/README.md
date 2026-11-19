# StudyOnTV Android Device Client

DEV-02 minimal Android device client. It implements only device pairing and
device authentication; it does not implement login, family/child management,
AI, tasks, answers or reports.

## Build

```bash
cd android
export ANDROID_HOME="$HOME/Library/Android/sdk"
./gradlew :app:testDebugUnitTest
./gradlew :app:assembleDebug
```

The debug API base URL defaults to `http://10.0.2.2:3000/api/v1` (emulator host).
Override it for a real device/local backend:

```bash
./gradlew :app:assembleDebug \
  -PSTUDYONTV_DEBUG_API_BASE_URL=http://192.168.1.10:3000/api/v1
```

Release builds require HTTPS. The release base URL defaults to a placeholder and
can be configured only with an HTTPS value:

```bash
./gradlew :app:assembleRelease \
  -PSTUDYONTV_RELEASE_API_BASE_URL=https://api.example.com/api/v1
```

Non-HTTPS release URLs fail Gradle configuration. The main manifest forbids
cleartext; only `src/debug` enables cleartext plus a debug network security
config. There is no TLS bypass or trust-all code.

## Device flow

1. `MainActivity` starts pairing: `POST /devices/pairing/init`.
2. The screen renders the returned `pairing_code` as a QR code. The QR content is
   exactly the server-issued code, not a custom JSON wrapper.
3. The parent mini-program confirms the code with its own parent token.
4. The user taps "小程序已确认，连接设备"; the app signs the canonical payload
   with Android Keystore and calls `/devices/pairing/exchange`.
5. Access/refresh tokens, expiry and Refresh state are serialized into one
   credential record, encrypted with AES-256-GCM using an Android Keystore key,
   and written in one SharedPreferences commit. The P-256 private key stays in
   Android Keystore.
6. `DeviceAuthRepository` re-reads the encrypted record under a repository mutex before every heartbeat/refresh; caller-held `READY` objects are never authoritative. A refresh first
   persists `IN_FLIGHT`; only after a new token and `READY` are atomically
   stored is success reported. Timeout keeps `IN_FLIGHT`; on restart it becomes
   `RECOVERY_REQUIRED` and requires re-pairing instead of replaying the old token.

## Tests

```bash
./gradlew :app:testDebugUnitTest
./gradlew :app:assembleDebugAndroidTest
```

- JVM tests cover Base64URL, P-256 JWK coordinates, canonical signature payload,
  DER ECDSA signature shape, credential/state flows, refresh persistence,
  AES-GCM tamper detection and legacy plaintext migration.
- `app/src/androidTest/.../AndroidKeystoreDeviceKeyManagerTest.kt` is an
  instrumented test and requires a device/emulator.
- `DeviceApiIntegrationTest` runs only when a real DEV-01 backend is available:

```bash
DEVICE_API_BASE_URL=http://127.0.0.1:3000/api/v1 \
DEVICE_PARENT_TOKEN=<parent access token> \
DEVICE_FAMILY_ID=<owned family uuid> \
./gradlew :app:testDebugUnitTest --tests '*DeviceApiIntegrationTest'
```

It performs init → parent confirm → exchange → heartbeat → refresh → parent
revoke → heartbeat 401 against the actual backend.

## Signature compatibility

`tools/device-signature-vector.json` is a fixed P-256/SHA-256 DER ECDSA vector.
Verify it with the actual backend verifier:

```bash
node --experimental-strip-types android/tools/verify-device-vector.mjs
```

## Security notes

- Private key: Android Keystore `studyontv_device_identity_v1`, non-exportable.
- Credential encryption key: Android Keystore
  `studyontv_device_credentials_aes_v1`, AES-256-GCM, non-exportable.
- Credential record is encrypted before persistence and authenticated on read;
  tampering/missing key fails closed, with no plaintext fallback.
- Access/refresh tokens and Refresh state are never written to logs.
- `DeviceCredentialStore` binds credentials to the public-key fingerprint.
- Missing/mismatched key clears credentials and requires re-pairing.
- Backup is disabled (`allowBackup=false`) and the credential SharedPreferences
  file is explicitly excluded by backup/data-extraction rules.
- Refresh timeout keeps `IN_FLIGHT`; process restart marks it
  `RECOVERY_REQUIRED`, blocking replay until a new pairing. See the R1-R3 fix
  report for residual risk.
