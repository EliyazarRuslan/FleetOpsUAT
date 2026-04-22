# Firebase Cloud Messaging Setup

> End-to-end provisioning for push notifications from the FleetOps backend to
> the Android app. Follow this once per Firebase environment (dev / prod).

---

## 1. Create the Firebase Project

1. Open [https://console.firebase.google.com](https://console.firebase.google.com) and sign in with a Goldbell Google account.
2. **Add project** → name it `fleetops-<env>` (e.g. `fleetops-dev`, `fleetops-prod`). Disable Google Analytics unless the team explicitly wants it.
3. Once created, open **Project settings** (gear icon) and confirm the project ID.

---

## 2. Register the Android App

1. In **Project settings** → **Your apps** → **Add app** → Android.
2. **Android package name:** `com.goldbell.fleetops`. It must match `applicationId` in `mobile/app/build.gradle.kts`.
3. **App nickname:** `FleetOps Android`.
4. **Debug signing SHA-1 / SHA-256** (required for Google sign-in and OBB, safe to add for FCM too):

   ```bash
   cd mobile
   ./gradlew :app:signingReport
   ```

   Copy the SHA-1 (and SHA-256) from the `debug` variant output. Repeat for the release keystore once you have one.

5. Click **Register app**. Download `google-services.json`.

### Place `google-services.json`

```
mobile/app/google-services.json
```

This file is environment-specific — keep it out of git. The repo's `.gitignore` already excludes `mobile/app/google-services.json`.

### Gradle wiring (already in repo)

- `mobile/build.gradle.kts` applies the `com.google.gms.google-services` plugin.
- `mobile/app/build.gradle.kts` pulls in `com.google.firebase:firebase-bom` and `com.google.firebase:firebase-messaging`.
- Sync Gradle after dropping the JSON in place.

---

## 3. Generate a Service Account for the Backend

The FleetOps backend authenticates to FCM with a server-side service account, not the Android client config.

1. **Project settings** → **Service accounts** tab.
2. **Generate new private key** → confirm. A JSON file downloads (looks like `fleetops-<env>-firebase-adminsdk-xxxxx.json`).
3. Store it somewhere safe. Treat it like a database password — full Firebase Admin scope.

---

## 4. Configure the Backend

Pick **one** of these env vars. Both are supported by `src/server/fcm.ts`.

### Option A — Inline JSON (recommended for PaaS like Vercel / Render)

```bash
FCM_SERVICE_ACCOUNT_JSON='{"type":"service_account","project_id":"fleetops-dev", ... ,"client_x509_cert_url":"..."}'
```

Paste the raw contents of the downloaded JSON. Escape newlines in the `private_key` field if your deployment tool needs it (e.g. replace literal `\n` with real newlines, or vice versa — many hosts accept the file as-is inside single quotes).

### Option B — File path (recommended for VMs / Docker)

```bash
FCM_SERVICE_ACCOUNT_PATH=/etc/fleetops/fcm-service-account.json
```

Mount or copy the file to that path with `chmod 600` and ownership restricted to the app user.

If **neither** variable is set, `src/server/fcm.ts` logs a warning once and becomes a no-op (returns `{ sent: 0, failed: 0 }`). No other code path breaks.

### Install the SDK

```bash
npm install firebase-admin
```

It's already listed in `package.json` (`firebase-admin` ^13.x). `sendPushToUser` and `sendPushToMobileUser` load it via dynamic `import()`, so the module is safe to keep in the build even before the package is installed — but pushes won't send until it is.

---

## 5. Verify

### 5a. Backend wiring

```bash
# From the project root, with env vars loaded:
curl -X POST http://localhost:4010/api/breakdowns \
  -H 'Cookie: fleetops_token=<web-jwt>' \
  -H 'Content-Type: application/json' \
  -d '{"vehicleNumber":"SGF1234A","summary":"Engine overheating","severity":"HIGH","towRequired":true}'
```

Check the Next.js logs. You should see no `[fcm]` warning. If the recipient user has a registered device, expect something like:

```
[fcm] sent=1 failed=0
```

(the module doesn't log successes by default; add a `console.log` in `sendToTokens` while verifying if you need proof).

### 5b. Device registration

With a mobile JWT:

```bash
curl -X POST http://localhost:4010/api/mobile/devices/register \
  -H 'Authorization: Bearer <mobile-jwt>' \
  -H 'Content-Type: application/json' \
  -d '{"deviceId":"test-device-1","fcmToken":"<token-from-device>","platform":"ANDROID","appVersion":"0.1.0"}'
```

Expect `{"success":true}` and a new / updated row in `mobile_devices`.

### 5c. End-to-end smoke test

1. Log in on the Android app — it auto-registers its FCM token.
2. In the web UI, create a breakdown assigned to the same web user whose email matches the mobile user.
3. Within a second or two, the Android notification should fire.

If it doesn't:

- Check backend logs for `[fcm]` messages.
- Confirm `mobile_devices.fcm_token` is not stale. Android invalidates tokens; the app should re-register on startup.
- Confirm the web user's email exactly matches `MobileUser.email` (case-insensitive on insert; `sendPushToUser` compares exact string).

---

## 6. Troubleshooting

| Symptom                                                                    | Likely cause                                                         | Fix                                                                  |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Log: `FCM not configured — set FCM_SERVICE_ACCOUNT_JSON or FCM_SERVICE_ACCOUNT_PATH` | Neither env var is set                                               | Set one of them and restart the server.                              |
| Log: `firebase-admin not available — push disabled.`                       | Package not installed                                                | `npm install firebase-admin`                                         |
| `sent: 0, failed: N` with `registration-token-not-registered`              | Device uninstalled / FCM invalidated the token                       | App should re-register on next launch. Prune old rows if needed.     |
| Push never arrives but backend reports `sent: 1`                           | Android Doze / notification channel muted                            | Check `NotificationManagerCompat.areNotificationsEnabled()` on the device and that the channel is created with `IMPORTANCE_HIGH`. |
| `sendEachForMulticast failed: Error: 16 UNAUTHENTICATED`                   | Service account lacks Firebase Messaging scope                       | Re-generate the key from the **Service accounts** tab (not IAM), or grant `roles/firebasecloudmessaging.admin`. |
| Android build fails after adding `google-services.json`                    | Package name mismatch or plugin not applied                          | Verify `applicationId == "com.goldbell.fleetops"` and that `apply plugin: com.google.gms.google-services` runs in `app/build.gradle.kts`. |

---

## 7. Security Notes

- Never commit `google-services.json` or the service account JSON.
- Rotate the service account key if it is ever checked into a repo or pasted into a ticket. From **Service accounts** → **Manage service account permissions**.
- Restrict the service account to this one project; do not reuse keys across Firebase projects.
- The backend treats FCM as best-effort — a failure never blocks the breakdown from being created. This is intentional.
