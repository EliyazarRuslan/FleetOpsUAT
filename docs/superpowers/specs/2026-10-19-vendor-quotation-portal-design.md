# Vendor Portal & Workshop Quotation v2 — Design

Phase 2, Section A. Date: 2026-10-19. Status: APPROVED 2026-10-19 (user: "go with recommendation"; bar = outstanding UX, react-doctor ≥ 100, top-notch security/robustness).
Out of scope here: Maximo sync (separate track, 2.6), SMS/WhatsApp API.

## 1. Goal

Workshop vendors log in to a FleetOps vendor portal, see only the jobs sent to
them, submit itemised repair quotations, amend or withdraw them while pending,
and press **Ready to Return** when the repair is done. GBCR approves quotes by
amount (CCE ≤ $1,000, Manager Ben > $1,000), applies a per-line markup to build
the customer quotation, and prints quotation PDFs with or without prices.

## 2. User decisions (2026-10-19)

| # | Decision |
|---|---|
| D1 | Vendor portal with accounts. Admin creates vendor users. A job is linked to a vendor; a vendor user sees only their vendor's jobs. Username + password login, same experience as the /m mobile app. |
| D2 | Threshold on the **vendor's cost before GST** (quotation subtotal). **≤ $1,000 → CCE approves. > $1,000 → Manager Ben approves.** |
| D3 | Markup is a multiplier **×1.3 or ×1.5**, chosen **per line** by the CCE. The vendor never sees markup or customer prices. |
| D4 | Customer contact is email first; WhatsApp stays a share link for now. |

## 3. What exists today (reuse)

- `quotations` / `quotation_items` raw tables + `src/server/workshopQuotations.ts` (DTOs, approve/reject, approver pool `fc_quotation_approvers`).
- Workflow engine `src/server/workflow/` — process **GB_QUOTA** (one APPROVAL step, group QUOTATION_APPROVERS), projector `projections/quotation.ts` writes the decision to `quotations` + `workshop_jobs` in one transaction. `startInstance({ processKey })` can already pick a process explicitly.
- `workshop_jobs` (Prisma `WorkshopJob`): free-text `workshop_name`, status CHECK_IN → PENDING → ONGOING → ADDITIONAL_QUOTE → COMPLETED.
- `fc_vendors` (type WORKSHOP/TOW/WASH/ONSITE) + Settings → Vendors.
- Login-less token link `/q/<token>` (`src/server/quotationPortal.ts`) — PDF upload only.
- `src/server/sync/detailingToWorkshop.ts` — creates/links a workshop job, but only from the **web** detailing routes.
- READY_RETURN lane on `fc_detailing_jobs` (Command Center → Return Vehicles).
- `pdf-lib` house renderer (`src/server/vehicleVoucherForms/pdf.ts`), SMTP mailer `src/lib/mailer.ts`.

Bug to fix in this work: `src/proxy.ts` `isPublicPath()` does not list `/q/` or `/api/quotations/portal/<token>`, so the existing link likely bounces vendors to login.

## 4. Flow

```
CCR completes visit, picks "Sent to Workshop" (mobile)          ─┐
CCE sets job status WORKSHOP (web)                              ─┤
                                                                 ▼
 workshop_jobs row created/linked  + vendor_id resolved (§5.2)
 quotation created: status AWAITING_VENDOR, no lines
 vendor users emailed "New job: SGP1234A"
                                                                 ▼
 Vendor portal: add lines (parts / labour / other), submit ──► SUBMITTED
   subtotal ≤ 1000 → GB_QUOTA       (CCE group)
   subtotal > 1000 → GB_QUOTA_MGR   (Manager — Ben)
   vendor may AMEND (cancels open approval, restarts with new amount)
   vendor may WITHDRAW (cancels approval; status WITHDRAWN)
                                                                 ▼
 Approver: approve / reject (reason)       reject → vendor revises → resubmit
 CCE: sets ×1.3 / ×1.5 per line → customer quotation + PDFs
                                                                 ▼
 APPROVED = vendor AUTHORISED to start (portal shows "Authorised — proceed")
 workshop_jobs.status → ONGOING
                                                                 ▼
 Additional work found → vendor submits SUPPLEMENTARY quote (same routing, §6.3)
                                                                 ▼
 Vendor presses READY TO RETURN
   workshop_jobs.status → COMPLETED, completed_at
   detailing job → READY_RETURN (+ ready_return_at), Traffic notified (§8)
```

## 5. Data model (idempotent script `scripts/add-vendor-portal.ts`, `IF NOT EXISTS` guards)

### 5.1 New table `fc_vendor_users`
| column | type | note |
|---|---|---|
| id | NVARCHAR(100) PK | cuid |
| vendor_id | (type of `fc_vendors.id`) NOT NULL | FK to `fc_vendors` |
| username | NVARCHAR(150) NOT NULL UNIQUE | lower-cased; email allowed |
| display_name | NVARCHAR(200) NOT NULL | |
| email | NVARCHAR(255) NULL | job notifications go here |
| password_hash | NVARCHAR(200) NOT NULL | bcrypt (same lib as mobile) |
| credential_version | INT NOT NULL DEFAULT 1 | bump = all sessions revoked (reset / deactivate) |
| failed_logins, locked_until | INT, DATETIME2 NULL | lockout (§15) |
| must_change_password | BIT NOT NULL DEFAULT 1 | first login forces change |
| active | BIT NOT NULL DEFAULT 1 | |
| last_login_at, created_at, created_by, updated_at | | |

### 5.2 Link jobs to vendors
- `workshop_jobs.vendor_id` NULL (+ index). `workshop_name` stays for display/legacy.
- Resolution on auto-create: the CCR pair's `workshop` text → `fc_vendors` (type WORKSHOP, active) by normalised name. No unique match → `vendor_id` NULL and the job shows **"Vendor not set"** on the CCE Workshop page; the CCE picks the vendor, which releases it to the portal.
- CCE can change the vendor while the quotation is AWAITING_VENDOR (re-notify the new vendor).

### 5.3 Quotation additions
- `quotations.vendor_id`, `quotations.kind` (`ORIGINAL` | `SUPPLEMENTARY`), `quotations.revision` INT, `quotations.submitted_at`, `quotations.withdrawn_at`, `quotations.authorised_at`, `quotations.released_by`, `quotations.released_at`, `quotations.estimated_ready_at`, `quotations.draft_json`.
- Status values: new `AWAITING_VENDOR`, `WITHDRAWN`; "submitted, awaiting approval" reuses the existing **`PENDING`** (the projector only moves `PENDING` → `APPROVED`/`REJECTED`, so its guard keeps protecting against a withdrawn/amended row being approved).
- `quotation_items.item_type` keeps the existing DB vocabulary (CHECK): `material` / `labor` / `service` / `other` (stored lowercase; shown as Part / Labour / Service / Other via `LINE_TYPE_LABELS`). No new item_type constraint.
- `quotations.status` CHECK (`CK_quotations_status`) is widened by the migration to add `awaiting_vendor` + `withdrawn` (legacy values kept; collation is case-insensitive).
- `quotation_items`: `markup_factor DECIMAL(4,2) NULL` (only 1.30 / 1.50 accepted), `customer_unit_price DECIMAL(12,2) NULL`, `customer_total DECIMAL(12,2) NULL`.
- New `quotation_revisions` (quotation_id, revision, snapshot JSON of lines + totals, action SUBMIT/AMEND/WITHDRAW, by vendor user, at) — audit of every vendor change.
- Money: DECIMAL(12,2) SGD; GST 9% via `src/server/money.ts`.

## 6. Approval

### 6.1 Routing (no engine change)
- New process **GB_QUOTA_MGR** (object type QUOTATION, one APPROVAL step, assignee **ROLE `manager`**; Ben is the only manager), seeded **enabled=1, active=0** by `scripts/seed-quotation-manager-workflow.ts`. `UX_wf_proc_active` (unique per object type WHERE active=1 AND enabled=1) stays satisfied; `getProcessByKey` orders `active DESC` and requires only `enabled=1`, so `startInstance({ processKey: 'GB_QUOTA_MGR' })` works without an engine change.
- Submit picks the process: `subtotal ≤ threshold` → GB_QUOTA, else GB_QUOTA_MGR, via `startInstance({ processKey })`. Threshold = setting `quotation.manager_threshold_sgd` (default 1000), compared on the vendor subtotal before GST.
- The existing projector handles both processes (same object type).

### 6.2 Amend / withdraw
- Allowed while `SUBMITTED` (pending) or after `REJECTED`. Not after APPROVED.
- Amend: cancel the open instance (engine `cancel`), bump `revision`, snapshot, start again with the new subtotal (routing re-evaluated — an amend can move a quote from CCE to Ben).
- Withdraw: cancel the open instance, status `WITHDRAWN`. The vendor may start a fresh submission on the same job.

### 6.3 Supplementary quotes
- After approval, the vendor can add a `SUPPLEMENTARY` quote; `workshop_jobs.status` → ADDITIONAL_QUOTE until it is decided.
- Routing uses the **job's cumulative approved + new subtotal** (so $900 + $400 goes to Ben). See Q3.

## 7. Customer quotation, markup, PDFs

- CCE review screen (web, Workshop → job → Quotation): each line shows vendor price; CCE picks ×1.3 or ×1.5 per line (no default). Customer price = vendor price × factor, rounded to cents. Totals + GST.
- The vendor portal API never returns `markup_factor` or customer prices (separate DTO; test enforced).
- Three PDFs (pdf-lib, house style, generated on demand, cached to `/uploads/...`):
  1. **Vendor cost** — internal, vendor prices.
  2. **Customer quotation** — marked-up prices; available once every line has a factor.
  3. **Without prices** — line descriptions only (customer-facing, masked).
- Email the customer PDF from the job page (mailer gains attachment support).

## 8. Notifications

| Event | To | Channel |
|---|---|---|
| Job released to vendor | vendor users (email) | email |
| Quote submitted / amended | CCE group or Ben | workflow inbox `/my-approvals` + existing socket `workflow:pending` |
| Approved / rejected | vendor users | portal badge + email |
| Ready to Return | Traffic | Return Vehicles lane + socket `job:updated` + toast for `traffic_controller` |

## 9. Vendor portal (UI)

- Routes: `/v/login`, `/v` (my jobs: Awaiting quote · Pending approval · Authorised · Ready to Return · History), `/v/jobs/[id]` (vehicle, CCR scope/remarks/photos the vendor needs, quotation editor, status, Ready to Return).
- Mobile-first layout reusing the /m design language (phone and desktop).
- No approval threshold or routing is shown to vendors: no threshold hint is shown to vendors (avoids quote splitting). The CCE/Manager split (D2, §6.1) stays internal.
- Auth: username + password → JWT `type: 'vendor'` (own claim type; never accepted by web or /m routes, and vice versa) in an httpOnly cookie (details §15), `credential_version` checked on every request. Login rate-limited with the existing limiter. Forced password change on first login.
- API: `/api/vendor/*` — every query filters by the token's `vendor_id` (no cross-vendor reads; tested).
- Hosting: served on the same public route as /m (whatever edge /m uses). `isPublicPath` gains `/v/login` + `/api/vendor/auth/*` only.
- Admin: Settings → Vendors → vendor row → **Users** (create, deactivate, reset password). New access action `vendors:manage-users`.

## 10. Permissions (deny-by-default catalog)

- `workshop` module actions: `quotation:set-markup`, `quotation:send-customer` (CCE, manager).
- Approval rights come from the workflow processes (CCE group, manager), not new grants.
- `settings` action `vendors:manage-users` (admin_team, super_admin).
- Seed script `scripts/seed-vendor-portal-permissions.ts` — run per env after sign-off.

## 11. Legacy `/q/<token>` link

Keep working during rollout (fix the proxy bug). Once vendors are on accounts, Settings toggle to stop minting new links. Existing tokens expire naturally.

## 12. Testing

- Unit: routing threshold (999.99 / 1000.00 / 1000.01, supplementary cumulative), markup maths + factor whitelist, vendor DTO never exposes markup, vendor scoping on every `/api/vendor` route, amend/withdraw state machine, vendor-name resolution.
- Integration (mocked pool): submit → instance on the right process; amend cancels + restarts; Ready to Return moves both job rows.
- E2E (Playwright, UAT): vendor login → submit → CCE approve → markup → PDF → Ready to Return → lane.

## 13. Rollout

1. `npx tsx scripts/add-vendor-portal.ts` (dev/UAT DB), SSMS T-SQL mirror on PROD.
2. Seed GB_QUOTA_MGR + permissions (sign-off first).
3. Push + rebuild. Admin creates vendor users; legacy links keep working.

## 14. Resolved questions (2026-10-19, recommendations accepted)

- Q1 Manager step → **ROLE `manager`** (Ben the only manager; delegation via the engine's delegates). Need Ben's FleetOps login to hold the `manager` role.
- Q2 Vendor username → **their email address**.
- Q3 Supplementary threshold → **cumulative** approved + new subtotal of the job.
- Q4 Vendor sees the CCR's photos and remarks for the vehicle, **read-only**.
- Q5 Vendor may enter an **optional estimated ready date** when authorised.

## 15. Security & robustness (threat model)

| Threat | Control |
|---|---|
| Credential stuffing / brute force | Rate limit per IP **and** per username (`checkRateLimit`), progressive lockout: 5 fails → 15 min lock stored on the user row (`failed_logins`, `locked_until`); constant-time bcrypt compare even for unknown users (dummy hash) so timing doesn't reveal valid usernames; generic "Invalid username or password". |
| Weak passwords | Min 12 chars, not equal/containing username, checked against a small common-password list; Admin-set temporary password forces change on first login. |
| Session theft | JWT in **httpOnly, Secure, SameSite=Strict** cookie `fleetops_vendor`, path `/`, 7-day absolute lifetime; `credential_version` + `active` re-checked against DB on every request (deactivate/reset = instant revoke); logout clears cookie. Token `type: 'vendor'` + own secret `VENDOR_JWT_SECRET` (isolation asserted at startup like web/mobile). |
| CSRF (cookie auth) | SameSite=Strict + `Origin`/`Host` match check on every mutating `/api/vendor/*` request + JSON-only bodies (`Content-Type: application/json` required; multipart only on the upload route with the same Origin check). |
| IDOR / cross-vendor reads | Every repository function takes `vendorId` from the verified token as a mandatory first argument and filters in SQL (`WHERE vendor_id = @vendorId`); no route accepts a vendor id from the client. Contract tests assert a second vendor gets 404 (not 403) on every route. |
| Markup / customer-price leakage | Vendor DTOs built by an allow-list mapper (`toVendorQuotationDto`) — never spread DB rows; a test fails if any key matching /markup|customer/ appears in vendor responses. |
| Price / total tampering | Server recomputes every line total, subtotal, GST and total from quantity × unit price (`computeQuotationTotals` + `money.ts`); client totals ignored. Caps: 50 lines, qty ≤ 99,999, unit ≤ 9,999,999.99, 2 dp. |
| Race: vendor amends while approver approves | **Cancel first**: amend/withdraw call the engine's system `cancelForObject` *before* touching lines; if the instance was already decided the vendor gets 409 "just decided — reload". Only then, in one transaction with `UPDLOCK` on the quotation row and a `revision` guard (`WHERE id=@id AND vendor_id=@v AND revision=@rev`), lines are replaced and a new approval starts. An approver can therefore never approve lines they did not see. A crash between steps leaves PENDING without an instance; a 10-minute reconciler restarts it. |
| Double submit / retries | Client sends `Idempotency-Key` (UUID) on submit/amend/ready-return; stored on `quotation_revisions.idempotency_key` (unique per quotation) — replay returns the first result. |
| Malicious uploads (vendor PDF/photos) | Magic-byte sniffing (not just MIME header), allow-list pdf/jpg/png/webp/heic, 15 MB cap, stored under `/uploads/vendor/<vendorId>/<uuid>.<ext>` (stored-URL rule `^/uploads/`), served with `Content-Disposition: attachment` for PDFs and `X-Content-Type-Options: nosniff`. |
| XSS / injection | React escaping only (no `dangerouslySetInnerHTML`), zod on every body/param, all SQL parameterised, PDF text via pdf-lib (no HTML rendering). |
| Privilege boundary | Vendor JWT rejected by web + /m middleware and vice versa (type claim + separate secrets); `/v` pages carry strict CSP (`default-src 'self'`, no inline script beyond Next nonce), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. |
| Enumeration of jobs | Job ids in vendor URLs are opaque (existing cuid) and always vendor-scoped. |
| Audit | Every vendor action (login ok/fail, submit, amend, withdraw, ready-return, password change) → `logAudit` with vendor user id, IP, user-agent; Admin actions on vendor users audited too. |
| Notification failure | Email/socket side-effects are fire-and-forget **after commit**, each `.catch(console.error)`; never roll back the business write. |
| Robustness | All multi-row writes in one transaction; migrations idempotent; feature no-ops until schema exists (`hasVendorPortalSchema`, cached true-only, same pattern as Early Job); no N+1 on lists (single query with paging, max 50/page). |

## 16. "Outstanding" experience (in scope)

- **Live job timeline** on vendor and CCE screens: Released → Quoted → (Amended r2) → Approved by … → Authorised → Ready to Return, with times (SGT) and who.
- **Revision diff for approvers**: amended quotes show line-by-line changes (added / removed / price ↑↓) so CCE/Ben approve what changed, not re-read everything.
- **Approver context card**: vehicle, customer, vendor's turnaround and approval rate, job's cumulative spend vs threshold, CCR photos — one screen, approve/reject with reason.
- **Markup editor**: per-line ×1.3 / ×1.5 toggles with live customer total, margin shown to staff only, "apply ×1.3 to all labour / ×1.5 to all parts" shortcuts (still per-line values).
- **Draft autosave** for vendors (server-side draft on the AWAITING_VENDOR quotation; survives device switch) + line templates from the vendor's last 20 descriptions.
- **Vendor home KPIs**: jobs awaiting quote, pending approval, authorised, average approval time.
- Real-time refresh: CCE/Traffic screens update via existing socket events; vendor portal polls 30 s while a quote is pending.
