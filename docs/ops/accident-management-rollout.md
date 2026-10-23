# Accident management — rollout runbook

Branch `feat/accident-management` · spec `docs/superpowers/specs/2026-10-23-accident-management-design.md`.
Stub written with M4 (2026-10-23); M5 (hardening) completes it.

## 1. What ships

- **Mobile SAS** (`/m`): the CCR fills the Singapore Accident Statement with the driver, who signs on the
  phone; PDF in house style, emailed to company addresses.
- **Web case management** (`/accidents?tab=incidents`): incident cases `ACC-YYYY-NNNNN`, case drawer
  (statements, timeline, insurance, costs, repair, files, history), office SAS entry, NRIC reveal (audited).
- **Booking guard**: Add job (Open Rental / replacement plates), replacement assign and rental
  check-out / exchange warn or block a vehicle with an open accident case; managers override with a reason
  (BOOKING_OVERRIDE event on the case).
- **Vehicle History**: incident events and an Accidents band on the header.
- **Analytics**: five Accident reports on `/reports`, and an Accidents tab on the management dashboard.

## 2. Environments

| Step | dev | UAT | PROD |
|---|---|---|---|
| Migration `scripts/add-accident-management.ts` | applied 2026-10-23 | applied 2026-10-23 | **pending** — SSMS |
| Permission seed | | | **pending** |
| Env + rebuild | | | **pending** |

### Migration (PROD)

The dev Mac cannot SQL-login to PROD. Generate the T-SQL and run it in SSMS:

```bash
npx tsx scripts/add-accident-management.ts --print-tsql > accident-management.sql
```

In SSMS, run it with `SET QUOTED_IDENTIFIER ON` (filtered unique indexes need it). Every statement is
guarded (`IF NOT EXISTS` / `COL_LENGTH`), so a re-run is safe; nothing existing is altered or dropped.

### Permission seed

```bash
npx tsx scripts/seed-accident-management-permissions.ts              # dry run
npx tsx scripts/seed-accident-management-permissions.ts --apply --no-flip
```

`--no-flip` inserts missing grants only and never flips an admin's explicit deny. `override-hold` goes to
`manager` only; super_admin bypasses.

### Environment

| Variable | Notes |
|---|---|
| `ACCIDENT_SAS_ENABLED` | server flag; `true` turns the feature on |
| `NEXT_PUBLIC_ACCIDENT_SAS_ENABLED` | client flag, inlined at **build** time — set the same value and **rebuild** |
| `ACCIDENT_PII_KEY` | required when the flag is on: 32 random bytes, base64 (`openssl rand -base64 32`); never commit |
| `ACCIDENT_PII_KEY_ID` / `ACCIDENT_PII_OLD_KEYS` | key id (`k1`) and decrypt-only previous keys for rotation |
| `ACCIDENT_EMAIL_DOMAINS` | company domains a statement PDF may be emailed to |

Order: migration → seed → env → **rebuild** (`npm run build`, then restart). Pushing alone does not deploy.

## 3. Flag off

With `ACCIDENT_SAS_ENABLED` off (or the schema missing): no incident surface, `/api/accidents/hold` and the
dashboard Accidents API are 404, the booking guard makes no read and leaves every request and response
unchanged, Vehicle History and `/reports` look exactly as before. Server-side enforcement of the four legacy
lifecycle actions is **not** behind the flag.

## 4. Smoke test (after rebuild, flag on)

1. `/m` → More → Accident report: create a statement for a test plate, sign it, download the PDF.
2. `/accidents?tab=incidents`: the case shows with its `ACC-` number; open the drawer; reveal NRIC as a
   cce (an NRIC_REVEAL event appears in History).
3. Set the case **Towed**. Command Center → Add job → lane Open Rental, same plate: red alert under
   Vehicle. Submit as a cce → "Vehicle on accident hold" with no override. As a manager → reason field;
   override → job created, BOOKING_OVERRIDE on the case History.
4. Replacement assign the same plate from the pool: refused with the same dialog.
5. Open Rentals → check-out and exchange (incoming = test plate): alert, 409, override path.
6. `/m` → Rentals → Hand out the same plate as a CCR: refused with the "Vehicle on accident hold" card
   naming the incident and "ask the office" (no override on the phone).
7. Set the case MINOR / Reported: the same screens show the amber warning and let the booking through.
8. Close the case (QC → Repaired & cleared): no alert anywhere.
9. Vehicle History for the plate: incident rows link to the drawer; the Accidents band shows counts, days
   down, cost and worst severity.
10. `/reports`: the five Accident reports download and open as dashboards. Management dashboard →
   Accidents tab renders for a manager.
11. Void / delete the test statement and close the case, or note its incident number for cleanup.

## 5. Rollback

Turn both flags off and rebuild: every accident-management surface disappears and the booking guard goes
inert. The added columns and tables stay (nothing reads them with the flag off).
