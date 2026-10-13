# Early-Start $25 — Traffic Authorization

**Date:** 2026-10-13 · **Asked by:** Leong (field), via user · **Status:** design, awaiting sign-off

## Problem

The $12 / $25 / $40 major-job claim needs BOTH the CCR's 5th+ visit of the day AND a
Start before 09:00 or from 16:30 (`src/lib/claimEligibility.ts`). A job started early in
the morning is almost never the 5th visit, so it never qualifies — the server lowers or
drops the $25 on submit (`CLAIM_TIER_ADJUSTED`).

## Decision (user, 2026-10-13)

- The automatic rule stays exactly as it is.
- New, separate path: a visit **started before 08:30 SGT** can earn **$25**, but only when
  **Traffic authorizes it** on the web. Nothing is paid automatically.

## Decisions (user, 2026-10-13)

- Lives in the **Command Center**, not the Traffic page.
- Capped: **one early-start $25 per CCR per day**.
- **CCR visits only** (the SRT's recovery visit — first visit of a CRSR / BREAKDOWN job — is excluded; later CCR legs on a recovery job count).
- Traffic **can amend** after Finance approved the claim (a ±$25 delta goes to Finance).

## Rules

| # | Rule |
|---|------|
| R1 | Candidate = a filed (effective, non-failed) CCR visit whose pair Start stamp is **< 08:30 SGT**. |
| R2 | Detected from the Start stamp — no CCR input. "Requested by CCR" shows when the CCR ticked $25 and the automatic rule dropped it (`CLAIM_TIER_ADJUSTED`). |
| R3 | A visit whose report already carries a governed tier ($12/$25/$40) that Traffic did not authorize was paid by the automatic rule — not listed. |
| R4 | Traffic: **Authorize $25** (one click) or **Decline** (reason required). Authorized → **Withdraw** (reason); Declined → **Authorize** again. Repeating the current decision is a no-op. |
| R5 | One AUTHORIZED early start per CCR per SGT day; serialised with `sp_getapplock` per CCR-day. |
| R6 | Nobody authorizes their own visit (email match). |
| R7 | Cutoff 08:30 and amount $25 (`major_tier_2`) are constants in `src/lib/claims/earlyStart.ts`. |

## Money

No second pay path. Authorizing **amends the visit's report** through the existing claim-amendment chain
(`runAmendment`, WEB actor): `major_job_claim` gains `25`, `total_trip_allowance` +$25. So the claim row,
the timesheet, the Job Statement and — on an APPROVED claim — a PENDING Finance delta all follow.
Withdrawing amends the `25` back out. The decision row and the amendment commit in one transaction.

## Who

- New sensitive action `detailing::authorize-early-start` ("Authorize Early-Start $25").
- **Traffic only** (user, 2026-10-13 — not CCE, not branch manager). `scripts/add-early-start-decisions.ts`
  grants it to `traffic_controller` and removes any `branch_manager` grant; legacy mode lets
  `traffic_controller` through. Super admin always passes.

## Web UI (Command Center)

1. **Early starts section** under the KPI strip, always present for holders of the action (one-line
   header "none today" when empty, an error line with Retry when loading fails). Opens by itself while
   anything awaits Traffic.
   Row: Start time (large) + "38 min early" · CCR · plate · job-visit ref · "Requested by CCR" ·
   workshop · scope · completed time · state chip + controls. Footer states the cap and that Finance
   still approves in Incentives.
2. **Claim / Allowance card** (job drawer): the job's early-start visits with state for everyone,
   controls for Traffic.
3. History lines `CLAIM_EARLY_START_AUTHORIZED` / `_DECLINED`; live refresh via `job:updated`.

## Data

`fc_early_start_decisions` — append-only (job_id, visit_seq, mobile_user_id, report_id, decision,
note, decided_by_email/name, created_at); latest row per visit = state, none = PENDING. Created lazily
by the API and by the migration script.

## API

- `GET /api/detailing/early-starts?date=YYYY-MM-DD | ?jobId=` — Command Center view.
- `POST /api/detailing/early-starts/decision` `{ jobId, visitSeq, mobileUserId, decision, note? }`.

## Rollout

`npx tsx scripts/add-early-start-decisions.ts` per environment (table + grants), then deploy.
Requires the claim-amendments columns (`scripts/add-claim-amendments.ts`) already on that environment.

## Not in this release

- Mobile Job Statement shows the money as a normal $25 major-job claim line (no "early start" label yet).
- Configurable cutoff in Settings.
