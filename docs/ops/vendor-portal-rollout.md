# Vendor portal — rollout runbook

Branch `feat/vendor-portal` · spec `docs/superpowers/specs/2026-10-19-vendor-quotation-portal-design.md`
· plan `docs/superpowers/plans/2026-10-19-vendor-portal/`.

## 1. What ships

Workshop vendors get their own login at `/v`. When a CCR sends a vehicle to a workshop, the job is
released to that vendor. The vendor quotes online, and the quote is routed for approval: CCE when the
vendor subtotal before GST is $1,000 or less, Ben (`manager`, process `GB_QUOTA_MGR`) above that.
Supplementary quotes are routed on the job's cumulative total. The vendor can amend or withdraw a
quote, and marks the vehicle **Ready to Return**, which notifies Traffic. Staff get:
- the review drawer (context card, revision diff, ×1.3 / ×1.5 markup)
- three PDFs: vendor cost, customer and no-price
- an email that sends the customer PDF
- a "Vendor not set" queue
- a toast for Traffic
- a switch that turns off the legacy `/q/<token>` links

### Feature switch and rollback

| Action | Effect |
|---|---|
| `VENDOR_PORTAL_ENABLED=0` (or unset) + restart | **Kill switch.** Every `/api/vendor/*` route answers **503** "Vendor portal is not enabled"; vendor logout still answers 200. Every `/v` page renders only "The vendor portal is not available" (checked per request on the server, no API calls). The approval reconciler cron no-ops. All vendor e-mails stop: release, approved, rejected, including `afterQuotationDecided` / `afterWorkflowDecided`. |
| Still available with the portal off (by design) | Staff screens and approvals, the review drawer, markup, the three PDFs and the customer e-mail (`/api/workshop/quotations/*`), the Vendor-not-set queue, and the legacy `/q` flow (subject to its own switch). A vendor quote that is already PENDING can still be approved or rejected by staff; the vendor just is not told. |
| Roll back the code | Safe. The schema is **additive** (new tables and nullable columns, a widened status CHECK), so older builds ignore it. |
| Vendor sessions | Refused (503) while the portal is off. They work again when it is switched back on, as long as `VENDOR_JWT_SECRET` is unchanged. To sign every vendor out, rotate `VENDOR_JWT_SECRET`. |

### Accepted risks (security review, 2026-10-20)

- **Approver context and PDFs for viewers.** Staff with Workshop view can open the approver context and the no-price PDF; customer prices and margin need `quotation:set-markup`.
- **Login throttling.** It counts **failed** attempts only: 20 per IP and 5 per username per 15 minutes, plus the DB lockout after 5 failures. A slow, distributed guess against many usernames is bounded by the per-username limit and the lockout, not by the IP limit.
- **Rate limits per process.** Without Redis, every limit (login and vendor writes) is enforced in memory per process. A multi-instance deployment without Redis multiplies the effective limits.
- **Kill switch and existing sessions.** Sessions are not revoked by the kill switch; they are refused while it is off. Rotate `VENDOR_JWT_SECRET` to revoke them.

## 2. Environment (per server: dev / UAT / PROD)

| Variable | Value | Notes |
|---|---|---|
| `TZ` | `Asia/Singapore` | SGT wall-time convention. Verify it on the box with `node -e "console.log(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date().toString())"`. It must print `Asia/Singapore … GMT+0800`. |
| `VENDOR_PORTAL_ENABLED` | `1` to switch on | Anything else = off. |
| `VENDOR_JWT_SECRET` | ≥ 32 chars, **different** from `JWT_SECRET` and `MOBILE_JWT_SECRET` | Generate with `openssl rand -base64 48`. Use a separate value per environment. |
| `VENDOR_PORTAL_SYSTEM_USER_ID` | Eliyazar's own staff `users.id` **in that environment's DB** | This user starts the approval when neither the releaser nor the job creator is known. Look it up with the SQL below. |
| `PORTAL_PUBLIC_URL` | Public origin vendors use, e.g. `https://fleetops.gbcr.com.sg` | Used for links in vendor emails. If it is unset in production, vendor emails are **disabled** and an error is logged. |
| `VENDOR_RECONCILE_CRON` | optional, default `*/10 * * * *` | Reconciler that restarts approvals left PENDING without a workflow instance. It can also be set in Settings → Scheduled jobs. `VENDOR_RECONCILE_CRON_TZ` is optional. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `MAIL_FROM`, `MAIL_REPLY_TO` | already in use | When email is not configured: vendor emails are skipped (logged) and the customer send answers 503 "Email is not set up". |

System user lookup (run on that environment's DB):

```sql
SELECT id, email, full_name, role, roles, status
FROM users
WHERE email = 'eliyazar@goldbell.com.sg';
-- VENDOR_PORTAL_SYSTEM_USER_ID = id (must be an active staff login)
```

**Startup refuses to boot when misconfigured.** In production, `src/instrumentation.ts` calls
`assertJwtSecretIsolation()` (`src/lib/jwt-secrets.ts`). It throws
`[jwt] refusing to start: …` when `jwtSecretProblems()` returns anything. While
`VENDOR_PORTAL_ENABLED=1`, `vendorPortalConfigProblems()` adds these checks:
- `VENDOR_JWT_SECRET` is missing, shorter than 32 characters, or equal to `JWT_SECRET` / `MOBILE_JWT_SECRET`
- `VENDOR_PORTAL_SYSTEM_USER_ID` is missing or not a positive integer

Check the PM2 / container log right after the restart.

## 3. Database

### dev / UAT — already migrated

Migrated on 2026-10-19 on GBWH03V / `GBCR_Platform`: 30 statements, readiness check returns `ready = 1`.
Nothing more to run there. If the migration is ever re-run, it is idempotent:
`npx tsx scripts/add-vendor-portal.ts`.

The readiness check also requires an index on `quotation_items` led by `quotation_id` (the vendor write
paths read lines with `FORCESEEK`; a clustered scan there deadlocked parallel submits). dev/UAT already
have `IX_quotation_items_quotation`; the migration creates it wherever no such index exists.

### PROD (CRMDB01V) — via SSMS

The dev Mac cannot SQL-login to PROD. Generate the T-SQL locally and run it in SSMS **in the printed order**.
Each statement is followed by `GO`.

```bash
npx tsx scripts/add-vendor-portal.ts --print-tsql > vendor-portal-prod.sql
```

How the script handles the existing CHECK constraints:
- **`quotations.status` CHECK.** The script finds the CHECK by its **parent column**, not its name, because PROD
  may carry a system-named constraint. In one transaction it drops any status CHECK that lacks
  `awaiting_vendor`, then adds `CK_quotations_status`. The new constraint keeps every legacy value and adds
  `awaiting_vendor` and `withdrawn`. The collation is case-insensitive, so the app's uppercase values pass.
- **`quotation_items.item_type`.** The existing CHECK, which may be system-named, is **left untouched**. The portal
  writes the existing lowercase vocabulary (`material` / `labor` / `service` / `other`) and adds no item_type
  constraint.
- **First statement.** It `THROW`s if `fc_vendors`, `quotations`, `quotation_items` or `workshop_jobs` is missing.
  Run `scripts/create-vendors-table.ts` first in that case.

Verify after the run. All three result sets must come back as shown:

```sql
-- 1. Readiness (same SELECT as hasVendorPortalSchema) → ready = 1
SELECT CASE
  WHEN OBJECT_ID('fc_vendor_users') IS NOT NULL
   AND OBJECT_ID('quotation_revisions') IS NOT NULL
   AND COL_LENGTH('workshop_jobs', 'vendor_id') IS NOT NULL
   AND COL_LENGTH('quotation_items', 'markup_factor') IS NOT NULL
   AND COL_LENGTH('quotations', 'pdf_url') IS NOT NULL
  THEN 1 ELSE 0 END AS ready;

-- 2. Status constraint → exactly one row, definition contains 'awaiting_vendor' and 'withdrawn'
SELECT cc.name, cc.definition
FROM sys.check_constraints cc
JOIN sys.columns c ON c.object_id = cc.parent_object_id AND c.column_id = cc.parent_column_id
WHERE cc.parent_object_id = OBJECT_ID('quotations') AND c.name = 'status';

-- 3. System-wide settings table → 1
SELECT CASE WHEN OBJECT_ID('fc_app_settings') IS NOT NULL THEN 1 ELSE 0 END AS app_settings_ready;
```

The app does not cache "not ready". Once the schema exists, the portal starts working without a restart
(the first ready check is then cached).

## 4. Seeds — need sign-off before `--apply`

Every seed is a dry run by default and idempotent. Run the dry run, review its output, then add `--apply`.

| Seed | What it writes | Check before applying |
|---|---|---|
| `npx tsx scripts/seed-quotation-manager-workflow.ts` | Process `GB_QUOTA_MGR` (QUOTATION, one APPROVAL step → ROLE `manager`), `enabled=1, active=0` | The dry run lists the active users holding `manager`. **Ben's login must be among them.** If it is not, fix Ben's role first. |
| `npx tsx scripts/seed-vendor-portal-permissions.ts` | `admin_team::workshop::__action__:vendors:manage-users` | Read any warning that `admin_team` has no Workshop view. That grant is a separate Access Control decision. |
| `npx tsx scripts/seed-quotation-pricing-permissions.ts` | `cce` and `manager` → `workshop::__action__:quotation:set-markup` and `…:quotation:send-customer` | Only matters under Access Control v2; legacy mode already allows super_admin / cce / manager. Read any warning about missing Workshop view for cce or manager. |

Permission changes apply within 60 s; no restart needed.

## 5. Edge / proxy (IT)

- `/v` and `/api/vendor/*` ride the **same public hostname and route as `/m`** — workshops log in from the
  internet with their vendor username/password, no VPN (`src/lib/public-host.ts` allow-list). Nothing extra to
  publish once `/m` is live; the staff side (Workshop, approvals) stays LAN/VPN-only on that hostname.
- `MOBILE_PUBLIC_HOSTS` must list the public hostname **and** App Proxy's internal Host alias (as for `/m`).
- CSRF: the guard accepts `Origin` = `Host`/first `X-Forwarded-Host`, or — only for a request that arrived via
  a `MOBILE_PUBLIC_HOSTS` host — an `https` Origin naming one of those hosts (App Proxy rewrites Host and adds no
  `X-Forwarded-Host`). Plus `SameSite=Strict` cookies.
- Set `PORTAL_PUBLIC_URL=https://<public hostname>` so vendor emails link to the internet-reachable `/v`.
- The proxy must **append** the real client IP to `X-Forwarded-For`. Login rate limits and lockout key on it.
- TLS only. Vendor cookies are `Secure` and `SameSite=Strict`.
- Request body limit **≥ 16 MB** for `POST /api/vendor/uploads` (15 MB file + multipart overhead).
- **No caching** of `/api/vendor/*`. Responses are `Cache-Control: no-store`; photo bytes are
  `private, no-store` with `Vary: Cookie`. Do not let the proxy override these.

## 6. Rollout order

1. Push UAT: `git push uat main`, then rebuild UAT.
2. Set the UAT env (section 2) and restart. Check the log for `refusing to start`.
3. Run the seeds with sign-off (section 4).
4. Run the vendor E2E from a dev checkout (it uses the dev/UAT DB in `.env.local` and refuses any
   other server; it creates `e2e-vp-` fixtures, starts `next dev --webpack` on port 4019 and removes
   both afterwards):
   ```bash
   E2E_VENDOR=1 node_modules/.bin/playwright test -c e2e/playwright.vendor.config.ts
   RUN_DB_TESTS=1 node_modules/.bin/vitest run -c vitest.db.config.ts   # real-DB concurrency suite
   node_modules/.bin/tsx e2e/db/cleanup.ts                              # only after an interrupted run
   ```
   Both are opt-in (`E2E_VENDOR=1` / `RUN_DB_TESTS=1`) and live under `e2e/`; `npm test` skips them.
5. An admin creates the first vendor login: **Workshop → Vendors → Portal users → Add**. Hand the
   temporary password over out of band; it must be changed at first login.
6. Pilot with **one workshop** for a few days. Watch the reconciler log and the approvals inbox.
7. Before pushing PROD, check the ancestry. The PROD server sometimes commits directly to origin.
   ```bash
   git fetch origin && git merge-base --is-ancestor origin/main HEAD && echo "safe to push"
   ```
   If it fails, merge `origin/main` first. Never force-push.
8. `git push origin main`.
9. Run the PROD migration in SSMS and verify it (section 3).
10. Set the PROD env (section 2).
11. Rebuild PROD and restart.
12. Run the PROD seeds with sign-off (section 4).
13. Once **every** workshop vendor is onboarded, open Settings → Quotation Approvals and switch
    **Legacy quotation links** off. New `/q` links then answer 410; links already sent keep working
    until they expire.

## 7. Smoke checklist (after each environment)

| # | Check | Expected |
|---|---|---|
| 1 | `GET /api/vendor/auth/me` without a cookie | 401 `Not signed in` (503 if the portal is off) |
| 2 | Vendor logs in at `/v` with the temporary password | Forced to change the password, then lands on the home KPIs |
| 3 | CCR sends a vehicle to that workshop (planner) | Job appears in the vendor's **Action** bucket; the vendor users get the release email with a `PORTAL_PUBLIC_URL` link |
| 4 | Job whose workshop text matches no vendor | Workshop page shows **Vendor not set (N)**; picking a vendor removes the row and toasts "Sent to …" |
| 5 | Vendor submits a quote ≤ $1,000 | Status Pending; the CCE sees it in My Approvals; the review drawer shows context, photos and the threshold meter |
| 6 | Vendor submits or amends above $1,000 | Routed to Ben (`GB_QUOTA_MGR`); revision diff shown; markup is kept on unchanged lines |
| 7 | CCE sets ×1.3 / ×1.5 on every line and downloads the customer PDF | PDF shows customer prices, "Issued by Goldbell Car Rental" and "Repair by <vendor>"; a no-price PDF has no amounts |
| 8 | Approve | Vendor sees Authorised and gets the approval email; vendor responses never contain markup or customer prices |
| 9 | Vendor presses **Ready to Return** | Planner job moves to Ready To Return; Traffic (`traffic_controller`) gets "<plate> ready for collection at <vendor>" with a View link |
| 10 | Second vendor's login opens the first vendor's job URL | 404 "Job not found" (identical to a missing job) |

## 8. Known limitations / follow-ups

- **Planner sync and the per-vehicle lock.** The web planner PATCH sync (`syncDetailingToWorkshop` on detailing
  edits) runs outside the per-vehicle `vendor-release:<plate>` app lock. A planner edit racing a release can
  briefly reuse or create a job without the lock. The release path itself is idempotent, and the next
  release or the "Vendor not set" queue corrects it.
- **Maximo sync is out of scope.** Approved vendor quotes are not pushed to Maximo work orders.
- **SMS / WhatsApp notifications are out of scope.** Vendors are notified by email and in the portal only.
- **Manager threshold is fixed at $1,000.** It uses `DEFAULT_MANAGER_THRESHOLD_SGD`; the
  `quotation.manager_threshold_sgd` setting is not wired yet.
- **Approver context medians.** They come from SQL `PERCENTILE_CONT` over the vendor's last 90 days and read
  empty for new vendors.
- **Customer email.** Up to 5 to + 5 cc, 20 sends per user per hour, 10 MB attachment cap.
