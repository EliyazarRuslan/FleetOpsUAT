# Maximo work-order sync — M1 design (FleetOps side)

**Date:** 2026-11-20 · **Branch:** `feat/maximo-two-way` (off `uat/main` a2900637) · **Phase:** 2.6, milestone M1
**Source brief:** `MX Project/FleetOps/docs/maximo-two-way-brief-2026-11-04.md` (requirements R1–R19, owner decisions 2026-11-04)
**Status:** design for review. Nothing here talks to Maximo; that is M2, after the M0 checks.

## 1. Goal

When a workshop quotation gets its **final approval**, FleetOps makes sure one Maximo work order exists for
that workshop job and shows the approved total and quotation references. A later supplementary quotation
updates the same work order. FleetOps reads the work order's status back and reports anything that does not
line up.

M1 builds everything on the FleetOps side and proves it against a **mock Maximo**. M2 replaces three
functions with real calls.

## 2. Owner decisions this design follows (2026-11-04)

- The work order is created when the workshop quotation is approved by CCE / Manager — not when the job is
  created or checked in.
- The approved total and quotation reference go onto the work order; supplementary quotations update the
  same work order. No PO / PR before 1 Mar 2027.
- Work-order create and status sync are inside the 1 Mar 2027 gate.
- Site and asset are never guessed: take them from the asset; block when the asset does not resolve to
  exactly one.
- FleetOps reflects the Maximo status it reads back. It does not close or drive the work order (brief Q10).
- No inbound calls from Maximo to FleetOps before 1 Mar (brief Q8).

## 3. Approach: keep the work order in step with the approved quotations

FleetOps does not send a message per approval. For each workshop job it compares two things, every minute:

- **what is approved now** — a signature of the job's approved quotations (how many, summed vendor cost,
  summed total, newest quotation, revisions);
- **what Maximo was last told** — the signature stored when the work order was last written.

If they differ, the job is synced: create the work order if there is none, otherwise update it. The sync is
safe to repeat, needs no ordering, and repairs itself if a step is lost.

Why not a message queue fed from the approval code:

- Approval happens in four places (workflow engine, the old inline route, the generic workflow routes, the
  mobile routes). A hook in each can be missed; the brief names "missed hooks" as a risk.
- A hook inside the approval transaction means changing the workflow engine or its quotation projector,
  which are protected. This design changes neither.
- Reading committed state cannot lose an approval, whichever route made it.

Cost: up to one minute between approval and the push (brief default: within 5 minutes).

## 4. What is built

### 4.1 Switches (server env; nothing runs unless set)

| Variable | Values | Meaning |
|---|---|---|
| `MAXIMO_SYNC_MODE` | `off` (default), `mock`, `live` | `off`: no reads, no writes. `mock`: full loop, nothing leaves FleetOps. `live`: real Fabric reads; real Maximo writes arrive in M2 — until then every job is held with `GATEWAY_NOT_CONFIGURED`. |
| `MAXIMO_SYNC_START_AT` | `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` (SGT) | Only jobs with a quotation approved at or after this are picked up. Unset = nothing is picked up. Stops old approvals from creating work orders on the day it is switched on. |
| `MAXIMO_SYNC_PILOT_VENDOR_IDS` | comma list of `fc_vendors.id` | Empty = all jobs. Set = only jobs of these workshops (the M4 pilot). |
| `MAXIMO_SITE_IDS` | comma list, default `GBCR` | Maximo site(s) a FleetOps vehicle may belong to. One place to change if M0 says `GBE`. |
| `MAXIMO_ALERT_EMAILS` | comma list | Who gets alerts. Empty = alerts are only logged. |
| `NEXT_PUBLIC_MAXIMO_SYNC_ENABLED` | `true` / off | Lists the Settings section (needs a rebuild, like the other features). |

### 4.2 Tables (new, created only; nothing existing is altered)

- **`fc_maximo_work_orders`** — one row per workshop job being kept in step: sync state (`PENDING`,
  `SYNCED`, `HELD`, `FAILED`), reason, attempts, next attempt time, lease, the two signatures, what was
  pushed (vendor cost, total, when), the work order (`wonum`, `siteid`, `assetnum`, how it came to be:
  `CREATED` / `ADOPTED` / `MOCK`), and the status read back from Maximo.
- **`fc_maximo_sync_log`** — append-only history: every create, adopt, update, hold, retry, failure and
  manual retry, with who and when.

Prerequisite: the vendor-portal schema (`quotations.revision`, `workshop_jobs.vendor_id`). The migration
refuses to run without it.

Existing columns written: `workshop_jobs.work_order_number` (only when blank — no app code writes it today)
and `quotations.wo_num` (only when blank — owner approved 2026-11-20, §8).

### 4.3 The sync, per job

1. Load the job, its plate and its approved quotations in one read.
2. No approved quotation → **held** (`NO_APPROVED_QUOTATION`); a person looks.
3. No work order yet:
   - the job is cancelled → **held** (`JOB_CANCELLED`); a job that already has a work order is still updated,
     and a completed job is still created (owner to confirm);
   - the job already carries a work-order number FleetOps did not put there → **held** (`EXISTING_WO_NUMBER`);
   - resolve the Maximo asset for the plate: exactly one asset at the configured site(s), else **held**
     (`ASSET_NOT_FOUND`, `ASSET_AMBIGUOUS`, `PLATE_MISSING`);
   - ask Maximo for a work order whose `EXTERNALREFID` is this job's id. Found → **adopt** it (this is what
     makes a crash between "Maximo created it" and "FleetOps saved it" harmless). Not found → **create**;
   - save the number: the link row, the job's work-order number, blank quotation `wo_num` values.
4. Work order exists and the signature differs → **update** it.
5. Record what was pushed; the stored signature becomes exactly what was pushed, never what a newer sweep saw.

Failures:

| Kind | Example | What happens |
|---|---|---|
| Data / setup | asset not found, gateway not configured | **Held.** Re-checked every 30 minutes and on manual retry. One alert. |
| Temporary | timeout, Maximo or Fabric down | Retry after 1, 2, 5, 15, 30, then 60 minutes. After 12 tries → **failed**. |
| Rejected | Maximo refuses the work order | **Failed** at once. One alert. Manual retry only. |

A new approval on a held or failed job queues it again from zero.

### 4.4 What goes on the work order

FleetOps builds one wire-neutral description of the work order; the M2 adapter maps it to Maximo fields.

- `externalRefId` = `workshop_jobs.id`
- `siteid`, `assetnum`, plate
- short description (≤ 100 characters): `FleetOps <repair type> · <plate> · <workshop>`
- long description: one line per approved quotation (reference, original / supplementary, vendor cost, GST,
  total, approval date) and the running total
- vendor cost (before GST) and total (with GST), as decimal text — never floats
- work type: `SERVICING` → `PM`, everything else → `CM` (brief Q5; M0 confirms)
- agreement and customer as found on the asset; mileage in; workshop / vendor name

The customer price (marked-up) is never sent.

### 4.5 Reading status back

Every 5 minutes: for work orders not yet closed or cancelled, read `status` and `statusdate` (Fabric in
`live`, memory in `mock`) and store them on the link row. FleetOps job status is **not** changed.

### 4.6 Watching it

- **Alerts** by email when a job becomes held or failed (once per problem).
- **Hourly check** (08:00–18:00, Mon–Sat): held and failed jobs, jobs pending too long, work orders Fabric
  has not shown within 24 hours, work orders cancelled in Maximo while the job is active, a status reader
  that has not succeeded for 2 hours, and a job re-synced more than 5 times in a day. One email when the
  list changes — not every hour.
- **Settings → Maximo Sync** (super_admin): mode (with a clear "Mock — nothing is sent to Maximo" banner),
  counts, the problem list with plain reasons and **Retry**, recent activity.
- Sync freshness rows on the existing Data Sync page.

### 4.7 Tools for M0

`scripts/maximo-asset-probe.ts` (read-only, Fabric): resolve one plate, or summarise how many fleet plates
resolve to exactly one / none / several Maximo assets. Answers the brief's "wrong asset" risk on real data.

## 5. Rules that hold everywhere

1. `MAXIMO_SYNC_MODE=off` → no database read, no write, no email, API 404. The three scheduled jobs return
   on their first line.
2. Tables missing → the same no-op (probe cached once true, as in the other Phase 2 modules).
3. A scheduled job never throws.
4. No change to `src/server/workflow/**`, the approval routes, `proxy.ts`, the vehicle masters or `fc_vendors`.
5. Money is `DECIMAL(12,2)` SGD and travels as decimal text.
6. Reads on the read pool, writes on the write pool; every SQL value is a parameter.
7. Mock work orders are marked (`origin = 'MOCK'`, numbers start `MOCK-`). In `live` mode a job with a mock
   link is **held** (`MOCK_LINK`), never updated. Mirror: in `mock` mode a job with a real link is **held**
   (`LIVE_LINK`), and each mode's status reader reads only its own kind of link.
8. No inbound endpoint is opened.

## 6. Not in M1

- Any real Maximo call (M2), Maximo configuration, the HTTP adapter.
- The inbound webhook stubs, `fc_integration_messages`, the `proxy.ts` exemption — not needed while there
  is no inbound path (brief Q8).
- One hook across the six workshop-job creation paths — the trigger is now quotation approval, so job
  creation is not involved.
- `assetnum` / `siteid` columns on the vehicle masters — the asset and its agreement are read from Fabric at
  the moment of sync, which is fresher and touches no protected table.
- A Maximo company code on vendors — no requirement uses it yet; the workshop name goes in the description.
- Maximo status driving FleetOps job status; accident, damage or pre-open pushes; cancelling a work order;
  finding Maximo work orders FleetOps does not know (needs M0 facts about `EXTERNALREFID` use).

## 7. Changes from the brief's M1 list

| Brief M1 item | This design | Why |
|---|---|---|
| Outbox in `fc_integration_messages` | Keep-in-step table per job | No message can be lost or duplicated; no ordering; that table has no retry, lease or uniqueness columns and was never migrated. |
| Funnel six job-creation paths through one hook | Dropped | Trigger moved to quotation approval (owner decision). |
| `proxy.ts` exemption, run inbound-messages migration | Dropped | No inbound path before 1 Mar. Leaving it closed is the safe default. |
| `assetnum` + `siteid` on vehicles | Live lookup in Fabric | Fresher (agreement must be current), no schema change on the vehicle masters. |
| `mx_company` on `fc_vendors` | Deferred | Nothing consumes it. |
| Backfill `quotations.wo_num` | Kept, blank-only | Owner approved 2026-11-20 (§8). |

## 8. Needs the owner's OK

1. **Writing `quotations.wo_num`** when blank, once the work-order number is known — **approved by the owner 2026-11-20, blank-only.** It is a reference
   column, not approval state, and two existing routes already edit it — but the quotations table belongs to
   an approval-bearing entity, so it is asked rather than assumed. If not approved, the number still shows on
   the workshop job; quotation lists would need a small read change instead.
2. **Running the migration** (`scripts/add-maximo-sync.ts`) on dev/UAT, and later PROD.

## 9. What M2 needs from M0

Synchronous work-order create that returns `WONUM` (object structure or OSLC); the exact fields for
estimate / long description; the integration user; the site (`GBCR` or `GBE`); work types and initial
status; whether the agreement is sent or defaulted from the asset; whether `EXTERNALREFID` is free; Fabric
lag for `WORKORDER`.

## 10. Test approach

Unit tests with injected fakes for every branch of the sync (create, adopt after a crash, update, each hold,
retry, exhaust, reject), SQL-shape tests for the store, an off-switch contract test (no pool call), route
tests (auth, 404 when off, same-origin, audit), component tests for the Settings section. No test touches a
real database. Gates: lint, typecheck, full suite, production build, react-doctor 100.
