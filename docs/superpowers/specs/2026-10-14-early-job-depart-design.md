# Early Job $25 — Pre-tagged by the Office, earned by Depart

**Date:** 2026-10-14 · **Asked by:** field ops, via user · **Status:** design, awaiting sign-off
**Supersedes:** `2026-10-13-early-start-authorization-design.md` (Start-stamp detection + Traffic authorizes after filing)

## Why the change

The 2026-10-13 version only finds a visit after the CCR files the report, and pays for any
Start before 08:30. That rewards early starts after the fact. It doesn't get anyone to leave early.

Business intent (user, 2026-10-14): sales deliveries need CCRs to **leave the office before 08:30**.
Aftersales normally starts at 09:30, so early jobs are few. CCRs ask "why leave before 08:30 when
work starts at 08:30?", and they wait. The $25 must be **visible up front**, on jobs the office chose,
so CCRs who come in early take those jobs.

## Decisions (user, 2026-10-14)

| # | Decision |
|---|----------|
| D1 | **No tag = no $25**, even if the CCR started early. Only jobs tagged **Early Job** by the office earn it. The Start-stamp detection path is removed. |
| D2 | A job is eligible when its **Job Time is up to 09:15**. Arrival at the customer may be later than 09:15. That's fine. |
| D3 | Jobs with Job Time ≤ 09:15 are **auto-tagged** when saved. Traffic can untag. Jobs after 09:15 (or with no Job Time) can't be tagged. |
| D4 | New **Depart** tap on mobile, available **from 07:00** on the job's day. |
| D5 | **On time = Depart before 08:30 SGT.** |
| D6 | Depart at or after 08:30, or Start without any Depart → the tag **drops automatically** and the $25 is held (`LATE`). **Only Traffic can put the tag back.** |
| D7 | The $25 shows on mobile **as soon as the job is assigned**, ticked and **not editable** by the CCR. Changes Traffic makes show on mobile live. |

Kept from 2026-10-13: Command Center only (not the Traffic page) · one early $25 per CCR per SGT day ·
CCR visits only (no SRT recovery leg) · Traffic-only action · Traffic can amend after Finance approved
(±$25 delta to Finance) · nobody decides on their own visit.

## States

One state per tagged job (the visit that earns it is the **first CCR visit** of the job, see Q1).

```
             auto-tag on save (Job Time ≤ 09:15)
                          │
                          ▼
   ┌──────────────► SCHEDULED ──── Traffic untags ────► UNTAGGED (no $25)
   │                  │      │                             ▲
   │   Depart < 08:30 │      │ Depart ≥ 08:30,             │ Traffic untags
   │                  ▼      │ or Start with no Depart     │
   │              ON_TIME ───┼─────────────────────────────┘
   │             ($25 kept)  ▼
   │                       LATE ($25 held) ── Traffic restores ──► RESTORED ($25 kept)
   │                         │
   └── Traffic re-tags ──────┘ (no Depart yet: back to SCHEDULED)
```

| State | $25 on mobile | Who moves it |
|-------|---------------|--------------|
| SCHEDULED | Ticked, locked, "Depart before 08:30" hint | System on Depart / Start · Traffic untag |
| ON_TIME | Ticked, locked | Traffic untag only |
| LATE | Shown struck through, "Held — Traffic reviewing" | Traffic restore / untag |
| RESTORED | Ticked, locked | Traffic untag only |
| UNTAGGED | Hidden | Traffic re-tag (Job Time ≤ 09:15 only) |

Untag and restore after a decision both need a **reason**. Auto transitions record no reason.

## Rules

| # | Rule |
|---|------|
| R1 | Auto-tag runs when a job is created or its Job Time / Date changes, and only while no visit has started. Traffic's explicit untag is never overridden by a later Job Time edit. |
| R2 | Depart: one tap per visit, enabled 07:00 → Start. Server stamps the SGT time (client time ignored). Offline taps queue with their tap time, same as Start. Depart is optional on untagged jobs and has no money effect there. |
| R3 | Start with no Depart on a SCHEDULED job counts as late (→ LATE). |
| R4 | Cap: one ON_TIME/RESTORED early $25 per CCR per SGT day. A second tagged job the same CCR departs on-time for shows "Cap reached" and stays held. Serialised per CCR-day (`sp_getapplock`). |
| R5 | Reassigning the CCR before Depart keeps the tag. The new CCR sees the $25. |
| R6 | Job cancelled / failed → no $25. |
| R7 | Constants in `src/lib/claims/earlyStart.ts`: tag limit 09:15, Depart window opens 07:00, on-time cutoff 08:30, amount $25 (`major_tier_2`). |
| R8 | Stacking with the automatic 5th-visit rule: one $25 per visit. If the visit already earns `25` by the rule, the early $25 doesn't add a second one. |

## Money

Same single pay path as before. The report carries `major_job_claim` `25` + `total_trip_allowance` +$25.

- **Before the report is filed:** mobile pre-fills the locked $25 from the job's state. The server
  re-checks on submit: it keeps the `25` when the state is ON_TIME/RESTORED and strips it otherwise
  (no `CLAIM_TIER_ADJUSTED` drop for an eligible early job).
- **After the report is filed:** a Traffic change (untag / restore) amends the report through
  `runAmendment` (WEB actor), which already handles the claim row, timesheet, Job Statement and
  APPROVED → Finance delta. The decision row and the amendment commit in one transaction.

## Web UI (Command Center)

1. **Early jobs section** (renamed from "Early starts"). Lists **today's tagged jobs from the moment
   they're tagged**, whether or not anyone has departed. Opens by itself while any row is LATE.
   Row: Job Time · state chip · CCR (or "Unassigned") · plate · job ref · Depart time + "12 min before
   08:30" / "17 min late" · Start time · controls (Untag / Restore / Re-tag).
   Empty: "No early jobs today — jobs with Job Time up to 09:15 are tagged automatically."
2. **Job drawer**: "Early Job" toggle beside Job Time (disabled with a reason when Job Time > 09:15).
   Claim / Allowance card shows the state and Depart time for everyone, controls for Traffic.
3. History: `EARLY_JOB_TAGGED` / `_UNTAGGED` / `_DEPARTED` / `_LATE` / `_RESTORED`. Live via `job:updated`.

## Mobile

- Job card + job form: **"$25 Early Job — depart before 08:30"** badge while SCHEDULED.
- **Depart** button above Start (07:00 → Start). After the tap: "Departed 08:12 ✓" or "Departed 08:41 — held for Traffic".
- Claim / Allowance: the $25 row is ticked and disabled with an "Early Job (set by office)" label.
  Its state follows the server (live push + refetch on focus).

## Data

- `fc_detailing_jobs.early_job` (bit, null = never evaluated) + `early_job_source` (`AUTO` | `TRAFFIC`).
- `workshop_scopes` pair gains `departedAt` / `departedBy`, next to `startedAt`.
- `fc_early_start_decisions` reused as the append-only log (decision values extended:
  `TAGGED`, `UNTAGGED`, `ON_TIME`, `LATE`, `RESTORED`); latest row = state.

## API

- `GET /api/detailing/early-starts?date=|?jobId=` — now returns tagged jobs, not filed visits.
- `POST /api/detailing/early-starts/decision` — `{ jobId, decision: 'UNTAG' | 'RESTORE' | 'RETAG', note? }`.
- `POST /api/mobile/assignments/[id]/depart` — new; stamps the pair and moves SCHEDULED → ON_TIME / LATE.
- Mobile detailing card exposes `earlyJob: { state, departedAt, cutoff }`.

## Rollout

Migration script adds the two columns and backfills nothing (only jobs saved after deploy get tagged).
Old PENDING/AUTHORIZED rows from the 2026-10-13 version stay readable in history and are not shown in the new section.
Mobile and web ship together: the server must not strip a locked $25 sent by an up-to-date client.

## Open questions

- **Q1 Multi-visit jobs:** the $25 goes with the **first CCR visit** only (assumed).
- **Q2 Blank Job Time at creation:** not auto-tagged; Traffic must set Job Time ≤ 09:15 first (assumed).
- **Q3 Old version on UAT/prod:** if 2026-10-13 is live with AUTHORIZED rows, they stay paid. Nothing is clawed back (assumed).

## Not in this release

- Configurable times in Settings.
- Depart geofence (we trust the tap; Traffic reviews late ones).
