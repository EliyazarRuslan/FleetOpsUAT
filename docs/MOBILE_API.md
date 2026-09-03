# Mobile API Reference

> REST contract for the FleetOps Android app. All endpoints live under
> `/api/mobile/*` and are isolated from the web cookie-based auth.

---

## Conventions

- **Base URL:** whatever serves the web app (default dev: `http://localhost:4010`).
- **Content-Type:** `application/json` (except photo uploads — `multipart/form-data`).
- **Auth header:** `Authorization: Bearer <token>` for every endpoint except login.
- **Response envelope:** identical to the web API — `{ success: boolean, data?: T, error?: string }`.
- **Error envelope:** `{ "success": false, "error": "Human readable message" }`. Messages are intentionally generic on 401 to prevent user enumeration.
- **Clocks / dates:** ISO-8601 strings on the wire (`"2026-04-21"` or `"2026-04-21T13:45:00.000Z"`).

### Status codes

| Code | Meaning                                                                 |
| ---- | ----------------------------------------------------------------------- |
| 200  | OK (including idempotent re-submit returning the original row)          |
| 201  | Created                                                                 |
| 400  | Bad request (validation / missing body / wrong content type)            |
| 401  | Not authenticated (missing / expired / wrong-type token)                |
| 403  | Forbidden (resource belongs to another user)                            |
| 404  | Not found                                                               |
| 413  | Payload too large (photo > 10 MB)                                       |
| 415  | Unsupported media type (photo mime not in allow-list)                   |
| 429  | Rate limited (login only)                                               |
| 500  | Internal server error                                                   |

---

## 1. `POST /api/mobile/auth/login`

Log in with a `MobileUser` account. Returns a mobile-scoped JWT (30 days).

**Auth:** none.

**Request**

```json
{
  "email": "field.officer@goldbell.com.sg",
  "password": "correct horse battery staple"
}
```

**Response 200**

```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": "cm...",
      "email": "field.officer@goldbell.com.sg",
      "fullName": "Field Officer",
      "role": "FIELD_OFFICER"
    }
  }
}
```

**Errors**

- `400` — invalid payload shape.
- `401` — `{ "success": false, "error": "Invalid credentials" }` (same for unknown email, wrong password, or inactive user).
- `429` — too many attempts from the same IP or for the same email (15-minute window). Includes `Retry-After` header.

---

## 2. `POST /api/mobile/devices/register`

Register (or refresh) the FCM token for this device. Call on login and whenever Firebase rotates the token.

**Auth:** required.

**Request**

```json
{
  "deviceId": "a3f9c8b2e1...",
  "fcmToken": "cvNOpq1s...:APA91b...",
  "platform": "ANDROID",
  "appVersion": "0.1.0"
}
```

- `deviceId` — stable per install (e.g. a hash of `Settings.Secure.ANDROID_ID`). Max 200 chars.
- `fcmToken` — token from `FirebaseMessaging.getInstance().token.await()`. Max 500 chars.
- `platform` — optional, defaults to `ANDROID`.
- `appVersion` — optional, free-form.

**Response 200**

```json
{ "success": true }
```

The row is upserted on `(mobileUserId, deviceId)` so repeated calls are safe.

---

## 3. `GET /api/mobile/assignments`

Return open `BreakdownCase` rows assigned to the calling user's matching web user. Linkage is by email: `MobileUser.email === User.email`.

**Auth:** required.

**Response 200**

```json
{
  "success": true,
  "data": [
    {
      "id": "ck...",
      "vehicleId": "cu...",
      "status": "OPEN",
      "severity": "HIGH",
      "urgency": "URGENT",
      "summary": "Engine overheating on PIE",
      "location": "PIE exit 27",
      "towRequired": true,
      "reportedAt": "2026-04-21T01:12:33.000Z",
      "vehicle": {
        "vehicleNumber": "SGF1234A",
        "model": "Isuzu NPR",
        "cceOwner": "ACME Logistics"
      }
    }
  ]
}
```

Empty list if the mobile user's email has no matching web user. Response is capped at 100 rows.

---

## 4. `POST /api/mobile/breakdown-reports`

Create a new breakdown report (the Jotform-derived 27-field form). Idempotent via `clientReportId`.

**Auth:** required.

**Request body**

See the full 27-field mapping table in [`MOBILE_APP.md`](./MOBILE_APP.md#7-27-field-mapping-jotform--android--backend). Required fields: `callTakenBy`, `jobType`, `model`, `company`, `callerName`, `callerPhone`, `location`, `breakdownDetails`, `remarks`, `replacementNeeded`. Everything else is optional.

Two extra linkage fields:

| Field             | Type   | Purpose                                                        |
| ----------------- | ------ | -------------------------------------------------------------- |
| `breakdownCaseId` | string | Optional FK into `BreakdownCase`. If set, the case's `summary`, `location`, and `towRequired` are updated in the same transaction. Status is untouched. |
| `clientReportId`  | string | UUID generated on device. Re-POST with the same value returns the existing row. |

Example:

```json
{
  "clientReportId": "6f9d5d0c-7e3e-4a62-8c2c-6a2d4b2e3f55",
  "breakdownCaseId": "ck...",
  "activationDate": "2026-04-21",
  "activationTime": "09:15",
  "callTakenBy": "Ali Rahman",
  "jobType": "Onsite Recovery",
  "vehicleNumber": "SGF1234A",
  "model": "Isuzu NPR",
  "company": "ACME Logistics",
  "callerName": "John Tan",
  "callerPhone": "+65 9123 4567",
  "location": "PIE exit 27",
  "breakdownDetails": "Engine overheating, steam from hood",
  "remarks": "Customer waiting; tow arranged",
  "replacementNeeded": true,
  "workshop": "Goldbell Pioneer",
  "towingVendor": "SG Recovery Pte Ltd",
  "towPhone": "+65 6123 4567",
  "cceCustomer": true,
  "dfsFmp": false,
  "vep": false,
  "noReplClause": false,
  "keyPressRemoteOnly": false,
  "keyPressManualOnly": true,
  "nextServicingMileage": 123450,
  "obuInstallBy": "Jane Lee",
  "obuNumber": "OBU-778812"
}
```

**Response 201**

```json
{
  "success": true,
  "data": {
    "id": "cm...",
    "breakdownCaseId": "ck..."
  }
}
```

**Response 200 (idempotent replay)**

```json
{
  "success": true,
  "data": {
    "id": "cm...",
    "breakdownCaseId": "ck...",
    "deduplicated": true
  }
}
```

**Errors**

- `400` — validation failure. `error` contains the first Zod message.
- `401` — missing / invalid token.
- `500` — unexpected error (DB offline, transaction rollback, etc.).

---

## 5. `POST /api/mobile/breakdown-reports/{id}/photos`

Attach a photo to a previously-created breakdown report. Limit 10 MB per photo, image mime types only.

**Auth:** required. The caller must own the report (`mobileUserId` on the report must equal the JWT's `sub`).

**Request**

```
Content-Type: multipart/form-data

file: <binary, max 10 MB>
```

Allowed mime types: `image/jpeg`, `image/jpg`, `image/png`, `image/webp`, `image/heic`, `image/heif`.

> **Video (mobile web):** the generic `POST /api/mobile/photos` endpoint (field `photo`) also accepts
> `video/mp4`, `video/quicktime`, `video/webm`, `video/3gpp`, `video/x-m4v` up to **100 MB** per clip
> (the picker additionally caps clips at 60 s and 3 per section). Stored URLs keep the video extension
> (`…/<uuid>.mp4`) and are served with HTTP `Range` support so `<video>` can seek.

**Response 201**

```json
{
  "success": true,
  "data": {
    "id": "cm...",
    "url": "/uploads/breakdown-photos/<reportId>/<uuid>.jpg"
  }
}
```

Photos are written to `public/uploads/breakdown-photos/<reportId>/<uuid>.<ext>` and served at that URL by Next.js static file serving.

**Errors**

- `400` — missing `file` field or non-multipart body.
- `403` — report belongs to a different user.
- `404` — report not found.
- `413` — file > 10 MB.
- `415` — unsupported mime type.

---

## Summary Table

| # | Method | Path                                                | Auth  | Purpose                              |
| - | ------ | --------------------------------------------------- | ----- | ------------------------------------ |
| 1 | POST   | `/api/mobile/auth/login`                            | —     | Exchange email/password for a JWT    |
| 2 | POST   | `/api/mobile/devices/register`                      | JWT   | Register / refresh an FCM token      |
| 3 | GET    | `/api/mobile/assignments`                           | JWT   | Open breakdowns for this user        |
| 4 | POST   | `/api/mobile/breakdown-reports`                     | JWT   | Submit a 27-field breakdown report   |
| 5 | POST   | `/api/mobile/breakdown-reports/{id}/photos`         | JWT   | Attach a photo to a submitted report |
