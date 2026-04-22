# FleetOps Mobile App (Android)

> Companion Android client for FleetOps Command Center. Field officers use it
> to receive breakdown assignments, submit Jotform-compatible breakdown
> reports, and capture on-site photos — online or offline.

---

## 1. Overview

| Attribute            | Value                                                             |
| -------------------- | ----------------------------------------------------------------- |
| **Package name**     | `com.goldbell.fleetops`                                           |
| **Min SDK**          | 26 (Android 8.0)                                                  |
| **Target / compile** | 34 (Android 14)                                                   |
| **Language**         | Kotlin                                                            |
| **UI toolkit**       | Jetpack Compose + Material 3                                      |
| **Architecture**     | Clean-ish: `ui/` (Compose screens) → `viewmodel/` → `data/` (repo / Retrofit / Room) |
| **Push**             | Firebase Cloud Messaging                                          |
| **Auth**             | Mobile-scoped JWT (30-day expiry) in `EncryptedSharedPreferences` |
| **Backend base URL** | `BuildConfig.API_BASE_URL` (override in `local.properties`)       |

The app is purposely focused: it replaces the Jotform "GBCR Breakdown Activation" paper/web form with an offline-capable native flow and surfaces only what a field officer needs.

---

## 2. Directory Structure

```
mobile/
├── app/
│   ├── build.gradle.kts
│   ├── google-services.json                 # NOT committed — see FCM_SETUP.md
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── java/com/goldbell/fleetops/
│       │   ├── FleetOpsApp.kt               # @HiltAndroidApp entry point
│       │   ├── MainActivity.kt              # Compose nav host
│       │   ├── ui/
│       │   │   ├── login/
│       │   │   ├── assignments/
│       │   │   ├── breakdown/               # 27-field form screens
│       │   │   └── common/
│       │   ├── viewmodel/
│       │   ├── data/
│       │   │   ├── api/                     # Retrofit interfaces
│       │   │   ├── local/                   # Room DAOs, outbox
│       │   │   ├── repo/
│       │   │   └── model/
│       │   ├── push/
│       │   │   └── FleetOpsFcmService.kt    # FirebaseMessagingService
│       │   └── util/
│       └── res/
├── build.gradle.kts
├── gradle/
├── gradle.properties
├── settings.gradle.kts
└── local.properties                         # developer-specific, git-ignored
```

---

## 3. Build & Run

### Prerequisites

- Android Studio Ladybug (2024.2) or newer
- JDK 17 (matches Android Gradle Plugin 8.x)
- Android SDK 34 installed (Platform Tools + Build Tools)
- A running FleetOps backend (see `docs/ARCHITECTURE.md`) reachable from your device

### Per-developer config

Create `mobile/local.properties` (git-ignored) with:

```properties
sdk.dir=/Users/you/Library/Android/sdk
# Point the app at your backend. Use your LAN IP for device tests, 10.0.2.2 for the emulator.
api.base.url=http://10.0.2.2:4010/
```

`api.base.url` flows into `BuildConfig.API_BASE_URL` via `app/build.gradle.kts`. If the property is missing, the build falls back to `http://localhost:4010/`.

### Commands

```bash
cd mobile
./gradlew :app:assembleDebug        # APK at app/build/outputs/apk/debug/
./gradlew :app:installDebug         # install on connected device/emulator
./gradlew :app:signingReport        # print SHA-1 / SHA-256 for FCM setup
./gradlew :app:test                 # unit tests
./gradlew :app:connectedAndroidTest # instrumented tests
```

---

## 4. Auth Flow

1. User enters email + password on the login screen.
2. App `POST`s to `/api/mobile/auth/login`.
3. Backend returns `{ token, user: { id, email, fullName, role } }`.
4. App stores `token` in `EncryptedSharedPreferences` and sets it on a Retrofit `Authenticator` / header interceptor.
5. Every subsequent call carries `Authorization: Bearer <token>`.
6. On `401`, the app clears the token and routes back to login.

Token lifetime is 30 days (`MOBILE_TOKEN_EXPIRY` in `src/lib/mobile-auth.ts`). The app also re-authenticates on startup if `jwt.exp` is within 7 days to avoid mid-shift forced logouts.

---

## 5. Push Flow (FCM)

1. After successful login, the app requests the FCM registration token from Firebase.
2. It `POST`s the token to `/api/mobile/devices/register` with the stable device ID (`Settings.Secure.ANDROID_ID` hashed).
3. Backend upserts a `mobile_devices` row keyed by `(mobileUserId, deviceId)`.
4. When the web creates a breakdown via `POST /api/breakdowns`, the server calls `sendPushToUser(webUserId, …)` (see `src/server/fcm.ts`). Tokens are resolved by matching `mobile_users.email` ↔ `users.email`.
5. `FleetOpsFcmService` receives the message, shows a notification, and tapping it deep-links to the assignment.

See `docs/FCM_SETUP.md` for the full provisioning process.

---

## 6. Offline Flow

The breakdown form must survive dead zones. The offline strategy is a local outbox:

| Step | Component                              | Notes                                                                                   |
| ---- | -------------------------------------- | --------------------------------------------------------------------------------------- |
| 1    | `BreakdownFormViewModel`               | Fills a `BreakdownReportDraft` Room row as the user types (debounced save).             |
| 2    | "Submit" button                        | Marks the row `QUEUED`, generates a `clientReportId = UUID.randomUUID()`, schedules WorkManager. |
| 3    | `BreakdownSyncWorker` (WorkManager)    | Posts queued drafts to `/api/mobile/breakdown-reports`. Uses `clientReportId` as the idempotency key. |
| 4    | Photos                                 | Each photo row has its own outbox state. The worker posts to `/api/mobile/breakdown-reports/{id}/photos` after the report is accepted. |
| 5    | On 2xx                                 | Row marked `SYNCED`. On 401, token is cleared and worker retries after re-login.        |
| 6    | On 5xx / network                       | WorkManager exponential backoff (default `BackoffPolicy.EXPONENTIAL`).                  |

The server is idempotent on `clientReportId` per `mobileUserId`: re-submitting the same draft returns the existing row with `deduplicated: true`, so flaky retries never duplicate reports.

---

## 7. 27-Field Mapping (Jotform → Android → Backend)

The Android form mirrors the original Jotform "GBCR Breakdown Activation" sheet. Each row below shows the Jotform label, the Android state field on `BreakdownFormState`, and the Prisma column on `BreakdownReport`.

| #  | Jotform Label              | Android Field (`BreakdownFormState.*`) | Prisma Column / DB Column                          | Type       | Required |
| -- | -------------------------- | -------------------------------------- | -------------------------------------------------- | ---------- | -------- |
| 1  | Date of Activation         | `activationDate`                       | `activationDate` / `activation_date`               | Date       | Optional |
| 2  | Time of Activation         | `activationTime`                       | `activationTime` / `activation_time`               | String(10) | Optional |
| 3  | Call Taken By              | `callTakenBy`                          | `callTakenBy` / `call_taken_by`                    | String     | **Yes**  |
| 4  | Job Type                   | `jobType`                              | `jobType` / `job_type`                             | String     | **Yes**  |
| 5  | Vehicle Number             | `vehicleNumber`                        | `vehicleNumber` / `vehicle_number`                 | String     | Optional |
| 6  | Model                      | `model`                                | `model`                                            | String     | **Yes**  |
| 7  | Company                    | `company`                              | `company`                                          | String     | **Yes**  |
| 8  | Caller Name                | `callerName`                           | `callerName` / `caller_name`                       | String     | **Yes**  |
| 9  | Caller Phone               | `callerPhone`                          | `callerPhone` / `caller_phone`                     | String     | **Yes**  |
| 10 | Location                   | `location`                             | `location`                                         | String     | **Yes**  |
| 11 | Breakdown Details          | `breakdownDetails`                     | `breakdownDetails` / `breakdown_details`           | String     | **Yes**  |
| 12 | Remarks                    | `remarks`                              | `remarks`                                          | String     | **Yes**  |
| 13 | Replacement Needed?        | `replacementNeeded`                    | `replacementNeeded` / `replacement_needed`         | Boolean    | **Yes**  |
| 14 | Workshop                   | `workshop`                             | `workshop`                                         | String     | Optional |
| 15 | Accident To                | `accidentTo`                           | `accidentTo` / `accident_to`                       | String     | Optional |
| 16 | Towing Vendor              | `towingVendor`                         | `towingVendor` / `towing_vendor`                   | String     | Optional |
| 17 | Tow Phone                  | `towPhone`                             | `towPhone` / `tow_phone`                           | String     | Optional |
| 18 | Registration Date          | `regDate`                              | `regDate` / `reg_date`                             | Date       | Optional |
| 19 | Key — Press Remote Only    | `keyPressRemoteOnly`                   | `keyPressRemoteOnly` / `key_press_remote_only`     | Boolean    | Optional |
| 20 | Key — Press Manual Only    | `keyPressManualOnly`                   | `keyPressManualOnly` / `key_press_manual_only`     | Boolean    | Optional |
| 21 | CCE Customer               | `cceCustomer`                          | `cceCustomer` / `cce_customer`                     | Boolean    | Optional |
| 22 | DFS / FMP                  | `dfsFmp`                               | `dfsFmp` / `dfs_fmp`                               | Boolean    | Optional |
| 23 | VEP                        | `vep`                                  | `vep`                                              | Boolean    | Optional |
| 24 | No Replacement Clause      | `noReplClause`                         | `noReplClause` / `no_repl_clause`                  | Boolean    | Optional |
| 25 | Next Servicing Mileage     | `nextServicingMileage`                 | `nextServicingMileage` / `next_servicing_mileage`  | Int        | Optional |
| 26 | OBU Install By             | `obuInstallBy`                         | `obuInstallBy` / `obu_install_by`                  | String     | Optional |
| 27 | OBU Number                 | `obuNumber`                            | `obuNumber` / `obu_number`                         | String     | Optional |

Photos are not counted in the 27 — they are submitted separately per [`docs/MOBILE_API.md`](./MOBILE_API.md).

The backend also accepts two extra fields for linkage / idempotency, not visible in the Jotform:

| Extra Field       | Purpose                                                                 |
| ----------------- | ----------------------------------------------------------------------- |
| `breakdownCaseId` | Optional link to an existing `BreakdownCase`. If set, its summary, location, and `towRequired` flag are updated in the same transaction. Case status is **not** changed here. |
| `clientReportId`  | UUID generated on the device. Enables safe retries; duplicates return the original row. |

---

## 8. Where to Look Next

- Backend API contract: [`docs/MOBILE_API.md`](./MOBILE_API.md)
- FCM provisioning: [`docs/FCM_SETUP.md`](./FCM_SETUP.md)
- Prisma schema source of truth: [`prisma/schema.prisma`](../prisma/schema.prisma) (`MobileUser`, `MobileDevice`, `BreakdownReport`, `BreakdownReportPhoto`)
