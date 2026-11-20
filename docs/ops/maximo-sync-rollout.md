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
- Three scheduled jobs (§4), and three rows on **Settings → Data Sync**, shown under their raw names:
  `maximo-wo-sync` and `maximo-wo-status` are linked to their scheduled jobs (a disabled job is flagged
  on the row); `maximo-reconcile` is not linked to a job, and reads **Stale** on Monday mornings until
  08:00 because the hourly check does not run on Sundays.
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

**Only one scheduler in mock mode per database.** If dev and UAT share one, run mock mode on **UAT**
(where the rehearsal happens) and keep `MAXIMO_SYNC_MODE=off` on dev. Two mock schedulers each keep their
own in-memory Maximo, so one cannot find a work order the other made, and the rehearsal can no longer
show that a retried job adopts its work order instead of creating a second one.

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
it starts with `:on error exit`, so a missing prerequisite stops the run at its guard. If the DBA runs it
with `sqlcmd.exe` instead, add **`-I`** (QUOTED_IDENTIFIER ON): the filtered unique index cannot be created
without it. SSMS sets it by default.

### Variables

Set these in the server environment of the **web and socket (scheduler)** processes. UAT reads `.env`,
not `.env.local`.

| Variable | Values | Meaning |
|---|---|---|
| `MAXIMO_SYNC_MODE` | `off` (default), `mock`, `live` | `off`: nothing reads, writes or emails. `mock`: the whole loop runs, nothing leaves FleetOps. `live`: real reads; until M2 every job is held (`GATEWAY_NOT_CONFIGURED`). Anything else counts as `off`. **Never set `mock` on PROD**: it stamps `MOCK-` numbers on real jobs and quotations that vendors see. |
| `MAXIMO_SYNC_START_AT` | `YYYY-MM-DD`, `YYYY-MM-DDTHH:mm` or `YYYY-MM-DDTHH:mm:ss` (Singapore time) | Only jobs with a quotation approved **at or after** this time are picked up. **Unset, or not a real date or time (for example `2027-02-30` or `25:00`), means nothing is picked up.** It stops old approvals from creating work orders on the day you switch on. The Settings screen shows it in full, e.g. `2027-01-04T00:00:00`. |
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

**First-run watch list.** These statements have only ever been read, never run. If one fails, the
scheduler log shows a `[maximo] sync run failed:` line **every minute** (a statement that runs per job,
such as the log write, shows as `[maximo] sync of job … failed` or `[maximo] could not record the outcome`
instead; the status reader shows `[maximo] status poll failed:` every 5 minutes), and the
`maximo-wo-sync` (or `maximo-wo-status`) row on Settings → Data Sync turns to **Error**. Copy the full
line to the developer.

- the start-date cast in the sweep (`CAST(@startAt AS DATETIME2)`, now always sent as
  `YYYY-MM-DDTHH:mm:ss`);
- `READPAST` in the claim, if the database has `READ_COMMITTED_SNAPSHOT` (snapshot isolation) switched on;
- the two `OPENJSON` statements: the pilot-workshop filter in the sweep and the status save (`OPENJSON`
  needs database compatibility level 130 or higher — an "Invalid object name 'OPENJSON'" error means it
  is lower);
- the log table's column named `at` (legal T-SQL, but also an ODBC keyword).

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
8. **Hold → alert → Retry.** Every job has a plate, and nothing in the app writes or clears
   `workshop_jobs.work_order_number`, so plant a test number by SQL on **one chosen UAT job** before
   approving its quotation. Find the job id (a job with a quotation awaiting final approval and no
   work-order number):

   ```sql
   SELECT wj.id, v.vehicle_number, wj.status, wj.work_order_number
   FROM workshop_jobs wj JOIN vehicles v ON v.id = wj.vehicle_id
   WHERE v.vehicle_number = '<plate>';
   ```

   Plant the test number:

   ```sql
   UPDATE workshop_jobs SET work_order_number = 'TEST-HOLD-1'
   WHERE id = '<job id>' AND (work_order_number IS NULL OR work_order_number = '');
   ```

   Approve the quotation (final approval). Within about a minute the job is **held** with the reason
   "The job already carries a work order number that was typed in by hand, so it needs a person to confirm
   the link.", and **one** alert email arrives. Then clear the test number:

   ```sql
   UPDATE workshop_jobs SET work_order_number = NULL
   WHERE id = '<job id>' AND work_order_number = 'TEST-HOLD-1';
   ```

   Press **Retry** on Settings → Maximo Sync. Within about a minute the job is synced with a `MOCK-` number.
   **Known limit:** this hold can only be cleared by SQL today (§8).
9. When done: set `MAXIMO_SYNC_MODE=off`, restart (§10), and remove the mock data if the database will
   ever go live (§6).

Mock work orders live in the scheduler process memory. A restart forgets them, but the links in the
database stay, so a later change to a linked job simply updates the same `MOCK-` number.

## 6. Removing mock data before going live

**Only for a database that has only ever run in mock mode.** It is irreversible and needs the owner's
sign-off like any other change to live data.

1. **Switch the scheduler off first.** Set `MAXIMO_SYNC_MODE=off` in the web and socket environments and
   restart **both** processes (§10). A running mock scheduler would keep writing while you delete — it can
   re-stamp a `MOCK-` number or re-create a link row between two statements.
2. **Pre-check.** Run:

   ```sql
   SELECT origin, sync_status, COUNT(*) AS n FROM fc_maximo_work_orders GROUP BY origin, sync_status;
   ```

   **Stop if any row has `origin` `CREATED` or `ADOPTED`**: that database has made real links, and this
   section is not for it. Ask the developer.
3. **Clear everything, in one transaction:**

   ```sql
   SET XACT_ABORT ON;
   BEGIN TRAN;
   UPDATE workshop_jobs SET work_order_number = NULL WHERE work_order_number LIKE 'MOCK-%';
   UPDATE quotations SET wo_num = NULL WHERE wo_num LIKE 'MOCK-%';
   DELETE FROM fc_maximo_sync_log;
   DELETE FROM fc_maximo_work_orders;
   COMMIT;
   ```

   If any statement fails, `XACT_ABORT` rolls the whole transaction back and nothing has changed.

Why **both** tables are emptied, not only the mock links:

- `fc_maximo_work_orders`: a mock-era row that never got a link (held, failed or pending) is already
  tracked, and a tracked row is picked up on the first live run **regardless of the start date and the
  pilot list** — it would get a real work order.
- `fc_maximo_sync_log`: its mock-era history would show on the Settings screen as recent activity, and
  its updates would count towards the hourly check's "re-synced more than 5 times in a day".

If a mock link is ever left behind, nothing is damaged: live mode holds each mock link it finds (reason
**"This link was made in test mode and does not exist in Maximo."**) and does not touch Maximo for it.

## 7. Hold reasons and what to do

A held job is re-checked every 30 minutes and on **Retry**. One alert email is sent when it becomes held
(except "not switched on yet", below).

| Reason shown | What to do |
|---|---|
| The job has no vehicle plate, so there is no vehicle to raise the work order against. | Add the plate to the workshop job, then press Retry. |
| No vehicle with this plate was found in Maximo. | Check the plate spelling in FleetOps. If it is right, ask the Maximo team whether the vehicle exists as an asset at the site. Retry afterwards. |
| More than one vehicle in Maximo matches this plate, so it cannot be chosen automatically. | Ask the Maximo team to remove or retire the duplicate asset. Retry afterwards. FleetOps never guesses. |
| The job already carries a work order number that was typed in by hand, so it needs a person to confirm the link. | Check that the number really belongs to this job in Maximo. No screen can change that number today: clearing it needs SQL on the job (as in §5 step 8) and the owner's sign-off. Then Retry. |
| The job has no approved quotation yet. | Nothing to do until a quotation is finally approved. A new approval queues the job again by itself. |
| The workshop job could not be found. | The job was deleted or its id changed. Check it in FleetOps. Usually no action: ignore it, or tell the developer. |
| The connection to Maximo is not switched on yet, so nothing can be sent. | Expected in `live` mode until M2. Do not retry. Switch to `mock` for rehearsal, or wait for M2. **No alert email** is sent for this one (every job would send one); the hourly check lists these jobs. |
| This link was made in test mode and does not exist in Maximo. | Remove the mock data (§6), then Retry. |
| This job already has a real Maximo work order and this server is in mock mode, so nothing was sent. | A mock-mode server found a real link (another environment on the same database runs live). Nothing to do on this server and do not Retry here: the live one keeps the work order in step. Check that only one environment per database runs the scheduler (§3). |
| The workshop job was cancelled, so no work order was created. | Expected: a cancelled job with no work order gets none. A job that already had a work order is still updated. If the job was cancelled by mistake, tell the developer. |

**Alert emails**

| Subject | Meaning | What to do |
|---|---|---|
| `[FleetOps] Maximo sync: a work order is on hold` | a data or setup reason from the table above | follow the reason, then Retry |
| `[FleetOps] Maximo sync: a work order failed` | Maximo refused it, or a temporary fault went on for 12 tries (waits of 1, 2, 5, 15, 30 then 60 minutes) | read the reason; fix it; press Retry. A rejected order is not retried automatically |
| `[FleetOps] Maximo sync: 3 items need attention` (with one item: `1 item need attention`) | the hourly check, sent only when its list changes: held or failed jobs, jobs pending after 5 or more tries, a sync that has not run cleanly for 15 minutes, a job re-synced more than 5 times in a day; **live mode only**: work orders Fabric has not shown within 24 hours, work orders cancelled in Maximo while the job is active, a status reader that has not succeeded for 2 hours | open Settings → Maximo Sync and work down the list |
| `[FleetOps] Maximo sync: all clear` | the hourly check's list has emptied since its last e-mail | nothing |

A new approval on a held or failed job queues it again from zero.

## 8. Known limits

- Up to **one minute** passes between an approval and the push.
- A **cancelled** job gets no work order; a **completed** one still does — to be confirmed by the owner.
- A job held because it **already carries a work-order number** can only be released by SQL today: no
  screen writes or clears `workshop_jobs.work_order_number`. On PROD, jobs with a legacy number will stay
  held until someone does. A product question for the owner before the pilot.
- A super_admin can re-send an already-in-step job with a hand-made request. It is harmless: an
  unchanged update.
- The Data Sync page only shows a sync as **stale after 24 hours**. The hourly check emails within
  **15 minutes** of a stuck sync.
- Nothing is written to Maximo before M2.

## 9. What M2 changes

M2 is the real connection. It needs the M0 checks first.

- The real gateway **replaces `src/server/maximo/gateway.live.ts`** (find, create, update). The status
  reader and the asset lookup already use Fabric.
- The claim lease is **600 seconds**. It must outlast the **slowest single attempt as a whole** —
  connect, the Fabric asset read, the gateway call and the FleetOps writes — not only the gateway call.
  If an attempt outlives the lease, a second run can claim the same job and **send the create twice**.
  M2 should also re-assert the lease immediately before `createWorkOrder`.
- The M2 **`findWorkOrder` must read Maximo itself, not Fabric.** Fabric lags, and a work order created
  seconds ago (the crash-after-create case) must be found, or it is created a second time.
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
