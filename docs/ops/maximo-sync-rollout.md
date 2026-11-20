# Maximo work-order sync — rollout runbook

Branch `feat/maximo-two-way` · design `docs/superpowers/specs/2026-11-20-maximo-wo-sync-design.md`
(Phase 2.6, milestone M1). Written 2026-11-20.

> **Nothing in this runbook runs against a live database without sign-off.** The migration, the
> environment variables and the rehearsal each need the owner's explicit sign-off for **each**
> environment (AGENTS.md → Migrations).
>
> **Nothing in this feature has ever run against a real database.** It was built and tested against a
> mocked pool only. The UAT mock rehearsal (§5) is the first time its SQL runs anywhere. Expect to find
> small problems there, and watch for them (§5).

## 1. What ships

- When a workshop quotation gets its **final approval**, FleetOps makes sure **one Maximo work order**
  exists for that workshop job. It carries the approved total and the quotation references.
- A later **supplementary quotation** updates the same work order.
- FleetOps **reads the work order's status back** and stores it. It does not change the job's status.
  It never closes or cancels a work order.
- Every minute FleetOps compares "what is approved now" with "what Maximo was last told". If they
  differ, it creates or updates the work order. It is safe to repeat, and it repairs itself if a step
  is lost.
- **Settings → Maximo Sync** (super_admin): the mode, counts, the problem list with plain reasons and a
  **Retry** button, and recent activity.
- Three scheduled jobs (§4) and two rows on **Settings → Data Sync** (`maximo-wo-sync`,
  `maximo-wo-status`, plus `maximo-reconcile`).
- **This milestone sends nothing to Maximo.** Mock mode keeps everything inside FleetOps. Live mode reads
  the real Maximo (through Fabric) but cannot write until M2 (§9): every job is held.

Not in this milestone: any real Maximo call, any inbound call from Maximo, a purchase order or request,
status driving the FleetOps job.

## 2. Prerequisites

- The **vendor-portal schema** is migrated (`scripts/add-vendor-portal.ts`): the migration refuses to
  run without `quotations.revision` and `workshop_jobs.vendor_id`.
- For `live` mode only: the Fabric connection used for asset lookups works (`maxdb`).
- The **owner approved, on 2026-11-20, writing `quotations.wo_num` only when it is blank.** That is the
  only existing column besides `workshop_jobs.work_order_number` (also blank-only) that the sync writes.
- **The migration itself is not approved yet for any environment.**

## 3. Environments

| Step | dev | UAT | PROD |
|---|---|---|---|
| Prerequisites (§2) confirmed | pending | pending | **pending** |
| Migration `scripts/add-maximo-sync.ts` (DDL only) | pending | pending | **pending** — `--print-tsql` + SSMS |
| Env variables set (§3 Variables) | pending | pending | **pending** |
| Rebuild (for the Settings section) | pending | pending | **pending** |
| Mock rehearsal (§5) | pending | pending | not planned |
| Pilot (M4, live) | not planned | not planned | **pending** |

dev and UAT may share one database. If they do, the migration and every mock link made on one is
seen by the other; only the env variables and the build are separate. Check before you start.

### Migration (dev / UAT)

```bash
npx tsx scripts/add-maximo-sync.ts            # dry run: lists the statements, reads whether the schema is present
npx tsx scripts/add-maximo-sync.ts --apply    # runs the DDL
```

Creates two tables and their indexes:

- `fc_maximo_work_orders` — one row per workshop job being kept in step;
- `fc_maximo_sync_log` — append-only history, with `IX_fc_maximo_sync_log_job` and `IX_fc_maximo_sync_log_at`.

Every statement starts with `IF`, so a re-run does nothing. **Nothing existing is altered, updated or
dropped**, and there is no seed step. The script reads `.env.local` first, then `.env`. The dry run
opens a read connection.

### Migration (PROD)

The dev Mac cannot SQL-login to PROD. Print the T-SQL and give it to the DBA:

```bash
npx tsx scripts/add-maximo-sync.ts --print-tsql > maximo-sync.sql
```

`--print-tsql` opens no connection. Run the file in SSMS with **SQLCMD mode ON** (Query → SQLCMD Mode):
it starts with `:on error exit`, so a missing prerequisite stops the run at its guard.

### Variables

Set these in the server environment of the **web and socket (scheduler)** processes. UAT reads `.env`,
not `.env.local`.

| Variable | Values | Meaning |
|---|---|---|
| `MAXIMO_SYNC_MODE` | `off` (default), `mock`, `live` | `off`: nothing reads, writes or emails. `mock`: the whole loop runs, nothing leaves FleetOps. `live`: real reads; until M2 every job is held (`GATEWAY_NOT_CONFIGURED`). Anything else counts as `off`. |
| `MAXIMO_SYNC_START_AT` | `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` (Singapore time) | Only jobs with a quotation approved **at or after** this time are picked up. **Unset means nothing is picked up.** It stops old approvals from creating work orders on the day you switch on. |
| `MAXIMO_SYNC_PILOT_VENDOR_IDS` | comma list of vendor ids | Empty: all workshops. Set: only these workshops. |
| `MAXIMO_SITE_IDS` | comma list, default `GBCR` | The Maximo site(s) a vehicle may belong to. M0 may say `GBE`. |
| `MAXIMO_ALERT_EMAILS` | comma list | Who gets alert and hourly-check emails. Empty: alerts are only written to the log. |
| `NEXT_PUBLIC_MAXIMO_SYNC_ENABLED` | `true` | Shows the Settings section. Read at **build** time: set it, then **rebuild** (a restart is not enough). |

## 4. The three scheduled jobs

They are listed on the cron settings page in **every** environment and **do nothing while the mode is
off** (they return on their first line).

| Job | Runs | Does |
|---|---|---|
| Maximo Work-Order Sync | every minute | marks changed jobs, then creates, adopts or updates work orders (up to 20 jobs, 45 seconds per run) |
| Maximo Work-Order Status Reader | every 5 minutes | reads the status of work orders that are not closed or cancelled |
| Maximo Reconciliation | hourly, 08:00 to 18:00, Mon to Sat | looks for problems and emails **one** message when the list changes |

## 5. Mock rehearsal on UAT (first run — read this)

**This is the first time any of this SQL executes.** The tests used a mocked pool. So:

- Do the rehearsal when someone can watch it, not at the end of the day.
- For the **first ten minutes**, watch the **scheduler (socket) process log** for lines starting
  `[maximo]`. Any such line is an error (for example a column or table the code expects that is not
  there). Send it to the developer.
- A **healthy first run**: no `[maximo]` error lines, and a **`maximo-wo-sync` row appears on
  Settings → Data Sync** with status OK and a message like `marked 0 · synced 0 · held 0 · retried 0 · failed 0`.
- The **Settings → Maximo Sync screen has not been looked at in a browser yet** (it needs the tables).
  During the first rehearsal, open it at **phone width** as well as on a desktop and report anything that
  is cut off or unreadable.

Steps:

1. Owner signs off the UAT migration. Run it (§3). Dry run first, then `--apply`.
2. Set in the UAT environment: `MAXIMO_SYNC_MODE=mock`, `MAXIMO_SYNC_START_AT=<now, e.g. 2026-11-23T09:00>`,
   `MAXIMO_ALERT_EMAILS=<your address>`, and `NEXT_PUBLIC_MAXIMO_SYNC_ENABLED=true`.
3. **Rebuild**, then restart the **socket and web** processes. Pushing code alone does not deploy.
4. Open Settings → **Maximo Sync**. A banner says **"Mock — nothing is sent to Maximo"**. Counts are zero.
5. Approve a vendor quotation (final approval) on a UAT workshop job that has a plate.
6. Within about a minute: the job shows a work-order number starting **`MOCK-`**, and the quotation's
   work-order number is filled if it was blank. Settings → Maximo Sync shows the job as synced.
7. Approve a **supplementary** quotation on the same job. The same `MOCK-` number stays; recent activity
   shows an update.
8. Try a job with no plate or a hand-typed work-order number: it should be **held** with the reason shown
   (§7), and one alert email arrives. Press **Retry** after fixing the cause.
9. When done: set `MAXIMO_SYNC_MODE=off`, restart (§10), and remove the mock links if the database will
   ever go live (§6).

Mock work orders live in the scheduler process memory. A restart forgets them, but the links in the
database stay, so a later change to a linked job simply updates the same `MOCK-` number.

## 6. Removing mock links before going live

Mock links carry `origin = 'MOCK'`, and their numbers start `MOCK-`. Live mode never touches Maximo for
a mock link: it **holds** the job (`MOCK_LINK`, reason shown on the screen). To clear them, run these
four statements **in this order**, each on its own:

```sql
DELETE FROM fc_maximo_sync_log WHERE workshop_job_id IN (SELECT workshop_job_id FROM fc_maximo_work_orders WHERE origin = 'MOCK');
```

Removes the history rows of the jobs whose link is a mock one (do this first, while the links still say which jobs they are).

```sql
UPDATE workshop_jobs SET work_order_number = NULL WHERE work_order_number LIKE 'MOCK-%';
```

Clears the fake work-order number from the workshop jobs.

```sql
UPDATE quotations SET wo_num = NULL WHERE wo_num LIKE 'MOCK-%';
```

Clears the fake work-order number from the quotations.

```sql
DELETE FROM fc_maximo_work_orders WHERE origin = 'MOCK';
```

Removes the mock links themselves, so live mode starts those jobs fresh.

**Warnings**

- These are **only for a database that has only ever run in mock mode.** Never run them on a database
  that has made live links: live links have `origin` `CREATED` or `ADOPTED`, and they are not touched,
  but check the first line of the result (`SELECT COUNT(*) ... WHERE origin = 'MOCK'`) before you delete.
- They **need the owner's sign-off** like any other change to live data.
- If you skip them, nothing is damaged: live mode holds each mock link it finds (reason **"This link was
  made in test mode and does not exist in Maximo."**) and does not touch Maximo for it.

## 7. Hold reasons and what to do

A held job is re-checked every 30 minutes and on **Retry**. One alert email is sent when it becomes held.

| Reason shown | What to do |
|---|---|
| The job has no vehicle plate, so there is no vehicle to raise the work order against. | Add the plate to the workshop job, then press Retry. |
| No vehicle with this plate was found in Maximo. | Check the plate spelling in FleetOps. If it is right, ask the Maximo team whether the vehicle exists as an asset at the site. Retry afterwards. |
| More than one vehicle in Maximo matches this plate, so it cannot be chosen automatically. | Ask the Maximo team to remove or retire the duplicate asset. Retry afterwards. FleetOps never guesses. |
| The job already carries a work order number that was typed in by hand, so it needs a person to confirm the link. | Check that the number really belongs to this job in Maximo. If not, clear it on the job. Then Retry. |
| The job has no approved quotation yet. | Nothing to do until a quotation is finally approved. A new approval queues the job again by itself. |
| The workshop job could not be found. | The job was deleted or its id changed. Check it in FleetOps. Usually no action: ignore it, or tell the developer. |
| The connection to Maximo is not switched on yet, so nothing can be sent. | Expected in `live` mode until M2. Do not retry. Switch to `mock` for rehearsal, or wait for M2. |
| This link was made in test mode and does not exist in Maximo. | Remove the mock links (§6), then Retry. |

**Alert emails**

| Subject says | Meaning | What to do |
|---|---|---|
| a work order is on hold | a data or setup reason from the table above | follow the reason, then Retry |
| a work order failed | Maximo refused it, or a temporary fault went on for 12 tries (waits of 1, 2, 5, 15, 30 then 60 minutes) | read the reason; fix it; press Retry. A rejected order is not retried automatically |
| the hourly check (one email when the list changes) | held or failed jobs, jobs pending too long, work orders Fabric has not shown within 24 hours, work orders cancelled in Maximo while the job is active, a status reader that has not succeeded for 2 hours, a job re-synced more than 5 times in a day | open Settings → Maximo Sync and work down the list |

A new approval on a held or failed job queues it again from zero.

## 8. Known limits

- Up to **one minute** passes between an approval and the push.
- If a job **fails for good** while a new approval arrives during the same push, it waits for a **manual
  Retry**. An alert email is sent.
- A super_admin can re-send an already-in-step job with a hand-made request. It is harmless: an
  unchanged update.
- The Data Sync page only shows a sync as **stale after 24 hours**. The hourly check emails within
  **15 minutes** of a stuck sync.
- Nothing is written to Maximo before M2.

## 9. What M2 changes

M2 is the real connection. It needs the M0 checks first.

- The real gateway **replaces `src/server/maximo/gateway.live.ts`** (find, create, update). The status
  reader and the asset lookup already use Fabric.
- Its **request timeout must be well under the 120-second claim lease.** If a create is slower than the
  lease, a second run can claim the same job and **send the create twice**.
- On update FleetOps sends **no agreement and no customer** (it does not re-read the asset). The M2
  adapter **must not blank those fields** on the work order.
- M0 must confirm:
  - Maximo `asset.status` is **never empty** (the asset lookup skips assets with no status);
  - the **site** (`GBCR` or `GBE`);
  - whether **`EXTERNALREFID` is free** to hold the FleetOps job id.
- Also from M0: a synchronous create that returns the work-order number, the fields for the estimate
  and long description, the integration user, work types, and the Fabric lag for work orders.

## 10. How to switch off

Set `MAXIMO_SYNC_MODE=off` (or remove it), then **restart the socket and web processes**. Nothing else
is needed. The jobs return at once, the routes answer 404, and the Settings section shows nothing.
Links already made stay as they are; they are picked up again when the mode is switched back on.
