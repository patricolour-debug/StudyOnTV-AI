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
Override it at build time for a real device or local backend:

```bash
./gradlew :app:assembleDebug \
  -PSTUDYONTV_API_BASE_URL=http://192.168.1.10:3000/api/v1
```

`usesCleartextTraffic` is enabled only for local development. Production must
use HTTPS and remove that manifest setting.

## Device flow

1. `MainActivity` starts pairing: `POST /devices/pairing/init`.
2. The screen renders the returned `pairing_code` as a QR code. The QR content is
   exactly the server-issued code, not a custom JSON wrapper.
3. The parent mini-program confirms the code with its own parent token.
4. The user taps "小程序已确认，连接设备"; the app signs the canonical payload
   with Android Keystore and calls `/devices/pairing/exchange`.
5. Access/refresh tokens are saved atomically in app-private SharedPreferences.
   The P-256 private key stays in Android Keystore.
6. Heartbeat runs every 60 seconds while the app is active; refresh uses the
   independent refresh endpoint. A 401 after refresh clears local credentials
   and moves to `NEEDS_REPAIRING`.

## Tests

```bash
./gradlew :app:testDebugUnitTest
./gradlew :app:assembleDebugAndroidTest
```

- JVM tests cover Base64URL, P-256 JWK coordinates, canonical signature payload,
  DER ECDSA signature shape, credential/state flows and refresh/network/401 cases.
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
- Tokens: app-private SharedPreferences; no token is written to logs.
- `DeviceCredentialStore` binds credentials to the public-key fingerprint.
- Missing/mismatched key clears credentials and requires re-pairing.
- Refresh timeout is treated as ambiguous and is not automatically replayed;
  a new refresh attempt is blocked until re-pair/app restart. See the DEV-02
  report for residual risk.
