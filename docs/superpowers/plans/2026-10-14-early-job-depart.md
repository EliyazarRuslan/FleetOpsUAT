# Early Job $25 (pre-tagged, earned by Depart) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 2026-10-13 "Traffic authorizes an early Start after filing" flow with Early Job $25: the office's jobs with Job Time up to 09:15 are tagged automatically, the CCR sees a locked $25 from assignment, earns it by tapping **Depart** before 08:30 SGT, and only Traffic can untag, restore or re-tag.

**Architecture:** Pure rules (constants, time windows, state machine, tier CSV edits) live in `src/lib/claims/*`. The tag is a bit on `fc_detailing_jobs` (`early_job`, `early_job_source`); the state is the latest row of the append-only `fc_early_start_decisions` log (values `TAGGED | UNTAGGED | ON_TIME | LATE | RESTORED`). Server modules in `src/server/claims/earlyJob*.ts` tag on save, settle Depart / Start, list, decide (with the claim-amendment chain when a report is filed) and gate the report submit. Mobile gets a Depart button (queued offline with its tap time), a locked $25 row and an Early Job badge; the Command Center gets an "Early jobs" section, a drawer toggle and history lines.

**Tech Stack:** Next.js 16 App Router route handlers, React 19, TanStack Query, `mssql` (raw SQL, `getPool` / `getReadPool`), zod, vitest + Testing Library (jsdom per-file pragma), IndexedDB offline queue (`src/lib/offline`).

**Spec:** `docs/superpowers/specs/2026-10-14-early-job-depart-design.md` (supersedes `2026-10-13-early-start-authorization-design.md`). Open questions are approved as assumed: **Q1** the $25 rides on the job's first CCR visit only; **Q2** blank Job Time is never auto-tagged; **Q3** old AUTHORIZED rows keep their pay and are only shown in history.

**Conventions for every task**
- Run single test files with `npx vitest run <file>`; the full suite with `npm test`.
- Files < 400 lines, functions < 50 lines, no mutation of inputs (spread / map, never assign into a parameter).
- Money stays `DECIMAL(12,2)` SGD; every SQL value is a bound parameter.
- Commit messages end with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never run the migration against UAT/prod without explicit sign-off (AGENTS.md).

---

## Code facts the plan relies on (verified 2026-10-14)

1. **Job Time is free text.** `fc_detailing_jobs.job_time` is NVARCHAR; the create form offers `HH:MM` half-hours 07:00 → 20:00 (`JOB_TIME_OPTIONS`) but legacy values like `0930hrs` / `9.30am` exist (`TimeCell.toHHMM`). The plan parses it with the same loose rules.
2. **Start stamps `job_time` when blank** (`src/app/api/mobile/assignments/[id]/start/route.ts`). Auto-tag therefore never runs from Start — only from job create / edit / cancel (R1, Q2).
3. **Pairs exist before Start.** `workshop_scopes` pairs are created by the planner and get `ccr` / `ccrEmail` / `dispatchedAt` on assignment (`applyCcrStamp`), so Depart can stamp the caller's pair. `applyCcrStamp` resets live flags on reassignment, so a reassigned visit loses its `departedAt` (the new CCR departs again — R5).
4. **Pair fields are whitelisted in four places**: `toPair` (`command-center/_lib/workshopScopes.ts`), `parseWorkshopScopes` (`src/app/api/detailing/route.ts`), `WorkshopScopeEditor.commit` and its `toggleUnsuccessful` stamps. `departedAt` / `departedBy` must be added to all four or any planner edit / mobile write wipes them (Task 5).
5. **The mobile form auto-opens Start on load** (`page.tsx` auto-start effect; for non-recovery jobs it opens the dashboard-check sheet). Without a guard the CCR would Start before seeing Depart and drop to LATE. Task 18 holds auto-start while the visit is an undeparted SCHEDULED Early Job.
6. **Start's offline replay does NOT carry tap time** — the server stamps `new Date()` at replay. The spec asks Depart to queue "with its tap time"; the plan sends `tappedAt` and the server trusts it only for a queued replay within 12 h (see `resolveDepartInstant`, Task 2). Start is force-queued behind a queued Depart so replay order holds (Task 16).
7. **The report-submit tier check** is `applyClaimEligibility` in `src/app/api/mobile/detailing-reports/route.ts` → `enforceReportClaim(input, allowed)` (`src/server/claims/enforceReportClaim.ts`) with `allowed` from `resolveVisitEligibility` (`src/server/claims/visitEligibility.ts`). `enforceTier` keeps a tier only when it equals `allowed`, so the plan passes `allowed = 'claim25'` while the Early Job pays (Task 14).
8. **`runAmendment` / `auditAmendment`** are exported from `src/server/detailing/amendReport.ts`; WEB actors skip the mobile tier gate.
9. **Mobile has no socket.** "Live" on mobile = the claim-eligibility query refetching on focus and every 60 s; web uses `job:updated` → `useSocketEvents`.
10. **v1 index blocks the column change.** `IX_fc_early_start_decisions_visit` covers `mobile_user_id`; it must be dropped before `ALTER COLUMN mobile_user_id NULL` (Task 6).

---

## File structure

### Create

| File | Responsibility |
|------|----------------|
| `src/lib/claims/earlyJobTime.ts` (+ `.test.ts`) | Job Time parsing, tag limit, Depart window, on-time cutoff, offline tap-time trust, "12 min before 08:30" labels |
| `src/lib/claims/earlyJobMachine.ts` (+ `.test.ts`) | Auto-tag decision, Traffic transitions, reason rule, first-CCR-visit seq |
| `src/lib/claims/earlyJobTier.ts` (+ `.test.ts`) | Report tier CSV when the $25 starts/stops paying; allowed tier at submit |
| `src/server/claims/earlyJobStore.ts` (+ `.test.ts`) | DDL list, schema probe, read job + latest log row, write tag / log / pairs, CCR-day lookups |
| `src/server/claims/earlyJobCap.ts` (+ `.test.ts`) | `EarlyJobError`, per-CCR-day applock, cap conflict message |
| `src/server/claims/earlyJobHistory.ts` | Log value → `EARLY_JOB_*` history line (best-effort) |
| `src/server/claims/earlyJobTagging.ts` (+ `.test.ts`) | Auto-tag after job create / edit / cancel |
| `src/server/claims/earlyJobDepart.ts` (+ `.test.ts`) | Depart: stamp pair, SCHEDULED → ON_TIME / LATE, cap |
| `src/server/claims/earlyJobStart.ts` (+ `.test.ts`) | Start with no Depart on a SCHEDULED Early Job → LATE |
| `src/server/claims/earlyJobList.ts` (+ `.test.ts`) | `EarlyJobItem` builder + list query by date / job |
| `src/server/claims/earlyJobReport.ts` (+ `.test.ts`) | Effective report of the early visit; "does the $25 pay on this report" |
| `src/server/claims/earlyJobDecide.ts` (+ `.test.ts`) | Traffic UNTAG / RESTORE / RETAG with cap, self-check, reason, amendment |
| `src/server/claims/earlyJobView.ts` (+ `.test.ts`) | Mobile `EarlyJobView` for one job / a card list |
| `src/app/api/mobile/assignments/[id]/depart/route.ts` (+ `route.test.ts`) | `POST` Depart endpoint |
| `src/lib/offline/jobDepart.ts` (+ `.test.ts`) | Depart now-or-queue with tap time; "is a Depart queued" |
| `src/app/m/(app)/assignments/detailing/_lib/useEarlyJobDepart.ts` | Depart button state + optimistic view |
| `src/app/m/(app)/assignments/detailing/_components/EarlyJobBar.tsx` (+ `.test.tsx`) | Badge, Depart button, result line |
| `src/app/(dashboard)/command-center/_lib/earlyJobs.ts` | Query + mutation hooks, `EARLY_JOBS_KEY` |
| `src/app/(dashboard)/command-center/_components/early-jobs/EarlyJobsSection.tsx` (+ `.test.tsx`) | Command Center "Early jobs" section |
| `.../early-jobs/EarlyJobRow.tsx` | One row |
| `.../early-jobs/EarlyJobActions.tsx` | State chip + Untag / Restore / Re-tag |
| `.../early-jobs/EarlyJobReasonDialog.tsx` | Reason prompt |
| `.../early-jobs/useEarlyJobRows.ts` | Busy row + pending reason wiring |
| `.../early-jobs/EarlyJobClaimNote.tsx` | Claim / Allowance card block |
| `.../early-jobs/EarlyJobToggle.tsx` (+ `.test.tsx`) | Drawer toggle beside Job Time |

### Modify

| File | Change |
|------|--------|
| `src/lib/claims/earlyStart.ts` (+ test) | Add Early Job constants, states, `EarlyJobView`; v1 exports removed in Task 22 |
| `src/app/(dashboard)/command-center/_lib/workshopScopes.ts` (+ test) | `departedAt` / `departedBy` on pairs |
| `src/app/(dashboard)/command-center/_components/WorkshopScopeEditor.tsx` | Carry Depart stamps through edits |
| `src/app/api/detailing/route.ts` (+ test) | Keep Depart stamps in `parseWorkshopScopes`; auto-tag after POST / PATCH / DELETE |
| `scripts/add-early-start-decisions.ts` | Run the Early Job DDL list; grants unchanged |
| `src/server/detailing/jobActions.ts` | `EARLY_JOB_*` action kinds |
| `src/app/api/mobile/assignments/[id]/start/route.ts` (+ test) | Start with no Depart → LATE |
| `src/app/api/detailing/early-starts/route.ts` | Returns `EarlyJobItem[]` |
| `src/app/api/detailing/early-starts/decision/route.ts` (+ test) | `{ jobId, decision: 'UNTAG' \| 'RESTORE' \| 'RETAG', note? }` |
| `src/app/api/mobile/detailing-reports/route.ts` (+ test) | Keep / strip the `25` by Early Job state |
| `src/server/mobile/detailingCard.ts`, `src/lib/mobile/types.ts` | `earlyJob` on the detailing card |
| `src/app/api/mobile/assignments/route.ts` | Attach `earlyJob` to active cards |
| `src/app/api/mobile/assignments/[id]/claim-eligibility/route.ts` (+ test) | Returns `earlyJob`; `allowedTier` honours a paying Early Job |
| `src/lib/offline/jobStart.ts` (+ test), `src/lib/offline/queueDescribe.ts` | Start queued behind a queued Depart; "Depart" queue label |
| `src/app/m/(app)/assignments/detailing/_lib/claimEligibility.ts` (+ test) | Early Job locks the $25 |
| `src/app/m/(app)/assignments/detailing/_components/ClaimAllowanceSection.tsx` (+ test) | Locked / held $25 copy |
| `src/app/m/(app)/assignments/detailing/page.tsx` | Card fallback view, `EarlyJobBar`, auto-start hold |
| `src/components/mobile/assignment-card/AssignmentBadges.tsx`, `src/components/mobile/AssignmentCard.tsx` | "$25 Early Job" badge |
| `src/app/(dashboard)/command-center/page.tsx`, `_components/ClaimAllowanceCard.tsx`, `_components/job-detail/JobDetailsCard.tsx` | Mount new section / note / toggle |
| `src/app/api/detailing/history/route.ts`, `src/components/ui/case/historyEvents.ts` | Labels + tones |
| `src/hooks/useSocketEvents.ts` | Invalidate `['early-jobs']` |
| `src/lib/accessCatalog/core.ts` | Action label "Early Job $25 (Traffic)" (key unchanged) |

### Delete (Task 22)

`src/server/claims/earlyStartList.ts` (+ test), `earlyStartDecide.ts` (+ test), `earlyStartStore.ts`, `src/app/(dashboard)/command-center/_lib/earlyStarts.ts`, `src/app/(dashboard)/command-center/_components/early-starts/` (whole folder), v1 exports in `src/lib/claims/earlyStart.ts`.

---

## Task 1: Early Job constants and state in `earlyStart.ts`

**Files:**
- Modify: `src/lib/claims/earlyStart.ts` (append; v1 code stays until Task 22)
- Test: `src/lib/claims/earlyStart.test.ts` (append)

- [ ] **Step 1: Write the failing test** — append to `src/lib/claims/earlyStart.test.ts`:

```ts
import {
  EARLY_JOB_AMOUNT,
  EARLY_JOB_CUTOFF,
  EARLY_JOB_DEPART_OPENS,
  EARLY_JOB_TAG_LIMIT,
  EARLY_JOB_TIER,
  earlyJobLocksTier,
  earlyJobPays,
  earlyJobState,
  isEarlyJobLog,
} from './earlyStart';

describe('Early Job constants (R7)', () => {
  it('pins the times and the $25 tier', () => {
    expect([EARLY_JOB_TAG_LIMIT, EARLY_JOB_DEPART_OPENS, EARLY_JOB_CUTOFF]).toEqual(['09:15', '07:00', '08:30']);
    expect([EARLY_JOB_TIER, EARLY_JOB_AMOUNT]).toEqual(['25', 25]);
  });
});

describe('earlyJobState', () => {
  it('is UNTAGGED whenever the job bit is not set', () => {
    expect(earlyJobState(null, null)).toBe('UNTAGGED');
    expect(earlyJobState(false, 'ON_TIME')).toBe('UNTAGGED');
  });

  it('is SCHEDULED for a tagged job with no Depart outcome yet', () => {
    expect(earlyJobState(true, null)).toBe('SCHEDULED');
    expect(earlyJobState(true, 'TAGGED')).toBe('SCHEDULED');
    expect(earlyJobState(true, 'UNTAGGED')).toBe('SCHEDULED');
  });

  it('follows the latest outcome row', () => {
    expect(earlyJobState(true, 'ON_TIME')).toBe('ON_TIME');
    expect(earlyJobState(true, 'LATE')).toBe('LATE');
    expect(earlyJobState(true, 'RESTORED')).toBe('RESTORED');
  });
});

describe('earlyJobPays / earlyJobLocksTier', () => {
  it('pays only ON_TIME and RESTORED', () => {
    expect(['SCHEDULED', 'ON_TIME', 'LATE', 'RESTORED', 'UNTAGGED'].map((s) => earlyJobPays(s as never)))
      .toEqual([false, true, false, true, false]);
  });

  it('shows the $25 ticked and locked while SCHEDULED, ON_TIME or RESTORED', () => {
    expect(['SCHEDULED', 'ON_TIME', 'LATE', 'RESTORED', 'UNTAGGED'].map((s) => earlyJobLocksTier(s as never)))
      .toEqual([true, true, false, true, false]);
  });
});

describe('isEarlyJobLog', () => {
  it('accepts only the new decision values (old AUTHORIZED rows are history only — Q3)', () => {
    expect(isEarlyJobLog('LATE')).toBe(true);
    expect(isEarlyJobLog('AUTHORIZED')).toBe(false);
    expect(isEarlyJobLog(null)).toBe(false);
  });
});
```

(Merge the new names into the file's existing `import { … } from './earlyStart'` instead of a second import line.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/claims/earlyStart.test.ts`
Expected: FAIL — `EARLY_JOB_TAG_LIMIT` (and the functions) are not exported.

- [ ] **Step 3: Write minimal implementation** — append to `src/lib/claims/earlyStart.ts`:

```ts
// ── Early Job $25 (spec 2026-10-14) ─────────────────────────────────────────
// The office's jobs with Job Time up to 09:15 are tagged Early Job; the CCR
// earns the $25 by tapping Depart before 08:30 SGT. The tag is
// fc_detailing_jobs.early_job; the state is the latest fc_early_start_decisions
// row. Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md

/** Latest Job Time a job can carry and still be tagged (D2). */
export const EARLY_JOB_TAG_LIMIT = '09:15';
/** Depart opens at this SGT time on the job's day (D4). */
export const EARLY_JOB_DEPART_OPENS = '07:00';
/** Depart strictly before this SGT time is on time (D5). */
export const EARLY_JOB_CUTOFF = '08:30';
/** Tier token the report carries ($25 = major_tier_2). */
export const EARLY_JOB_TIER = '25';
export const EARLY_JOB_AMOUNT = 25;
/** Note prefix on a LATE row written because the CCR already had the day's $25 (R4). */
export const CAP_NOTE_PREFIX = 'Cap reached';

export type EarlyJobState = 'SCHEDULED' | 'ON_TIME' | 'LATE' | 'RESTORED' | 'UNTAGGED';
/** fc_early_start_decisions.decision values written by the Early Job flow. */
export type EarlyJobLog = 'TAGGED' | 'UNTAGGED' | 'ON_TIME' | 'LATE' | 'RESTORED';
export const EARLY_JOB_LOGS: readonly EarlyJobLog[] = ['TAGGED', 'UNTAGGED', 'ON_TIME', 'LATE', 'RESTORED'];
export type EarlyJobSource = 'AUTO' | 'TRAFFIC';
export type EarlyJobAction = 'UNTAG' | 'RESTORE' | 'RETAG';

/** What the mobile form shows about the caller's visit on a job. */
export interface EarlyJobView {
  /** UNTAGGED when the job is not an Early Job or this visit is not the one the $25 rides on. */
  state: EarlyJobState;
  /** The caller's Depart on this visit (ISO), if any. */
  departedAt: string | null;
  cutoff: string;
  opensAt: string;
  amount: number;
  /** LATE because the CCR already had the day's early $25 (R4). */
  capReached: boolean;
}

export const isEarlyJobLog = (v: unknown): v is EarlyJobLog =>
  typeof v === 'string' && (EARLY_JOB_LOGS as readonly string[]).includes(v);

/** The job's state: the tag bit gates it, the latest outcome row refines it. */
export function earlyJobState(tagged: boolean | null, latest: EarlyJobLog | null): EarlyJobState {
  if (tagged !== true) return 'UNTAGGED';
  if (latest === 'ON_TIME' || latest === 'LATE' || latest === 'RESTORED') return latest;
  return 'SCHEDULED';
}

/** States in which the report keeps the $25. */
export const earlyJobPays = (state: EarlyJobState): boolean => state === 'ON_TIME' || state === 'RESTORED';

/** States in which mobile shows the $25 ticked and not editable (D7). */
export const earlyJobLocksTier = (state: EarlyJobState): boolean =>
  state === 'SCHEDULED' || earlyJobPays(state);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/claims/earlyStart.test.ts`
Expected: PASS (old v1 cases and the new ones).

- [ ] **Step 5: Commit**

```bash
git add src/lib/claims/earlyStart.ts src/lib/claims/earlyStart.test.ts
git commit -m "feat(claims): Early Job \$25 constants and state

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Time rules (`earlyJobTime.ts`)

**Files:**
- Create: `src/lib/claims/earlyJobTime.ts`
- Test: `src/lib/claims/earlyJobTime.test.ts`

- [ ] **Step 1: Write the failing test** — `src/lib/claims/earlyJobTime.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  cutoffLabel,
  departOutcome,
  departWindowOpen,
  isTaggableJobTime,
  minutesFromCutoff,
  parseJobTimeMinutes,
  resolveDepartInstant,
} from './earlyJobTime';

/** A Singapore wall-clock instant. */
const sg = (hhmm: string, day = '2026-10-14') => new Date(`${day}T${hhmm}:00+08:00`);

describe('parseJobTimeMinutes', () => {
  it('reads the picker value and legacy free text', () => {
    expect(parseJobTimeMinutes('09:15')).toBe(555);
    expect(parseJobTimeMinutes('0930hrs')).toBe(570);
    expect(parseJobTimeMinutes('9.30am')).toBe(570);
    expect(parseJobTimeMinutes('1:30pm')).toBe(810);
    expect(parseJobTimeMinutes('0930hrs - 1000hrs')).toBe(570);
  });

  it('is null for blank or nonsense', () => {
    expect(parseJobTimeMinutes(null)).toBeNull();
    expect(parseJobTimeMinutes('')).toBeNull();
    expect(parseJobTimeMinutes('TBC')).toBeNull();
    expect(parseJobTimeMinutes('25:00')).toBeNull();
  });
});

describe('isTaggableJobTime (D2/D3, Q2)', () => {
  it('allows Job Time up to and including 09:15', () => {
    expect(isTaggableJobTime('07:30')).toBe(true);
    expect(isTaggableJobTime('09:15')).toBe(true);
    expect(isTaggableJobTime('09:16')).toBe(false);
    expect(isTaggableJobTime('09:30')).toBe(false);
  });

  it('never tags a blank Job Time', () => {
    expect(isTaggableJobTime(null)).toBe(false);
    expect(isTaggableJobTime('  ')).toBe(false);
  });
});

describe('departWindowOpen (D4)', () => {
  it('opens at 07:00 SGT on the job day', () => {
    expect(departWindowOpen(sg('06:59'), '2026-10-14')).toBe(false);
    expect(departWindowOpen(sg('07:00'), '2026-10-14')).toBe(true);
  });

  it('is closed before the job day and open after it', () => {
    expect(departWindowOpen(sg('08:00', '2026-10-13'), '2026-10-14')).toBe(false);
    expect(departWindowOpen(sg('06:00', '2026-10-15'), '2026-10-14')).toBe(true);
  });
});

describe('departOutcome (D5/D6)', () => {
  it('is ON_TIME strictly before 08:30 on the job day', () => {
    expect(departOutcome(sg('08:29'), '2026-10-14')).toBe('ON_TIME');
    expect(departOutcome(sg('08:30'), '2026-10-14')).toBe('LATE');
  });

  it('is LATE on any later day', () => {
    expect(departOutcome(sg('07:10', '2026-10-15'), '2026-10-14')).toBe('LATE');
  });
});

describe('minutesFromCutoff / cutoffLabel', () => {
  it('counts the minutes either side of 08:30', () => {
    expect(minutesFromCutoff(sg('08:18').toISOString())).toBe(-12);
    expect(minutesFromCutoff(sg('08:47').toISOString())).toBe(17);
    expect(minutesFromCutoff(null)).toBeNull();
  });

  it('reads like the Command Center row', () => {
    expect(cutoffLabel(sg('08:18').toISOString())).toBe('12 min before 08:30');
    expect(cutoffLabel(sg('08:47').toISOString())).toBe('17 min late');
    expect(cutoffLabel(sg('08:30').toISOString())).toBe('at 08:30 — late');
    expect(cutoffLabel(null)).toBeNull();
  });
});

describe('resolveDepartInstant (R2)', () => {
  const now = sg('09:05');

  it('uses the server clock for a live tap', () => {
    expect(resolveDepartInstant(now, null)).toEqual(now);
    expect(resolveDepartInstant(now, new Date(now.getTime() - 60_000).toISOString())).toEqual(now);
  });

  it('keeps the tap time of a queued offline Depart', () => {
    const tapped = sg('08:12');
    expect(resolveDepartInstant(now, tapped.toISOString())).toEqual(tapped);
  });

  it('ignores a tap time from the future, older than 12 h, or unparsable', () => {
    expect(resolveDepartInstant(now, sg('09:30').toISOString())).toEqual(now);
    expect(resolveDepartInstant(now, sg('08:00', '2026-10-13').toISOString())).toEqual(now);
    expect(resolveDepartInstant(now, 'yesterday')).toEqual(now);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/claims/earlyJobTime.test.ts`
Expected: FAIL — `Failed to resolve import "./earlyJobTime"`.

- [ ] **Step 3: Write minimal implementation** — `src/lib/claims/earlyJobTime.ts`:

```ts
// Early Job $25 — time rules on the Singapore wall clock.
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md (D2, D4, D5, R2)
import { sgDateString, sgMinutesOfDay } from '@/lib/sgTime';
import { EARLY_JOB_CUTOFF, EARLY_JOB_DEPART_OPENS, EARLY_JOB_TAG_LIMIT } from './earlyStart';

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const TAG_LIMIT_MIN = toMinutes(EARLY_JOB_TAG_LIMIT);
const OPENS_MIN = toMinutes(EARLY_JOB_DEPART_OPENS);
const CUTOFF_MIN = toMinutes(EARLY_JOB_CUTOFF);
/** A queued offline tap older than this is not trusted — the server clock is used. */
const MAX_OFFLINE_AGE_MS = 12 * 60 * 60 * 1000;
/** Phone/server clock skew tolerated; within it a tap counts as live. */
const SKEW_MS = 2 * 60 * 1000;

/**
 * Minutes since midnight for a Job Time. Same loose rules as the planner's
 * TimeCell: "09:15", "0930hrs", "9.30am", "1:30pm"; a range reads its start.
 */
export function parseJobTimeMinutes(raw: string | null | undefined): number | null {
  const m = (raw ?? '').trim().match(/^(\d{1,2})[:.]?(\d{2})?\s*(am|pm|hrs?)?/i);
  if (!m) return null;
  const suffix = (m[3] ?? '').toLowerCase();
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (suffix === 'pm' && h < 12) h += 12;
  if (suffix === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Job Time up to 09:15 — the only jobs that can carry the Early Job tag. */
export function isTaggableJobTime(raw: string | null | undefined): boolean {
  const mins = parseJobTimeMinutes(raw);
  return mins !== null && mins <= TAG_LIMIT_MIN;
}

/** Depart is open from 07:00 SGT on the job's day, and on any later day. */
export function departWindowOpen(at: Date, jobDate: string): boolean {
  const day = sgDateString(at);
  if (day !== jobDate) return day > jobDate;
  return sgMinutesOfDay(at) >= OPENS_MIN;
}

/** On time = departed on the job's SGT day, strictly before 08:30. */
export function departOutcome(at: Date, jobDate: string): 'ON_TIME' | 'LATE' {
  return sgDateString(at) === jobDate && sgMinutesOfDay(at) < CUTOFF_MIN ? 'ON_TIME' : 'LATE';
}

/** Signed minutes from 08:30 on the Depart's own day; negative = before. */
export function minutesFromCutoff(departedAt: string | null | undefined): number | null {
  if (!departedAt) return null;
  const d = new Date(departedAt);
  return Number.isNaN(d.getTime()) ? null : sgMinutesOfDay(d) - CUTOFF_MIN;
}

/** "12 min before 08:30" / "17 min late" — the Command Center row text. */
export function cutoffLabel(departedAt: string | null | undefined): string | null {
  const diff = minutesFromCutoff(departedAt);
  if (diff === null) return null;
  if (diff < 0) return `${-diff} min before ${EARLY_JOB_CUTOFF}`;
  return diff === 0 ? `at ${EARLY_JOB_CUTOFF} — late` : `${diff} min late`;
}

/**
 * The instant a Depart counts at. A live tap uses the server clock (R2). A
 * queued offline tap replays later, so its recorded tap time is used when it
 * is in the past and less than 12 h old; anything else falls back to now.
 */
export function resolveDepartInstant(now: Date, tappedAt: string | null | undefined): Date {
  if (!tappedAt) return now;
  const tapped = new Date(tappedAt);
  if (Number.isNaN(tapped.getTime())) return now;
  const age = now.getTime() - tapped.getTime();
  if (age <= SKEW_MS || age > MAX_OFFLINE_AGE_MS) return now;
  return tapped;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/claims/earlyJobTime.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/claims/earlyJobTime.ts src/lib/claims/earlyJobTime.test.ts
git commit -m "feat(claims): Early Job time rules — tag limit, Depart window, cutoff

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 3: State machine (`earlyJobMachine.ts`)

**Files:**
- Create: `src/lib/claims/earlyJobMachine.ts`
- Test: `src/lib/claims/earlyJobMachine.test.ts`

- [ ] **Step 1: Write the failing test** — `src/lib/claims/earlyJobMachine.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  autoTagDecision,
  earlyVisitSeq,
  reasonRequired,
  trafficTransition,
  type AutoTagFacts,
  type TransitionFacts,
} from './earlyJobMachine';

const facts = (over: Partial<AutoTagFacts> = {}): AutoTagFacts => ({
  jobTime: '08:45', timeSlot: '0930', status: 'PENDING', earlyJob: null, source: null, anyVisitStarted: false, ...over,
});

describe('autoTagDecision (D3, R1)', () => {
  it('tags a job saved with Job Time up to 09:15', () => {
    expect(autoTagDecision(facts())).toBe('TAG');
    expect(autoTagDecision(facts({ jobTime: '09:15', earlyJob: false, source: 'AUTO' }))).toBe('TAG');
  });

  it('leaves a later or blank Job Time alone (Q2)', () => {
    expect(autoTagDecision(facts({ jobTime: '09:30' }))).toBeNull();
    expect(autoTagDecision(facts({ jobTime: null }))).toBeNull();
  });

  it('untags a tagged job whose Job Time moved past 09:15 or that was cancelled', () => {
    expect(autoTagDecision(facts({ jobTime: '10:00', earlyJob: true, source: 'AUTO' }))).toBe('UNTAG');
    expect(autoTagDecision(facts({ status: 'CANCELLED', earlyJob: true, source: 'AUTO' }))).toBe('UNTAG');
  });

  it("never overrides Traffic's explicit untag", () => {
    expect(autoTagDecision(facts({ earlyJob: false, source: 'TRAFFIC' }))).toBeNull();
  });

  it('does nothing once any visit has started', () => {
    expect(autoTagDecision(facts({ anyVisitStarted: true }))).toBeNull();
    expect(autoTagDecision(facts({ jobTime: '10:00', earlyJob: true, anyVisitStarted: true }))).toBeNull();
  });

  it('never tags the recovery lane (SRT, not CCR)', () => {
    expect(autoTagDecision(facts({ timeSlot: 'BREAKDOWN' }))).toBeNull();
  });

  it('is a no-op when the job is already in the right state', () => {
    expect(autoTagDecision(facts({ earlyJob: true, source: 'AUTO' }))).toBeNull();
  });
});

const tf = (over: Partial<TransitionFacts> = {}): TransitionFacts => ({
  departedAt: null, startedAt: null, jobDate: '2026-10-14', taggable: true, ...over,
});
const sgIso = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();

describe('trafficTransition', () => {
  it('untags any tagged state', () => {
    for (const from of ['SCHEDULED', 'ON_TIME', 'LATE', 'RESTORED'] as const) {
      expect(trafficTransition(from, 'UNTAG', tf())).toEqual({ ok: true, to: 'UNTAGGED', log: 'UNTAGGED' });
    }
    expect(trafficTransition('UNTAGGED', 'UNTAG', tf()).ok).toBe(false);
  });

  it('restores only a LATE job', () => {
    expect(trafficTransition('LATE', 'RESTORE', tf())).toEqual({ ok: true, to: 'RESTORED', log: 'RESTORED' });
    expect(trafficTransition('SCHEDULED', 'RESTORE', tf()).ok).toBe(false);
  });

  it('re-tags back to SCHEDULED when nobody departed or started yet', () => {
    expect(trafficTransition('UNTAGGED', 'RETAG', tf())).toEqual({ ok: true, to: 'SCHEDULED', log: 'TAGGED' });
  });

  it('re-tags from the facts once the visit moved', () => {
    expect(trafficTransition('UNTAGGED', 'RETAG', tf({ departedAt: sgIso('08:10') }))).toEqual({ ok: true, to: 'ON_TIME', log: 'ON_TIME' });
    expect(trafficTransition('UNTAGGED', 'RETAG', tf({ departedAt: sgIso('08:40') }))).toEqual({ ok: true, to: 'LATE', log: 'LATE' });
    expect(trafficTransition('UNTAGGED', 'RETAG', tf({ startedAt: sgIso('08:05') }))).toEqual({ ok: true, to: 'LATE', log: 'LATE' });
  });

  it('refuses to re-tag a job after 09:15 or one already tagged', () => {
    expect(trafficTransition('UNTAGGED', 'RETAG', tf({ taggable: false }))).toEqual({
      ok: false, error: 'Only jobs with Job Time up to 09:15 can be tagged Early Job',
    });
    expect(trafficTransition('SCHEDULED', 'RETAG', tf()).ok).toBe(false);
  });
});

describe('reasonRequired', () => {
  it('asks for a reason to restore, and to untag after a Depart outcome', () => {
    expect(reasonRequired('LATE', 'RESTORE')).toBe(true);
    expect(reasonRequired('ON_TIME', 'UNTAG')).toBe(true);
    expect(reasonRequired('LATE', 'UNTAG')).toBe(true);
    expect(reasonRequired('RESTORED', 'UNTAG')).toBe(true);
  });

  it('lets the office untag a scheduled job or re-tag without one', () => {
    expect(reasonRequired('SCHEDULED', 'UNTAG')).toBe(false);
    expect(reasonRequired('UNTAGGED', 'RETAG')).toBe(false);
  });
});

const pair = (seq: number, scope = 'Servicing') => ({ seq, workshop: 'GBS', scope });

describe('earlyVisitSeq (Q1)', () => {
  it('is the lowest real visit on a detailing job', () => {
    expect(earlyVisitSeq([pair(2), pair(1)], 'DTL0000412', '0930')).toBe(1);
    expect(earlyVisitSeq([{ seq: 1, workshop: '', scope: '' }, pair(2)], 'DTL1', '0930')).toBe(2);
  });

  it('skips the SRT recovery leg on a recovery job', () => {
    expect(earlyVisitSeq([pair(1), pair(2)], 'CRSR0000065', '0930')).toBe(2);
    expect(earlyVisitSeq([pair(1)], 'CRSR0000065', '0930')).toBeNull();
  });

  it('is null without visits', () => {
    expect(earlyVisitSeq([], 'DTL1', '0930')).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/claims/earlyJobMachine.test.ts`
Expected: FAIL — `Failed to resolve import "./earlyJobMachine"`.

- [ ] **Step 3: Write minimal implementation** — `src/lib/claims/earlyJobMachine.ts`:

```ts
// Early Job $25 — who may move the state, and where.
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md (States, R1, Q1)
import {
  EARLY_JOB_TAG_LIMIT,
  type EarlyJobAction,
  type EarlyJobLog,
  type EarlyJobSource,
  type EarlyJobState,
} from './earlyStart';
import { departOutcome, isTaggableJobTime } from './earlyJobTime';

export interface AutoTagFacts {
  jobTime: string | null;
  timeSlot: string | null;
  status: string | null;
  earlyJob: boolean | null;
  source: EarlyJobSource | null;
  /** Any pair on the job has a Start stamp. */
  anyVisitStarted: boolean;
}

const CLOSED = new Set(['CANCELLED', 'FAILED', 'COMPLETED']);
const upper = (v: string | null) => (v ?? '').trim().toUpperCase();

/**
 * Auto-tag on save (R1): tag while Job Time ≤ 09:15, untag when it moves
 * later or the job closes — only while no visit has started, and never over
 * Traffic's explicit untag. The recovery lane is SRT work and never tagged.
 */
export function autoTagDecision(f: AutoTagFacts): 'TAG' | 'UNTAG' | null {
  if (f.anyVisitStarted) return null;
  if (f.earlyJob === false && f.source === 'TRAFFIC') return null;
  const eligible = isTaggableJobTime(f.jobTime)
    && upper(f.timeSlot) !== 'BREAKDOWN'
    && !CLOSED.has(upper(f.status));
  if (eligible && f.earlyJob !== true) return 'TAG';
  if (!eligible && f.earlyJob === true) return 'UNTAG';
  return null;
}

export interface TransitionFacts {
  /** Depart on the early visit (ISO), if any. */
  departedAt: string | null;
  /** Start on the early visit (ISO), if any. */
  startedAt: string | null;
  jobDate: string;
  /** Job Time ≤ 09:15. */
  taggable: boolean;
}

export type Transition =
  | { ok: true; to: EarlyJobState; log: EarlyJobLog }
  | { ok: false; error: string };

const LOG_FOR: Record<Exclude<EarlyJobState, 'UNTAGGED'>, EarlyJobLog> = {
  SCHEDULED: 'TAGGED', ON_TIME: 'ON_TIME', LATE: 'LATE', RESTORED: 'RESTORED',
};

/** Where a re-tag lands: back to SCHEDULED, or straight to what the visit already did. */
function retagTarget(f: TransitionFacts): Exclude<EarlyJobState, 'UNTAGGED'> {
  if (f.departedAt) return departOutcome(new Date(f.departedAt), f.jobDate);
  return f.startedAt ? 'LATE' : 'SCHEDULED';
}

/** Traffic's three controls (D6). */
export function trafficTransition(from: EarlyJobState, action: EarlyJobAction, f: TransitionFacts): Transition {
  if (action === 'UNTAG') {
    return from === 'UNTAGGED'
      ? { ok: false, error: 'This job is not tagged Early Job' }
      : { ok: true, to: 'UNTAGGED', log: 'UNTAGGED' };
  }
  if (action === 'RESTORE') {
    return from === 'LATE'
      ? { ok: true, to: 'RESTORED', log: 'RESTORED' }
      : { ok: false, error: 'Only a held (late) Early Job can be restored' };
  }
  if (from !== 'UNTAGGED') return { ok: false, error: 'This job is already tagged Early Job' };
  if (!f.taggable) return { ok: false, error: `Only jobs with Job Time up to ${EARLY_JOB_TAG_LIMIT} can be tagged Early Job` };
  const to = retagTarget(f);
  return { ok: true, to, log: LOG_FOR[to] };
}

/** Restore, and untag after a Depart outcome, need a reason; office planning edits do not. */
export function reasonRequired(from: EarlyJobState, action: EarlyJobAction): boolean {
  if (action === 'RESTORE') return true;
  return action === 'UNTAG' && from !== 'SCHEDULED' && from !== 'UNTAGGED';
}

/**
 * The visit the $25 rides on (Q1): the job's first CCR visit. On a recovery
 * job (BREAKDOWN lane or CRSR ref) the first visit is the SRT's, so the next
 * one counts.
 */
export function earlyVisitSeq(
  pairs: readonly { seq: number; workshop: string; scope: string }[],
  jobRef: string | null,
  timeSlot: string | null,
): number | null {
  const seqs = pairs
    .filter((p) => p.workshop.trim() || p.scope.trim())
    .map((p) => p.seq)
    .sort((a, b) => a - b);
  const recovery = upper(timeSlot) === 'BREAKDOWN' || upper(jobRef).startsWith('CRSR');
  return (recovery ? seqs[1] : seqs[0]) ?? null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/claims/earlyJobMachine.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/claims/earlyJobMachine.ts src/lib/claims/earlyJobMachine.test.ts
git commit -m "feat(claims): Early Job state machine — auto-tag, Traffic transitions, first CCR visit

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Tier CSV rules (`earlyJobTier.ts`)

**Files:**
- Create: `src/lib/claims/earlyJobTier.ts`
- Test: `src/lib/claims/earlyJobTier.test.ts`

- [ ] **Step 1: Write the failing test** — `src/lib/claims/earlyJobTier.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { allowedTierWithEarlyJob, tierAfterEarlyChange } from './earlyJobTier';

describe('tierAfterEarlyChange', () => {
  it('adds the $25 when it starts paying, keeping the SRT $32 token', () => {
    expect(tierAfterEarlyChange(null, true, null)).toBe('25');
    expect(tierAfterEarlyChange('32', true, null)).toBe('32,25');
  });

  it('never adds a second governed tier (R8)', () => {
    expect(tierAfterEarlyChange('25', true, 'claim25')).toBe('25');
    expect(tierAfterEarlyChange('40', true, 'claim40')).toBe('40');
  });

  it('removes the $25 when it stops paying', () => {
    expect(tierAfterEarlyChange('25', false, null)).toBeNull();
    expect(tierAfterEarlyChange('32,25', false, null)).toBe('32');
  });

  it('keeps a tier the 5th-visit rule pays on its own (R8)', () => {
    expect(tierAfterEarlyChange('25', false, 'claim25')).toBe('25');
  });
});

describe('allowedTierWithEarlyJob', () => {
  it('allows the $25 while the Early Job pays, else the rule decides', () => {
    expect(allowedTierWithEarlyJob(null, true)).toBe('claim25');
    expect(allowedTierWithEarlyJob('claim40', true)).toBe('claim25');
    expect(allowedTierWithEarlyJob('claim40', false)).toBe('claim40');
    expect(allowedTierWithEarlyJob(null, false)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/claims/earlyJobTier.test.ts`
Expected: FAIL — `Failed to resolve import "./earlyJobTier"`.

- [ ] **Step 3: Write minimal implementation** — `src/lib/claims/earlyJobTier.ts`:

```ts
// Early Job $25 on the report's tier CSV ("25", "32,25", …). One $25 per
// visit: a tier the automatic 5th-visit rule already pays is never doubled or
// removed (R8). Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md
import type { ClaimTier } from '@/lib/claimEligibility';
import { EARLY_JOB_TIER } from './earlyStart';

const GOVERNED = new Set(['12', '25', '40']);

const tokens = (csv: string | null | undefined): string[] =>
  (csv ?? '').split(',').map((t) => t.trim()).filter(Boolean);

const joinOrNull = (list: readonly string[]): string | null => (list.length ? list.join(',') : null);

/** The report tier CSV after the Early Job $25 starts (pays) or stops paying. */
export function tierAfterEarlyChange(
  csv: string | null | undefined,
  pays: boolean,
  ruleAllowed: ClaimTier | null,
): string | null {
  const list = tokens(csv);
  const governed = list.filter((t) => GOVERNED.has(t));
  if (pays) return governed.length ? joinOrNull(list) : joinOrNull([...list, EARLY_JOB_TIER]);
  const ruleToken = ruleAllowed ? ruleAllowed.slice('claim'.length) : null;
  if (ruleToken && governed.includes(ruleToken)) return joinOrNull(list);
  return joinOrNull(list.filter((t) => t !== EARLY_JOB_TIER));
}

/** The tier the report submit allows: the locked Early Job $25 while it pays, else the rule's. */
export function allowedTierWithEarlyJob(ruleAllowed: ClaimTier | null, pays: boolean): ClaimTier | null {
  return pays ? 'claim25' : ruleAllowed;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/claims/earlyJobTier.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/claims/earlyJobTier.ts src/lib/claims/earlyJobTier.test.ts
git commit -m "feat(claims): Early Job tier CSV rules (one \$25 per visit)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
## Task 5: Visit pairs carry the Depart stamp

`departedAt` / `departedBy` must survive every read-modify-write of `workshop_scopes` (code fact 4).

**Files:**
- Modify: `src/app/(dashboard)/command-center/_lib/workshopScopes.ts` (interface `WorkshopScopePair` ~line 23, `toPair` ~line 120)
- Modify: `src/app/api/detailing/route.ts` (`WorkshopScopePairJson` ~line 446, `parseWorkshopScopes` ~line 523)
- Modify: `src/app/(dashboard)/command-center/_components/WorkshopScopeEditor.tsx` (`commit` ~line 138, `toggleUnsuccessful` stamps ~line 180)
- Test: `src/app/(dashboard)/command-center/_lib/workshopScopes.test.ts`, `src/app/api/detailing/route.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `src/app/(dashboard)/command-center/_lib/workshopScopes.test.ts`:

```ts
describe('normalizeWorkshopScopes — Depart stamp (Early Job)', () => {
  it('keeps departedAt / departedBy through a read-modify-write', () => {
    const raw = JSON.stringify([{
      workshop: 'GBS', scope: 'Servicing', seq: 1, ccr: 'Ahmad',
      departedAt: '2026-10-14T00:12:00.000Z', departedBy: 'Ahmad Rizal',
    }]);
    expect(normalizeWorkshopScopes(raw)[0]).toMatchObject({
      departedAt: '2026-10-14T00:12:00.000Z', departedBy: 'Ahmad Rizal',
    });
  });
});
```

Append to `src/app/api/detailing/route.test.ts`:

```ts
describe('PATCH /api/detailing — Depart stamp survives a planner edit', () => {
  beforeEach(() => {
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  it('writes departedAt / departedBy back with the pairs', async () => {
    const written: unknown[] = [];
    const gateRow = { workshop_scopes: null, replacement_decision: 'NONE', replacement_vehicle: null, status: 'IN_PROGRESS' };
    m.getPool.mockResolvedValue({
      request: vi.fn(() => {
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn((_n: string, _t: unknown, v: unknown) => { written.push(v); return c; }),
          query: vi.fn(async () => ({ recordset: [gateRow] })),
        };
        return c;
      }),
    });
    const pairs = [{
      seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ahmad', ccrEmail: 'ahmad@x.com',
      departedAt: '2026-10-14T00:12:00.000Z', departedBy: 'Ahmad',
    }];
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: JSON.stringify(pairs) }));
    expect(res.status).toBe(200);
    const json = written.find((v) => typeof v === 'string' && v.includes('"departedAt"'));
    expect(String(json)).toContain('"departedAt":"2026-10-14T00:12:00.000Z"');
    expect(String(json)).toContain('"departedBy":"Ahmad"');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run "src/app/(dashboard)/command-center/_lib/workshopScopes.test.ts" src/app/api/detailing/route.test.ts`
Expected: FAIL — `departedAt` missing from the normalized pair and from the written JSON.

- [ ] **Step 3: Write minimal implementation**

`workshopScopes.ts` — in `interface WorkshopScopePair`, right after `startedBy?: string;`:

```ts
  /** CCR tapped Depart for this visit (ISO) — the Early Job on-time check.
   *  Reset with the other live flags when the visit is reassigned. */
  departedAt?: string;
  /** Who tapped Depart. */
  departedBy?: string;
```

`workshopScopes.ts` — in `toPair`, right after `if (p?.startedBy) out.startedBy = String(p.startedBy);`:

```ts
  if (p?.departedAt) out.departedAt = String(p.departedAt);
  if (p?.departedBy) out.departedBy = String(p.departedBy);
```

`src/app/api/detailing/route.ts` — in `interface WorkshopScopePairJson`, after `startedBy?: string;`:

```ts
  /** Mobile Depart stamp (Early Job) — preserved through planner edits;
   *  written by /api/mobile/assignments/[id]/depart. */
  departedAt?: string;
  departedBy?: string;
```

`src/app/api/detailing/route.ts` — in `parseWorkshopScopes`, after `const startedBy = …;`:

```ts
    const departedAt = isoOrEmpty(rec.departedAt);
    const departedBy = String(rec.departedBy ?? '').trim().slice(0, 100);
```

and in the `pairs.push({ … })` literal, after `...(startedBy ? { startedBy } : {}),`:

```ts
        ...(departedAt ? { departedAt } : {}),
        ...(departedBy ? { departedBy } : {}),
```

`WorkshopScopeEditor.tsx` — in `commit`, after `if (r.startedBy) out.startedBy = r.startedBy;`:

```ts
      if (r.departedAt) out.departedAt = r.departedAt;
      if (r.departedBy) out.departedBy = r.departedBy;
```

and in `toggleUnsuccessful`'s `stamps` object, after `...(r.startedBy ? { startedBy: r.startedBy } : {}),`:

```ts
        ...(r.departedAt ? { departedAt: r.departedAt } : {}),
        ...(r.departedBy ? { departedBy: r.departedBy } : {}),
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run "src/app/(dashboard)/command-center/_lib/workshopScopes.test.ts" src/app/api/detailing/route.test.ts && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(dashboard)/command-center/_lib/workshopScopes.ts" "src/app/(dashboard)/command-center/_lib/workshopScopes.test.ts" "src/app/(dashboard)/command-center/_components/WorkshopScopeEditor.tsx" src/app/api/detailing/route.ts src/app/api/detailing/route.test.ts
git commit -m "feat(planner): visit pairs keep the Depart stamp through every edit

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Schema + idempotent migration

**Files:**
- Create: `src/server/claims/earlyJobStore.ts` (DDL + schema probe only in this task)
- Modify: `scripts/add-early-start-decisions.ts`
- Test: `src/server/claims/earlyJobStore.test.ts`

- [ ] **Step 1: Write the failing test** — `src/server/claims/earlyJobStore.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/db', () => ({
  sql: {
    NVarChar: (n: number) => `NVarChar(${n})`,
    VarChar: (n: number) => `VarChar(${n})`,
    Int: 'Int', Bit: 'Bit', DateTime2: 'DateTime2', Date: 'Date',
  },
}));

import { EARLY_JOB_DDL, hasEarlyJobSchema, resetEarlyJobSchemaCache } from './earlyJobStore';

function probe(ready: number) {
  const query = vi.fn(async () => ({ recordset: [{ ready }] }));
  return { exec: { request: () => ({ input() { return this; }, query }) } as never, query };
}

beforeEach(() => resetEarlyJobSchemaCache());

describe('EARLY_JOB_DDL', () => {
  it('guards every statement so the migration can run again', () => {
    for (const statement of EARLY_JOB_DDL) expect(statement.trim()).toMatch(/^IF /);
  });

  it('adds the two job columns and the event time', () => {
    const all = EARLY_JOB_DDL.join('\n');
    expect(all).toContain('ADD early_job BIT NULL');
    expect(all).toContain('ADD early_job_source VARCHAR(10) NULL');
    expect(all).toContain('ADD event_at DATETIME2 NULL');
  });

  it('drops the v1 index before making mobile_user_id nullable', () => {
    const drop = EARLY_JOB_DDL.findIndex((s) => s.includes('DROP INDEX IX_fc_early_start_decisions_visit'));
    const alter = EARLY_JOB_DDL.findIndex((s) => s.includes('ALTER COLUMN mobile_user_id NVARCHAR(100) NULL'));
    expect(drop).toBeGreaterThanOrEqual(0);
    expect(drop).toBeLessThan(alter);
  });
});

describe('hasEarlyJobSchema', () => {
  it('caches a positive probe', async () => {
    const { exec, query } = probe(1);
    expect(await hasEarlyJobSchema(exec)).toBe(true);
    expect(await hasEarlyJobSchema(exec)).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('re-probes while the columns are missing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { exec, query } = probe(0);
    expect(await hasEarlyJobSchema(exec)).toBe(false);
    expect(await hasEarlyJobSchema(exec)).toBe(false);
    expect(query).toHaveBeenCalledTimes(2);
    vi.mocked(console.error).mockRestore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/claims/earlyJobStore.test.ts`
Expected: FAIL — `Failed to resolve import "./earlyJobStore"`.

- [ ] **Step 3: Write minimal implementation** — `src/server/claims/earlyJobStore.ts`:

```ts
// Early Job $25 storage. The tag is fc_detailing_jobs.early_job (+ _source);
// the state is the latest fc_early_start_decisions row whose decision is one
// of EARLY_JOB_LOGS (old AUTHORIZED / DECLINED rows are history only — Q3).
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md (Data)
import type { ClaimExecutor } from './projectRunnerClaim';

/**
 * Idempotent DDL, one statement per entry (run in order by
 * scripts/add-early-start-decisions.ts). The v1 index covers mobile_user_id,
 * so it is dropped before that column becomes nullable (TAGGED rows have no CCR).
 */
export const EARLY_JOB_DDL: readonly string[] = [
  `IF OBJECT_ID('fc_early_start_decisions', 'U') IS NULL
     CREATE TABLE fc_early_start_decisions (
       id INT IDENTITY(1,1) PRIMARY KEY,
       job_id NVARCHAR(100) NOT NULL,
       visit_seq INT NULL,
       mobile_user_id NVARCHAR(100) NULL,
       report_id NVARCHAR(100) NULL,
       decision VARCHAR(12) NOT NULL,
       note NVARCHAR(500) NULL,
       event_at DATETIME2 NULL,
       decided_by_email NVARCHAR(255) NOT NULL,
       decided_by_name NVARCHAR(255) NULL,
       created_at DATETIME2 NOT NULL DEFAULT GETDATE()
     )`,
  `IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fc_early_start_decisions_visit'
               AND object_id = OBJECT_ID('fc_early_start_decisions'))
     DROP INDEX IX_fc_early_start_decisions_visit ON fc_early_start_decisions`,
  `IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('fc_early_start_decisions')
               AND name = 'mobile_user_id' AND is_nullable = 0)
     ALTER TABLE fc_early_start_decisions ALTER COLUMN mobile_user_id NVARCHAR(100) NULL`,
  `IF COL_LENGTH('fc_early_start_decisions', 'event_at') IS NULL
     ALTER TABLE fc_early_start_decisions ADD event_at DATETIME2 NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fc_early_start_decisions_job'
                   AND object_id = OBJECT_ID('fc_early_start_decisions'))
     CREATE INDEX IX_fc_early_start_decisions_job ON fc_early_start_decisions (job_id, id)`,
  `IF COL_LENGTH('fc_detailing_jobs', 'early_job') IS NULL
     ALTER TABLE fc_detailing_jobs ADD early_job BIT NULL`,
  `IF COL_LENGTH('fc_detailing_jobs', 'early_job_source') IS NULL
     ALTER TABLE fc_detailing_jobs ADD early_job_source VARCHAR(10) NULL`,
];

let schemaReady = false;
let warned = false;

/** Test hook. */
export function resetEarlyJobSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

/**
 * True once the migration has run. The app never runs this DDL itself (the
 * web login may not hold ALTER on fc_detailing_jobs); every Early Job path is
 * a no-op until it is true.
 */
export async function hasEarlyJobSchema(executor: ClaimExecutor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN COL_LENGTH('fc_detailing_jobs', 'early_job') IS NOT NULL
       AND COL_LENGTH('fc_detailing_jobs', 'early_job_source') IS NOT NULL
       AND COL_LENGTH('fc_early_start_decisions', 'event_at') IS NOT NULL
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!schemaReady && !warned) {
    warned = true;
    console.error('[early-job] columns missing — run npx tsx scripts/add-early-start-decisions.ts');
  }
  return schemaReady;
}
```

`scripts/add-early-start-decisions.ts` — replace the header comment's step 1 and the DDL call:

```ts
/**
 * Idempotent migration for Early Job $25 (spec 2026-10-14):
 *  1. fc_detailing_jobs.early_job (BIT NULL) + early_job_source (VARCHAR(10));
 *     fc_early_start_decisions created or upgraded (nullable mobile_user_id,
 *     event_at, index on job_id). Backfills nothing — only jobs saved after
 *     deploy get tagged.
 *  2. Grants the sensitive action detailing::authorize-early-start to
 *     traffic_controller only (super_admin always passes). Removes a
 *     branch_manager grant an earlier version of this script may have written.
 *
 * Run: npx tsx scripts/add-early-start-decisions.ts
 */
```

```ts
import { EARLY_JOB_DDL } from '../src/server/claims/earlyJobStore';
```

(replacing the `EARLY_START_TABLE_DDL` import), and in `main()` replace the first two lines with:

```ts
  const pool = await getPool();
  for (const statement of EARLY_JOB_DDL) await pool.request().query(statement);
  console.log('[migrate] Early Job columns + fc_early_start_decisions ensured');
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/server/claims/earlyJobStore.test.ts && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 5: Run the migration on the local dev DB only**

Run: `npx tsx scripts/add-early-start-decisions.ts` (against `.env.local`; never UAT/prod without sign-off). Run it twice.
Expected: both runs print `[migrate] Early Job columns + fc_early_start_decisions ensured` and the grant lines, no error.

- [ ] **Step 6: Commit**

```bash
git add src/server/claims/earlyJobStore.ts src/server/claims/earlyJobStore.test.ts scripts/add-early-start-decisions.ts
git commit -m "feat(claims): Early Job schema — job tag columns, decision log upgrade

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Store — read the job + latest log, write tag / log / pairs

**Files:**
- Modify: `src/server/claims/earlyJobStore.ts`
- Test: `src/server/claims/earlyJobStore.test.ts`

- [ ] **Step 1: Write the failing test** — append to `src/server/claims/earlyJobStore.test.ts` (and extend the import line with `insertEarlyJobLog, payingJobForCcrDay, readEarlyJob, readEarlyJobs, setEarlyJobTag, toEarlyJobRow`):

```ts
function recorder(rows: Record<string, unknown>[] = []) {
  const calls: { sql: string; inputs: Record<string, unknown> }[] = [];
  const exec = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return req; },
        async query(q: string) { calls.push({ sql: q, inputs }); return { recordset: rows }; },
      };
      return req;
    },
  };
  return { exec: exec as never, calls };
}

const RAW = {
  job_id: 'job-1', detail_id: 'DTL0000412', vehicle_number: 'GBF7285T', company: 'Acme', job_time: '08:45',
  job_date: '2026-10-14', time_slot: '0930', status: 'IN_PROGRESS', workshop_scopes: '[]',
  early_job: true, early_job_source: 'AUTO',
  decision: 'LATE', mobile_user_id: 'mu-1', note: null, decided_by_name: 'Ahmad',
  decided_at: new Date('2026-10-14T00:45:00Z'), event_at: new Date('2026-10-14T00:41:00Z'),
};

describe('toEarlyJobRow', () => {
  it('maps the job and its latest Early Job row', () => {
    expect(toEarlyJobRow(RAW)).toEqual({
      jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: 'Acme', jobTime: '08:45',
      jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS', pairsRaw: '[]',
      earlyJob: true, source: 'AUTO',
      latest: {
        decision: 'LATE', mobileUserId: 'mu-1', note: null, decidedBy: 'Ahmad',
        decidedAt: '2026-10-14T00:45:00.000Z', eventAt: '2026-10-14T00:41:00.000Z',
      },
    });
  });

  it('reads a never-evaluated job and ignores v1 decision values', () => {
    const row = toEarlyJobRow({ ...RAW, early_job: null, early_job_source: null, decision: 'AUTHORIZED' });
    expect(row.earlyJob).toBeNull();
    expect(row.source).toBeNull();
    expect(row.latest).toBeNull();
  });

  it('reads an mssql bit returned as 0/1', () => {
    expect(toEarlyJobRow({ ...RAW, early_job: 0 }).earlyJob).toBe(false);
  });
});

describe('readEarlyJob / readEarlyJobs', () => {
  it('locks the job row when asked', async () => {
    const { exec, calls } = recorder([RAW]);
    const row = await readEarlyJob(exec, 'job-1', { lock: true });
    expect(row?.jobId).toBe('job-1');
    expect(calls[0].sql).toContain('fc_detailing_jobs j WITH (UPDLOCK, HOLDLOCK)');
    expect(calls[0].sql).toContain("d.decision IN ('TAGGED', 'UNTAGGED', 'ON_TIME', 'LATE', 'RESTORED')");
    expect(calls[0].inputs.job_id).toBe('job-1');
  });

  it('returns null for a missing job', async () => {
    const { exec } = recorder([]);
    expect(await readEarlyJob(exec, 'nope')).toBeNull();
  });

  it('binds every id and skips the query for an empty list', async () => {
    const { exec, calls } = recorder([RAW]);
    expect(await readEarlyJobs(exec, [])).toEqual([]);
    expect(calls).toHaveLength(0);
    await readEarlyJobs(exec, ['a', 'b']);
    expect(calls[0].sql).toContain('j.id IN (@j0, @j1)');
    expect(calls[0].inputs).toMatchObject({ j0: 'a', j1: 'b' });
  });
});

describe('writes', () => {
  it('appends a log row with every column bound', async () => {
    const { exec, calls } = recorder();
    const eventAt = new Date('2026-10-14T00:12:00Z');
    await insertEarlyJobLog(exec, {
      jobId: 'job-1', visitSeq: 1, mobileUserId: 'mu-1', reportId: null, decision: 'ON_TIME',
      note: null, eventAt, email: 'ahmad@x.com', name: 'Ahmad',
    });
    expect(calls[0].sql).toContain('INSERT INTO fc_early_start_decisions');
    expect(calls[0].inputs).toMatchObject({ job_id: 'job-1', visit_seq: 1, mobile_user_id: 'mu-1', decision: 'ON_TIME', event_at: eventAt, email: 'ahmad@x.com' });
  });

  it('sets the tag bit and its source', async () => {
    const { exec, calls } = recorder();
    await setEarlyJobTag(exec, 'job-1', false, 'TRAFFIC');
    expect(calls[0].sql).toContain('SET early_job = @tagged, early_job_source = @source');
    expect(calls[0].inputs).toMatchObject({ job_id: 'job-1', tagged: false, source: 'TRAFFIC' });
  });
});

describe('payingJobForCcrDay', () => {
  it("finds the CCR's other paying Early Job that day", async () => {
    const { exec, calls } = recorder([{ id: 'job-9', vehicle_number: 'SBA1234X' }]);
    expect(await payingJobForCcrDay(exec, { mobileUserId: 'mu-1', day: '2026-10-14', excludeJobId: 'job-1' }))
      .toEqual({ jobId: 'job-9', vehicleNumber: 'SBA1234X' });
    expect(calls[0].sql).toContain("lg.decision IN ('ON_TIME', 'RESTORED')");
    expect(calls[0].inputs).toMatchObject({ mu: 'mu-1', day: '2026-10-14', job_id: 'job-1' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/claims/earlyJobStore.test.ts`
Expected: FAIL — `toEarlyJobRow` (and the other functions) are not exported.

- [ ] **Step 3: Write minimal implementation** — append to `src/server/claims/earlyJobStore.ts` (add the imports at the top):

```ts
import { sql } from '@/lib/db';
import {
  EARLY_JOB_LOGS,
  isEarlyJobLog,
  type EarlyJobLog,
  type EarlyJobSource,
} from '@/lib/claims/earlyStart';
import type { WorkshopScopePair } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
```

```ts
export interface EarlyJobLogRow {
  decision: EarlyJobLog;
  /** CCR the row is about (Depart, cap); null on office tag rows. */
  mobileUserId: string | null;
  note: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  /** Depart / Start instant the row judged (ISO). */
  eventAt: string | null;
}

export interface EarlyJobRow {
  jobId: string;
  jobRef: string | null;
  vehicleNumber: string | null;
  company: string | null;
  jobTime: string | null;
  /** yyyy-MM-dd ('' when the job has no date). */
  jobDate: string;
  timeSlot: string | null;
  status: string | null;
  pairsRaw: string | null;
  earlyJob: boolean | null;
  source: EarlyJobSource | null;
  latest: EarlyJobLogRow | null;
}

/** Constants only — never user input. */
const LOG_LIST = EARLY_JOB_LOGS.map((d) => `'${d}'`).join(', ');

const EARLY_JOB_SELECT = `
  SELECT j.id AS job_id, j.detail_id, j.vehicle_number, j.company, j.job_time,
    CONVERT(varchar(10), j.job_date, 23) AS job_date, j.time_slot, j.status, j.workshop_scopes,
    j.early_job, j.early_job_source,
    lg.decision, lg.mobile_user_id, lg.note, lg.decided_by_name, lg.created_at AS decided_at, lg.event_at`;

/** Latest Early Job row of `j` (alias lg). */
export const EARLY_JOB_LATEST_APPLY = `
  OUTER APPLY (
    SELECT TOP 1 d.decision, d.mobile_user_id, d.note, d.decided_by_name, d.created_at, d.event_at
    FROM fc_early_start_decisions d
    WHERE d.job_id = j.id AND d.decision IN (${LOG_LIST})
    ORDER BY d.id DESC
  ) lg`;

/** SELECT … FROM fc_detailing_jobs j [hint] OUTER APPLY lg — callers append WHERE. */
export const earlyJobFrom = (hint = ''): string =>
  `${EARLY_JOB_SELECT} FROM fc_detailing_jobs j${hint} ${EARLY_JOB_LATEST_APPLY}`;

const str = (v: unknown): string | null => (v == null || v === '' ? null : String(v));
const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : str(v));
const bit = (v: unknown): boolean | null => (v == null ? null : v === true || Number(v) === 1);

function toLogRow(r: Record<string, unknown>): EarlyJobLogRow | null {
  if (!isEarlyJobLog(r.decision)) return null;
  return {
    decision: r.decision,
    mobileUserId: str(r.mobile_user_id),
    note: str(r.note),
    decidedBy: str(r.decided_by_name),
    decidedAt: iso(r.decided_at),
    eventAt: iso(r.event_at),
  };
}

export function toEarlyJobRow(r: Record<string, unknown>): EarlyJobRow {
  const source = r.early_job_source === 'AUTO' || r.early_job_source === 'TRAFFIC' ? r.early_job_source : null;
  return {
    jobId: String(r.job_id),
    jobRef: str(r.detail_id),
    vehicleNumber: str(r.vehicle_number),
    company: str(r.company),
    jobTime: str(r.job_time),
    jobDate: str(r.job_date) ?? '',
    timeSlot: str(r.time_slot),
    status: str(r.status),
    pairsRaw: str(r.workshop_scopes),
    earlyJob: bit(r.early_job),
    source,
    latest: toLogRow(r),
  };
}

export async function readEarlyJob(
  executor: ClaimExecutor,
  jobId: string,
  opts: { lock?: boolean } = {},
): Promise<EarlyJobRow | null> {
  const hint = opts.lock ? ' WITH (UPDLOCK, HOLDLOCK)' : '';
  const r = await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .query(`${earlyJobFrom(hint)} WHERE j.id = @job_id`);
  const row = r.recordset[0] as Record<string, unknown> | undefined;
  return row ? toEarlyJobRow(row) : null;
}

/** Up to 200 jobs in one round trip (mobile feed). */
export async function readEarlyJobs(executor: ClaimExecutor, jobIds: readonly string[]): Promise<EarlyJobRow[]> {
  if (jobIds.length === 0) return [];
  const req = executor.request();
  const params = jobIds.slice(0, 200).map((id, i) => {
    req.input(`j${i}`, sql.NVarChar(100), id);
    return `@j${i}`;
  });
  const r = await req.query(`${earlyJobFrom()} WHERE j.id IN (${params.join(', ')})`);
  return (r.recordset as Record<string, unknown>[]).map(toEarlyJobRow);
}

export interface EarlyJobLogInsert {
  jobId: string;
  visitSeq: number | null;
  mobileUserId: string | null;
  reportId: string | null;
  decision: EarlyJobLog;
  note: string | null;
  eventAt: Date | null;
  email: string;
  name: string | null;
}

export async function insertEarlyJobLog(executor: ClaimExecutor, row: EarlyJobLogInsert): Promise<void> {
  await executor.request()
    .input('job_id', sql.NVarChar(100), row.jobId)
    .input('visit_seq', sql.Int, row.visitSeq)
    .input('mobile_user_id', sql.NVarChar(100), row.mobileUserId)
    .input('report_id', sql.NVarChar(100), row.reportId)
    .input('decision', sql.VarChar(12), row.decision)
    .input('note', sql.NVarChar(500), row.note)
    .input('event_at', sql.DateTime2, row.eventAt)
    .input('email', sql.NVarChar(255), row.email)
    .input('name', sql.NVarChar(255), row.name)
    .query(`
      INSERT INTO fc_early_start_decisions
        (job_id, visit_seq, mobile_user_id, report_id, decision, note, event_at, decided_by_email, decided_by_name)
      VALUES (@job_id, @visit_seq, @mobile_user_id, @report_id, @decision, @note, @event_at, @email, @name)
    `);
}

export async function setEarlyJobTag(
  executor: ClaimExecutor,
  jobId: string,
  tagged: boolean,
  source: EarlyJobSource,
): Promise<void> {
  await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('tagged', sql.Bit, tagged)
    .input('source', sql.VarChar(10), source)
    .query('UPDATE fc_detailing_jobs SET early_job = @tagged, early_job_source = @source WHERE id = @job_id');
}

export async function writePairs(
  executor: ClaimExecutor,
  jobId: string,
  pairs: readonly WorkshopScopePair[],
): Promise<void> {
  await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('scopes', sql.NVarChar(sql.MAX), JSON.stringify(pairs))
    .query('UPDATE fc_detailing_jobs SET workshop_scopes = @scopes, updated_at = GETDATE() WHERE id = @job_id');
}

/** Another Early Job paying this CCR on `day` (R4), if any. */
export async function payingJobForCcrDay(
  executor: ClaimExecutor,
  args: { mobileUserId: string; day: string; excludeJobId: string },
): Promise<{ jobId: string; vehicleNumber: string | null } | null> {
  const r = await executor.request()
    .input('mu', sql.NVarChar(100), args.mobileUserId)
    .input('day', sql.Date, args.day)
    .input('job_id', sql.NVarChar(100), args.excludeJobId)
    .query<{ id: string; vehicle_number: string | null }>(`
      SELECT TOP 1 j.id, j.vehicle_number
      FROM fc_detailing_jobs j ${EARLY_JOB_LATEST_APPLY}
      WHERE j.early_job = 1 AND j.job_date = @day AND j.id <> @job_id
        AND lg.decision IN ('ON_TIME', 'RESTORED') AND lg.mobile_user_id = @mu
    `);
  const hit = r.recordset[0];
  return hit ? { jobId: hit.id, vehicleNumber: hit.vehicle_number } : null;
}

/** Mobile user id behind a pair's ccrEmail (cap identity for a re-tag). */
export async function mobileUserIdByEmail(executor: ClaimExecutor, email: string): Promise<string | null> {
  const r = await executor.request()
    .input('email', sql.NVarChar(255), email.trim().toLowerCase())
    .query<{ id: string }>('SELECT TOP 1 id FROM mobile_users WHERE LOWER(email) = @email');
  return r.recordset[0]?.id ?? null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/server/claims/earlyJobStore.test.ts && npx tsc --noEmit`
Expected: PASS; no type errors. `wc -l src/server/claims/earlyJobStore.ts` < 400.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/earlyJobStore.ts src/server/claims/earlyJobStore.test.ts
git commit -m "feat(claims): Early Job store — job tag, decision log, CCR-day lookups

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Cap lock, errors and history lines

**Files:**
- Create: `src/server/claims/earlyJobCap.ts`, `src/server/claims/earlyJobHistory.ts`
- Modify: `src/server/detailing/jobActions.ts` (`JobActionKind` union, ~line 33)
- Test: `src/server/claims/earlyJobCap.test.ts`, `src/server/claims/earlyJobHistory.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/server/claims/earlyJobCap.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ payingJobForCcrDay: vi.fn(), rc: 0, queries: [] as string[], inputs: [] as unknown[] }));

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar' } }));
vi.mock('./earlyJobStore', () => ({ payingJobForCcrDay: m.payingJobForCcrDay }));

import { capConflict, EarlyJobError, lockCcrDay } from './earlyJobCap';

const exec = {
  request: () => ({
    input(_n: string, _t: unknown, v: unknown) { m.inputs.push(v); return this; },
    async query(q: string) { m.queries.push(q); return { recordset: [{ rc: m.rc }] }; },
  }),
} as never;

beforeEach(() => { vi.clearAllMocks(); m.rc = 0; m.queries.length = 0; m.inputs.length = 0; });

describe('lockCcrDay (R4)', () => {
  it('takes a transaction applock per CCR per day', async () => {
    await lockCcrDay(exec, 'mu-1', '2026-10-14');
    expect(m.queries[0]).toContain('sp_getapplock');
    expect(m.inputs).toContain('early-job:mu-1:2026-10-14');
  });

  it('409s when the lock times out', async () => {
    m.rc = -1;
    await expect(lockCcrDay(exec, 'mu-1', '2026-10-14')).rejects.toMatchObject({ status: 409 });
  });
});

describe('capConflict', () => {
  it('names the other paying job', async () => {
    m.payingJobForCcrDay.mockResolvedValue({ jobId: 'job-9', vehicleNumber: 'SBA1234X' });
    expect(await capConflict(exec, { mobileUserId: 'mu-1', day: '2026-10-14', jobId: 'job-1' }))
      .toBe('already has the early $25 on SBA1234X for 2026-10-14');
  });

  it('is null when the CCR is free', async () => {
    m.payingJobForCcrDay.mockResolvedValue(null);
    expect(await capConflict(exec, { mobileUserId: 'mu-1', day: '2026-10-14', jobId: 'job-1' })).toBeNull();
  });
});

describe('EarlyJobError', () => {
  it('carries an HTTP status', () => {
    expect(new EarlyJobError('nope', 403)).toMatchObject({ message: 'nope', status: 403, name: 'EarlyJobError' });
  });
});
```

`src/server/claims/earlyJobHistory.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';

const m = vi.hoisted(() => ({ recordJobAction: vi.fn(async () => {}) }));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: m.recordJobAction }));

import { logEarlyJobHistory } from './earlyJobHistory';

describe('logEarlyJobHistory', () => {
  it('writes the EARLY_JOB_* line for each state change', () => {
    logEarlyJobHistory({ jobId: 'job-1', log: 'ON_TIME', detail: 'Departed 08:12', actorEmail: 'a@x.com', actorName: 'Ahmad' });
    logEarlyJobHistory({ jobId: 'job-1', log: 'LATE', detail: null, actorEmail: null, actorName: null });
    expect(m.recordJobAction).toHaveBeenNthCalledWith(1, {
      jobId: 'job-1', action: 'EARLY_JOB_DEPARTED', reason: 'Departed before 08:30 — Early Job $25 kept',
      detail: 'Departed 08:12', actorEmail: 'a@x.com', actorName: 'Ahmad',
    });
    expect(m.recordJobAction).toHaveBeenNthCalledWith(2, expect.objectContaining({ action: 'EARLY_JOB_LATE', reason: 'Early Job $25 held — late' }));
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/server/claims/earlyJobCap.test.ts src/server/claims/earlyJobHistory.test.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Write minimal implementation**

`src/server/detailing/jobActions.ts` — extend the `JobActionKind` union after `'CLAIM_EARLY_START_DECLINED'` (the v1 kinds are removed in Task 22):

```ts
  /** Early Job $25 (spec 2026-10-14): tagged / untagged (office or Traffic),
   *  departed on time, held late, restored by Traffic. */
  | 'EARLY_JOB_TAGGED'
  | 'EARLY_JOB_UNTAGGED'
  | 'EARLY_JOB_DEPARTED'
  | 'EARLY_JOB_LATE'
  | 'EARLY_JOB_RESTORED';
```

(move the terminating `;` from `'CLAIM_EARLY_START_DECLINED'` to the new last member).

`src/server/claims/earlyJobCap.ts`:

```ts
// One early $25 per CCR per SGT day (R4), serialised per CCR-day.
import { sql } from '@/lib/db';
import type { ClaimExecutor } from './projectRunnerClaim';
import { payingJobForCcrDay } from './earlyJobStore';

export class EarlyJobError extends Error {
  constructor(message: string, public readonly status: 400 | 403 | 404 | 409) {
    super(message);
    this.name = 'EarlyJobError';
  }
}

/** Exclusive applock on early-job:<ccr>:<day> for the open transaction. */
export async function lockCcrDay(executor: ClaimExecutor, mobileUserId: string, day: string): Promise<void> {
  const r = await executor.request()
    .input('resource', sql.NVarChar(255), `early-job:${mobileUserId}:${day}`)
    .query<{ rc: number }>(`
      DECLARE @rc INT;
      EXEC @rc = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
      SELECT @rc AS rc;
    `);
  if ((r.recordset[0]?.rc ?? -1) < 0) {
    throw new EarlyJobError('Another Early Job change for this CCR is in progress — try again', 409);
  }
}

/** Why this CCR cannot hold another early $25 on `day`, or null when free. */
export async function capConflict(
  executor: ClaimExecutor,
  args: { mobileUserId: string; day: string; jobId: string },
): Promise<string | null> {
  const other = await payingJobForCcrDay(executor, {
    mobileUserId: args.mobileUserId, day: args.day, excludeJobId: args.jobId,
  });
  return other ? `already has the early $25 on ${other.vehicleNumber ?? 'another job'} for ${args.day}` : null;
}
```

`src/server/claims/earlyJobHistory.ts`:

```ts
// Job History lines for Early Job state changes. Best-effort: a failed write
// is logged, never thrown — the state change itself already committed.
import { recordJobAction, type JobActionKind } from '@/server/detailing/jobActions';
import { EARLY_JOB_AMOUNT, EARLY_JOB_CUTOFF, type EarlyJobLog } from '@/lib/claims/earlyStart';

const KIND: Record<EarlyJobLog, JobActionKind> = {
  TAGGED: 'EARLY_JOB_TAGGED',
  UNTAGGED: 'EARLY_JOB_UNTAGGED',
  ON_TIME: 'EARLY_JOB_DEPARTED',
  LATE: 'EARLY_JOB_LATE',
  RESTORED: 'EARLY_JOB_RESTORED',
};

const REASON: Record<EarlyJobLog, string> = {
  TAGGED: `Tagged Early Job ($${EARLY_JOB_AMOUNT})`,
  UNTAGGED: 'Early Job untagged',
  ON_TIME: `Departed before ${EARLY_JOB_CUTOFF} — Early Job $${EARLY_JOB_AMOUNT} kept`,
  LATE: `Early Job $${EARLY_JOB_AMOUNT} held — late`,
  RESTORED: `Early Job $${EARLY_JOB_AMOUNT} restored`,
};

export function logEarlyJobHistory(e: {
  jobId: string;
  log: EarlyJobLog;
  detail: string | null;
  actorEmail: string | null;
  actorName: string | null;
}): void {
  recordJobAction({
    jobId: e.jobId,
    action: KIND[e.log],
    reason: REASON[e.log],
    detail: e.detail,
    actorEmail: e.actorEmail,
    actorName: e.actorName,
  }).catch((err) => console.error('[early-job] history write failed:', err));
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/server/claims/earlyJobCap.test.ts src/server/claims/earlyJobHistory.test.ts && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/earlyJobCap.ts src/server/claims/earlyJobCap.test.ts src/server/claims/earlyJobHistory.ts src/server/claims/earlyJobHistory.test.ts src/server/detailing/jobActions.ts
git commit -m "feat(claims): Early Job cap lock and history lines

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 9: Auto-tag on job create / edit / cancel

**Files:**
- Create: `src/server/claims/earlyJobTagging.ts`
- Modify: `src/app/api/detailing/route.ts` (POST after the `JOB_CREATED` history block; PATCH before its final `return`; DELETE after `logPatchAudit`)
- Test: `src/server/claims/earlyJobTagging.test.ts`, `src/app/api/detailing/route.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/server/claims/earlyJobTagging.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  hasEarlyJobSchema: vi.fn(),
  readEarlyJob: vi.fn(),
  setEarlyJobTag: vi.fn(),
  insertEarlyJobLog: vi.fn(),
}));

vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema,
  readEarlyJob: m.readEarlyJob,
  setEarlyJobTag: m.setEarlyJobTag,
  insertEarlyJobLog: m.insertEarlyJobLog,
}));
vi.mock('@/lib/db', () => ({ getPool: vi.fn() }));
vi.mock('@/server/events', () => ({ pushJobUpdated: vi.fn() }));
vi.mock('@/server/detailing/jobActions', () => ({ resolveActorName: vi.fn() }));
vi.mock('./earlyJobHistory', () => ({ logEarlyJobHistory: vi.fn() }));

import { applyAutoTag } from './earlyJobTagging';

const row = (over: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'PENDING', pairsRaw: null,
  earlyJob: null, source: null, latest: null, ...over,
});
const exec = {} as never;
const actor = { email: 'cce@x.com', name: 'Mei Ling' };

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
});

describe('applyAutoTag', () => {
  it('tags a job saved with Job Time up to 09:15 and logs TAGGED with no reason', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect(await applyAutoTag(exec, 'job-1', actor)).toEqual({ log: 'TAGGED', jobTime: '08:45' });
    expect(m.setEarlyJobTag).toHaveBeenCalledWith(exec, 'job-1', true, 'AUTO');
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith(exec, expect.objectContaining({
      jobId: 'job-1', decision: 'TAGGED', note: null, mobileUserId: null, email: 'cce@x.com', name: 'Mei Ling',
    }));
  });

  it('untags when Job Time moves past 09:15', async () => {
    m.readEarlyJob.mockResolvedValue(row({ jobTime: '10:00', earlyJob: true, source: 'AUTO' }));
    expect(await applyAutoTag(exec, 'job-1', actor)).toEqual({ log: 'UNTAGGED', jobTime: '10:00' });
    expect(m.setEarlyJobTag).toHaveBeenCalledWith(exec, 'job-1', false, 'AUTO');
  });

  it('leaves the job alone once a visit departed or started', async () => {
    const pairsRaw = JSON.stringify([{ workshop: 'GBS', scope: 'S', seq: 1, departedAt: '2026-10-14T00:10:00Z' }]);
    m.readEarlyJob.mockResolvedValue(row({ jobTime: '10:00', earlyJob: true, pairsRaw }));
    expect(await applyAutoTag(exec, 'job-1', actor)).toBeNull();
    expect(m.setEarlyJobTag).not.toHaveBeenCalled();
  });

  it('is a no-op before the migration ran', async () => {
    m.hasEarlyJobSchema.mockResolvedValue(false);
    expect(await applyAutoTag(exec, 'job-1', actor)).toBeNull();
    expect(m.readEarlyJob).not.toHaveBeenCalled();
  });
});
```

In `src/app/api/detailing/route.test.ts`: add `autoTagAfterSave: vi.fn(async () => {}),` to the `vi.hoisted` object, then the mock next to the others:

```ts
vi.mock('@/server/claims/earlyJobTagging', () => ({ autoTagAfterSave: m.autoTagAfterSave }));
```

and append:

```ts
describe('Early Job auto-tag hooks', () => {
  beforeEach(() => {
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  it('runs after a job is created', async () => {
    m.getPool.mockResolvedValue(makePool([[], [{ cnt: 0 }], [{ next_order: 1 }], []]));
    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: '0930', vehicleNumber: 'SBA1234X', jobTime: '08:45' }));
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(m.autoTagAfterSave).toHaveBeenCalledWith(data.id, { userId: 1, email: 'u@x.com' });
  });

  it('runs when Job Time, date, slot or status changes', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    expect((await PATCH(patchReq({ id: 'job-1', jobTime: '08:45' }))).status).toBe(200);
    expect(m.autoTagAfterSave).toHaveBeenCalledWith('job-1', { userId: 1, email: 'u@x.com' });
  });

  it('skips unrelated edits', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    await PATCH(patchReq({ id: 'job-1', remarks: 'call first' }));
    expect(m.autoTagAfterSave).not.toHaveBeenCalled();
  });

  it('runs after a cancel so the job loses its tag (R6)', async () => {
    m.getPool.mockResolvedValue(makePool([[{ rows: 1 }]]));
    const res = await DELETE(new NextRequest('http://localhost/api/detailing', {
      method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'job-1' }),
    }));
    expect(res.status).toBe(200);
    expect(m.autoTagAfterSave).toHaveBeenCalledWith('job-1', { userId: 1, email: 'u@x.com' });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/server/claims/earlyJobTagging.test.ts src/app/api/detailing/route.test.ts`
Expected: FAIL — `./earlyJobTagging` not found; the route never calls `autoTagAfterSave`.

- [ ] **Step 3: Write minimal implementation**

`src/server/claims/earlyJobTagging.ts`:

```ts
// Auto-tag on save (D3, R1): a job created or edited with Job Time up to 09:15
// becomes an Early Job; one moved later or cancelled loses the tag — only
// while no visit has departed or started, never over Traffic's untag.
import { getPool } from '@/lib/db';
import { pushJobUpdated } from '@/server/events';
import { resolveActorName } from '@/server/detailing/jobActions';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { autoTagDecision } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import { hasEarlyJobSchema, insertEarlyJobLog, readEarlyJob, setEarlyJobTag } from './earlyJobStore';
import { logEarlyJobHistory } from './earlyJobHistory';

export async function applyAutoTag(
  executor: ClaimExecutor,
  jobId: string,
  actor: { email: string; name: string | null },
): Promise<{ log: 'TAGGED' | 'UNTAGGED'; jobTime: string | null } | null> {
  if (!(await hasEarlyJobSchema(executor))) return null;
  const row = await readEarlyJob(executor, jobId);
  if (!row) return null;
  const pairs = normalizeWorkshopScopes(row.pairsRaw);
  const decision = autoTagDecision({
    jobTime: row.jobTime,
    timeSlot: row.timeSlot,
    status: row.status,
    earlyJob: row.earlyJob,
    source: row.source,
    anyVisitStarted: pairs.some((p) => Boolean(p.startedAt || p.departedAt)),
  });
  if (!decision) return null;
  const tagged = decision === 'TAG';
  const log = tagged ? 'TAGGED' : 'UNTAGGED';
  await setEarlyJobTag(executor, jobId, tagged, 'AUTO');
  await insertEarlyJobLog(executor, {
    jobId, visitSeq: null, mobileUserId: null, reportId: null, decision: log,
    note: null, eventAt: null, email: actor.email, name: actor.name,
  });
  return { log, jobTime: row.jobTime };
}

/** Route hook after a job save. Best-effort: never fails the save. */
export async function autoTagAfterSave(jobId: string, actor: { userId: number; email: string }): Promise<void> {
  try {
    const pool = await getPool();
    const name = await resolveActorName(actor.userId, actor.email).catch(() => actor.email);
    const result = await applyAutoTag(pool, jobId, { email: actor.email, name });
    if (!result) return;
    logEarlyJobHistory({
      jobId,
      log: result.log,
      detail: `Automatic — Job Time ${result.jobTime ?? 'blank'}`,
      actorEmail: actor.email,
      actorName: name,
    });
    pushJobUpdated({ id: jobId });
  } catch (err) {
    console.error('[early-job] auto-tag failed:', err);
  }
}
```

`src/app/api/detailing/route.ts`:

1. Import: `import { autoTagAfterSave } from '@/server/claims/earlyJobTagging';`
2. Below `EDITABLE_FIELDS`, add:

```ts
/** Edits that can change whether a job is an Early Job (Job Time ≤ 09:15, R1, R6). */
const EARLY_JOB_FIELDS = ['jobTime', 'jobDate', 'timeSlot', 'status'] as const;
```

3. POST — right after the `JOB_CREATED` history `try { … } catch …` block:

```ts
    // Early Job $25: Job Time up to 09:15 tags the job (best-effort).
    await autoTagAfterSave(id, { userId: user.userId, email: user.email });
```

4. PATCH — immediately before the final `return NextResponse.json({ success: true });`:

```ts
    if (EARLY_JOB_FIELDS.some((k) => k in fields)) {
      await autoTagAfterSave(id, { userId: user.userId, email: user.email });
    }
```

5. DELETE — after the `logPatchAudit(…).catch(…)` call:

```ts
    // A cancelled job earns no $25 (R6) — drop the tag while nothing started.
    await autoTagAfterSave(id, { userId: user.userId, email: user.email });
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/server/claims/earlyJobTagging.test.ts src/app/api/detailing/route.test.ts && npx tsc --noEmit`
Expected: PASS (all existing route tests still green); no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/earlyJobTagging.ts src/server/claims/earlyJobTagging.test.ts src/app/api/detailing/route.ts src/app/api/detailing/route.test.ts
git commit -m "feat(claims): auto-tag Early Job when Job Time is up to 09:15

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
## Task 10: Depart — server settle + `POST /api/mobile/assignments/[id]/depart`

**Files:**
- Create: `src/server/claims/earlyJobDepart.ts`, `src/app/api/mobile/assignments/[id]/depart/route.ts`
- Test: `src/server/claims/earlyJobDepart.test.ts`, `src/app/api/mobile/assignments/[id]/depart/route.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/server/claims/earlyJobDepart.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  hasEarlyJobSchema: vi.fn(),
  readEarlyJob: vi.fn(),
  writePairs: vi.fn(),
  insertEarlyJobLog: vi.fn(),
  lockCcrDay: vi.fn(),
  capConflict: vi.fn(),
  logEarlyJobHistory: vi.fn(),
  pushJobUpdated: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  class Transaction { begin = async () => {}; commit = m.commit; rollback = m.rollback; }
  class Request {}
  return { getPool: async () => ({}), sql: { Transaction, Request, NVarChar: () => 'NVarChar' } };
});
vi.mock('@/server/events', () => ({ pushJobUpdated: m.pushJobUpdated }));
vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob,
  writePairs: m.writePairs, insertEarlyJobLog: m.insertEarlyJobLog,
}));
vi.mock('./earlyJobCap', async (orig) => ({
  ...(await orig<typeof import('./earlyJobCap')>()),
  lockCcrDay: m.lockCcrDay,
  capConflict: m.capConflict,
}));
vi.mock('./earlyJobHistory', () => ({ logEarlyJobHistory: m.logEarlyJobHistory }));

import { departVisit } from './earlyJobDepart';

const sg = (hhmm: string, day = '2026-10-14') => new Date(`${day}T${hhmm}:00+08:00`);
const PAIR = { seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ahmad Rizal', ccrEmail: 'ahmad@x.com' };
const row = (over: Record<string, unknown> = {}, pair: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ ...PAIR, ...pair }]),
  earlyJob: true, source: 'AUTO', latest: { decision: 'TAGGED', mobileUserId: null, note: null, decidedBy: null, decidedAt: null, eventAt: null },
  ...over,
});
const caller = { id: 'mu-1', email: 'ahmad@x.com', fullName: 'Ahmad Rizal' };
const depart = (now: Date, tappedAt: string | null = null) => departVisit({ jobId: 'job-1', caller, tappedAt, now });

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
  m.capConflict.mockResolvedValue(null);
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
});

describe('departVisit', () => {
  it('stamps the visit and moves SCHEDULED → ON_TIME before 08:30', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    const r = await depart(sg('08:12'));
    expect(r).toEqual({ departedAt: sg('08:12').toISOString(), state: 'ON_TIME', outcome: 'ON_TIME', capReached: false });
    expect(m.writePairs.mock.calls[0][2][0]).toMatchObject({ seq: 1, departedAt: sg('08:12').toISOString(), departedBy: 'Ahmad Rizal' });
    expect(m.lockCcrDay).toHaveBeenCalledWith(expect.anything(), 'mu-1', '2026-10-14');
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      decision: 'ON_TIME', visitSeq: 1, mobileUserId: 'mu-1', eventAt: sg('08:12'), note: null,
    }));
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'job-1' });
  });

  it('holds the $25 (LATE) from 08:30', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect((await depart(sg('08:41'))).outcome).toBe('LATE');
    expect(m.lockCcrDay).not.toHaveBeenCalled();
  });

  it('holds a second on-time Early Job the same day (cap, R4)', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    m.capConflict.mockResolvedValue('already has the early $25 on SBA1234X for 2026-10-14');
    const r = await depart(sg('08:05'));
    expect(r).toMatchObject({ state: 'LATE', outcome: 'LATE', capReached: true });
    expect(m.insertEarlyJobLog.mock.calls[0][1].note).toBe('Cap reached — already has the early $25 on SBA1234X for 2026-10-14');
  });

  it('keeps the tap time of a queued offline Depart (R2)', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    const r = await depart(sg('09:02'), sg('08:20').toISOString());
    expect(r).toMatchObject({ departedAt: sg('08:20').toISOString(), outcome: 'ON_TIME' });
  });

  it('stamps an untagged job with no money effect', async () => {
    m.readEarlyJob.mockResolvedValue(row({ earlyJob: null, latest: null }));
    expect(await depart(sg('08:12'))).toMatchObject({ state: 'UNTAGGED', outcome: 'NO_EFFECT' });
    expect(m.writePairs).toHaveBeenCalled();
    expect(m.insertEarlyJobLog).not.toHaveBeenCalled();
  });

  it('returns the first Depart on a replay without writing again', async () => {
    m.readEarlyJob.mockResolvedValue(row({}, { departedAt: sg('08:12').toISOString() }));
    expect(await depart(sg('08:40'))).toMatchObject({ departedAt: sg('08:12').toISOString(), outcome: 'NO_EFFECT' });
    expect(m.writePairs).not.toHaveBeenCalled();
    expect(m.pushJobUpdated).not.toHaveBeenCalled();
  });

  it('409s after Start, before 07:00, or without an open visit — and rolls back', async () => {
    m.readEarlyJob.mockResolvedValue(row({}, { startedAt: sg('08:00').toISOString() }));
    await expect(depart(sg('08:05'))).rejects.toMatchObject({ status: 409, message: 'This visit has already started — Depart comes before Start' });
    m.readEarlyJob.mockResolvedValue(row());
    await expect(depart(sg('06:50'))).rejects.toMatchObject({ status: 409, message: 'Depart opens at 07:00 on the job day (2026-10-14)' });
    m.readEarlyJob.mockResolvedValue(row({}, { ccrEmail: 'other@x.com', ccr: 'Other' }));
    await expect(depart(sg('08:05'))).rejects.toMatchObject({ status: 409, message: 'You have no open visit on this job' });
    expect(m.rollback).toHaveBeenCalledTimes(3);
  });
});
```

`src/app/api/mobile/assignments/[id]/depart/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class EarlyJobError extends Error {
    constructor(message: string, public status: number) { super(message); }
  }
  return { EarlyJobError, getMobileUserFromRequest: vi.fn(), departVisit: vi.fn() };
});

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/server/claims/earlyJobDepart', () => ({ departVisit: m.departVisit }));
vi.mock('@/server/claims/earlyJobCap', () => ({ EarlyJobError: m.EarlyJobError }));

import { POST } from './route';

const req = (body: unknown) => new NextRequest('http://localhost/api/mobile/assignments/job-1/depart', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const params = Promise.resolve({ id: 'job-1' });

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ahmad@x.com', fullName: 'Ahmad Rizal' });
});

describe('POST /api/mobile/assignments/[id]/depart', () => {
  it('401 without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await POST(req({}), { params })).status).toBe(401);
  });

  it('records the Depart with the queued tap time', async () => {
    m.departVisit.mockResolvedValue({ departedAt: 'x', state: 'ON_TIME', outcome: 'ON_TIME', capReached: false });
    const res = await POST(req({ tappedAt: '2026-10-14T00:12:00.000Z' }), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data.state).toBe('ON_TIME');
    expect(m.departVisit).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1', tappedAt: '2026-10-14T00:12:00.000Z',
      caller: { id: 'mu-1', email: 'ahmad@x.com', fullName: 'Ahmad Rizal' },
    }));
  });

  it('passes the EarlyJobError status through', async () => {
    m.departVisit.mockRejectedValue(new m.EarlyJobError('Depart opens at 07:00 on the job day (2026-10-14)', 409));
    const res = await POST(req({}), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Depart opens at 07:00 on the job day (2026-10-14)');
  });

  it('400 on a malformed body', async () => {
    expect((await POST(req({ tappedAt: 42 }), { params })).status).toBe(400);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/server/claims/earlyJobDepart.test.ts "src/app/api/mobile/assignments/[id]/depart/route.test.ts"`
Expected: FAIL — modules not found.

- [ ] **Step 3: Write minimal implementation**

`src/server/claims/earlyJobDepart.ts`:

```ts
// Depart (D4–D6, R2–R4): one tap per visit, before Start. Stamps the caller's
// open pair; on the job's early visit a SCHEDULED Early Job becomes ON_TIME
// (before 08:30, cap permitting) or LATE. Depart on any other job is recorded
// with no money effect.
import { getPool, sql } from '@/lib/db';
import { fmtSgTime } from '@/lib/sgTime';
import { pushJobUpdated } from '@/server/events';
import { pairIsMine } from '@/server/recoveries/recoveryStartGate';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import {
  CAP_NOTE_PREFIX,
  EARLY_JOB_DEPART_OPENS,
  earlyJobState,
  type EarlyJobLog,
  type EarlyJobState,
} from '@/lib/claims/earlyStart';
import { departOutcome, departWindowOpen, resolveDepartInstant } from '@/lib/claims/earlyJobTime';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import { hasEarlyJobSchema, insertEarlyJobLog, readEarlyJob, writePairs, type EarlyJobRow } from './earlyJobStore';
import { capConflict, EarlyJobError, lockCcrDay } from './earlyJobCap';
import { logEarlyJobHistory } from './earlyJobHistory';

export interface DepartCaller {
  id: string;
  email: string;
  fullName: string | null;
}

export interface DepartInput {
  jobId: string;
  caller: DepartCaller;
  /** Client tap time (ISO) — trusted only for a queued offline replay. */
  tappedAt: string | null;
  now: Date;
}

export interface DepartResult {
  departedAt: string;
  state: EarlyJobState;
  /** NO_EFFECT: untagged job, a later visit, or a replay of an earlier Depart. */
  outcome: 'ON_TIME' | 'LATE' | 'NO_EFFECT';
  capReached: boolean;
}

type Pair = WorkshopScopePair & { seq: number };
type Settled = { log: EarlyJobLog | null; note: string | null };
type Applied = { result: DepartResult; settled: Settled; changed: boolean };

function callerOpenPair(pairs: readonly Pair[], caller: DepartCaller): Pair | undefined {
  const name = (caller.fullName ?? '').trim().toLowerCase();
  const email = caller.email.trim().toLowerCase();
  return pairs.find((p) => pairIsMine(p, name, email) && p.completed !== true && p.unsuccessful !== true);
}

/** SCHEDULED → ON_TIME / LATE, only on the job's early visit (Q1), cap-checked (R4). */
async function settle(
  executor: ClaimExecutor,
  row: EarlyJobRow,
  pairs: readonly Pair[],
  seq: number,
  callerId: string,
  at: Date,
): Promise<Settled> {
  const state = earlyJobState(row.earlyJob, row.latest?.decision ?? null);
  if (state !== 'SCHEDULED' || earlyVisitSeq(pairs, row.jobRef, row.timeSlot) !== seq) return { log: null, note: null };
  if (departOutcome(at, row.jobDate) === 'LATE') return { log: 'LATE', note: null };
  await lockCcrDay(executor, callerId, row.jobDate);
  const conflict = await capConflict(executor, { mobileUserId: callerId, day: row.jobDate, jobId: row.jobId });
  return conflict ? { log: 'LATE', note: `${CAP_NOTE_PREFIX} — ${conflict}` } : { log: 'ON_TIME', note: null };
}

async function applyDepart(executor: ClaimExecutor, input: DepartInput): Promise<Applied> {
  const row = await readEarlyJob(executor, input.jobId, { lock: true });
  if (!row) throw new EarlyJobError('Job not found', 404);
  const pairs = withPairSeqs(normalizeWorkshopScopes(row.pairsRaw));
  const pair = callerOpenPair(pairs, input.caller);
  if (!pair) throw new EarlyJobError('You have no open visit on this job', 409);
  const before = earlyJobState(row.earlyJob, row.latest?.decision ?? null);
  if (pair.departedAt) {
    const result: DepartResult = { departedAt: pair.departedAt, state: before, outcome: 'NO_EFFECT', capReached: false };
    return { result, settled: { log: null, note: null }, changed: false };
  }
  if (pair.startedAt) throw new EarlyJobError('This visit has already started — Depart comes before Start', 409);
  const at = resolveDepartInstant(input.now, input.tappedAt);
  if (!departWindowOpen(at, row.jobDate)) {
    throw new EarlyJobError(`Depart opens at ${EARLY_JOB_DEPART_OPENS} on the job day (${row.jobDate})`, 409);
  }
  const departedAt = at.toISOString();
  const by = input.caller.fullName || input.caller.email;
  await writePairs(executor, row.jobId, pairs.map((p) => (p.seq === pair.seq ? { ...p, departedAt, departedBy: by } : p)));
  const settled = await settle(executor, row, pairs, pair.seq, input.caller.id, at);
  if (settled.log) {
    await insertEarlyJobLog(executor, {
      jobId: row.jobId, visitSeq: pair.seq, mobileUserId: input.caller.id, reportId: null,
      decision: settled.log, note: settled.note, eventAt: at, email: input.caller.email, name: by,
    });
  }
  const state = settled.log ? earlyJobState(true, settled.log) : before;
  const outcome = settled.log === 'ON_TIME' || settled.log === 'LATE' ? settled.log : 'NO_EFFECT';
  return { result: { departedAt, state, outcome, capReached: settled.note !== null }, settled, changed: true };
}

/** Record a Depart tap — all-or-nothing, then history + live refresh. */
export async function departVisit(input: DepartInput): Promise<DepartResult> {
  const pool = await getPool();
  if (!(await hasEarlyJobSchema(pool))) throw new EarlyJobError('Depart is not set up on this server yet', 409);
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let applied: Applied;
  try {
    applied = await applyDepart({ request: () => new sql.Request(tx) }, input);
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch((e) => console.error('[early-job] depart rollback failed:', e));
    throw err;
  }
  const { result, settled, changed } = applied;
  if (settled.log) {
    logEarlyJobHistory({
      jobId: input.jobId, log: settled.log, detail: settled.note ?? `Departed ${fmtSgTime(result.departedAt)}`,
      actorEmail: input.caller.email, actorName: input.caller.fullName,
    });
  }
  if (changed) pushJobUpdated({ id: input.jobId });
  return result;
}
```

`src/app/api/mobile/assignments/[id]/depart/route.ts`:

```ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { departVisit } from '@/server/claims/earlyJobDepart';
import { EarlyJobError } from '@/server/claims/earlyJobCap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({ tappedAt: z.string().max(40).optional() });

/**
 * POST /api/mobile/assignments/[id]/depart  { tappedAt? }
 *
 * The CCR taps Depart when leaving for the job (from 07:00 on the job day,
 * before Start). The server stamps the SGT time; `tappedAt` is honoured only
 * for a queued offline tap (see resolveDepartInstant). On a SCHEDULED Early
 * Job's first CCR visit, before 08:30 → ON_TIME, otherwise LATE. A replay of
 * an earlier Depart returns the first stamp unchanged.
 *
 * 200 { success, data: DepartResult } · 400 bad body · 401 · 404 · 409 already
 * started / window not open / not your visit.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Invalid Depart request' }, { status: 400 });
    const data = await departVisit({
      jobId: id,
      caller: { id: String(mobileUser.id), email: mobileUser.email, fullName: mobileUser.fullName ?? null },
      tappedAt: parsed.data.tappedAt ?? null,
      now: new Date(),
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof EarlyJobError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[mobile depart] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to record Depart' }, { status: 500 });
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/server/claims/earlyJobDepart.test.ts "src/app/api/mobile/assignments/[id]/depart/route.test.ts" && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/earlyJobDepart.ts src/server/claims/earlyJobDepart.test.ts "src/app/api/mobile/assignments/[id]/depart"
git commit -m "feat(mobile): Depart tap — on time before 08:30 keeps the Early Job \$25

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 11: Start without Depart → LATE (R3)

**Files:**
- Create: `src/server/claims/earlyJobStart.ts`
- Modify: `src/app/api/mobile/assignments/[id]/start/route.ts` (right after the `if (target) { … }` per-visit stamp block)
- Test: `src/server/claims/earlyJobStart.test.ts`, `src/app/api/mobile/assignments/[id]/start/route.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/server/claims/earlyJobStart.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  hasEarlyJobSchema: vi.fn(),
  readEarlyJob: vi.fn(),
  insertEarlyJobLog: vi.fn(),
  logEarlyJobHistory: vi.fn(),
  pushJobUpdated: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getPool: async () => ({}) }));
vi.mock('@/server/events', () => ({ pushJobUpdated: m.pushJobUpdated }));
vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob, insertEarlyJobLog: m.insertEarlyJobLog,
}));
vi.mock('./earlyJobHistory', () => ({ logEarlyJobHistory: m.logEarlyJobHistory }));

import { markLateOnStart } from './earlyJobStart';

const STARTED = '2026-10-14T00:05:00.000Z';
const row = (pair: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'S', ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com', startedAt: STARTED, ...pair }]),
  earlyJob: true, source: 'AUTO', latest: null, ...over,
});
const caller = { id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar' };

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
});

describe('markLateOnStart', () => {
  it('holds the $25 when the early visit started with no Depart', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    await markLateOnStart('job-1', caller);
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith({}, expect.objectContaining({
      decision: 'LATE', visitSeq: 1, mobileUserId: 'mu-1', note: 'Started without Depart', eventAt: new Date(STARTED),
    }));
    expect(m.logEarlyJobHistory).toHaveBeenCalledWith(expect.objectContaining({ log: 'LATE', detail: 'Started without Depart' }));
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'job-1' });
  });

  it('does nothing after a Depart, on untagged jobs, or once settled', async () => {
    for (const r of [
      row({ departedAt: '2026-10-14T00:01:00.000Z' }),
      row({}, { earlyJob: null }),
      row({}, { latest: { decision: 'ON_TIME', mobileUserId: 'mu-1', note: null, decidedBy: null, decidedAt: null, eventAt: null } }),
    ]) {
      m.readEarlyJob.mockResolvedValue(r);
      await markLateOnStart('job-1', caller);
    }
    expect(m.insertEarlyJobLog).not.toHaveBeenCalled();
  });

  it('never throws (Start must not fail over the $25)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.readEarlyJob.mockRejectedValue(new Error('db down'));
    await expect(markLateOnStart('job-1', caller)).resolves.toBeUndefined();
    vi.mocked(console.error).mockRestore();
  });
});
```

In `src/app/api/mobile/assignments/[id]/start/route.test.ts`: add `markLateOnStart: vi.fn(async () => {}),` to `vi.hoisted`, the mock

```ts
vi.mock('@/server/claims/earlyJobStart', () => ({ markLateOnStart: m.markLateOnStart }));
```

and append:

```ts
describe('POST /api/mobile/assignments/[id]/start — Early Job', () => {
  it('checks for a Start with no Depart after stamping the visit (R3)', async () => {
    const scopes = JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ravi Kumar', ccrEmail: 'ravi@goldbellcorp.com' }]);
    const { pool } = makePool([
      [{ ...JOB, workshop_scopes: scopes }],
      [{ full_name: 'Ravi Kumar' }],
      [{ date_of_actual_detail: '2026-10-14', job_time: '08:45', workshop_scopes: scopes }],
      [], // pair stamp
      [], // runner token lookup — none
    ]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ currentMileage: 81204 }), { params });
    expect(res.status).toBe(200);
    expect(m.markLateOnStart).toHaveBeenCalledWith('job-1', { id: 'mu-1', email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' });
  });

  it('skips the check when no visit of the caller was started', async () => {
    const { pool } = poolFor();
    m.getPool.mockResolvedValue(pool);
    await POST(startReq({ currentMileage: 81204 }), { params });
    expect(m.markLateOnStart).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/server/claims/earlyJobStart.test.ts "src/app/api/mobile/assignments/[id]/start/route.test.ts"`
Expected: FAIL — `./earlyJobStart` not found; Start never calls `markLateOnStart`.

- [ ] **Step 3: Write minimal implementation**

`src/server/claims/earlyJobStart.ts`:

```ts
// R3: a Start with no Depart on a SCHEDULED Early Job counts as late. Called
// by the Start route after it stamps the visit. Best-effort by design — Start
// must never fail over the $25; if this misses, the job stays SCHEDULED and
// the report submit still strips the $25 (only ON_TIME / RESTORED pay).
import { getPool } from '@/lib/db';
import { pushJobUpdated } from '@/server/events';
import { pairIsMine } from '@/server/recoveries/recoveryStartGate';
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { earlyJobState } from '@/lib/claims/earlyStart';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import { hasEarlyJobSchema, insertEarlyJobLog, readEarlyJob } from './earlyJobStore';
import { logEarlyJobHistory } from './earlyJobHistory';
import type { DepartCaller } from './earlyJobDepart';

const NOTE = 'Started without Depart';

export async function markLateOnStart(jobId: string, caller: DepartCaller): Promise<void> {
  try {
    const pool = await getPool();
    if (!(await hasEarlyJobSchema(pool))) return;
    const row = await readEarlyJob(pool, jobId);
    if (!row || earlyJobState(row.earlyJob, row.latest?.decision ?? null) !== 'SCHEDULED') return;
    const pairs = withPairSeqs(normalizeWorkshopScopes(row.pairsRaw));
    const seq = earlyVisitSeq(pairs, row.jobRef, row.timeSlot);
    const pair = pairs.find((p) => p.seq === seq);
    const mine = pair && pairIsMine(pair, (caller.fullName ?? '').trim().toLowerCase(), caller.email.trim().toLowerCase());
    if (!pair?.startedAt || pair.departedAt || !mine) return;
    await insertEarlyJobLog(pool, {
      jobId, visitSeq: seq, mobileUserId: caller.id, reportId: null, decision: 'LATE',
      note: NOTE, eventAt: new Date(pair.startedAt), email: caller.email, name: caller.fullName,
    });
    logEarlyJobHistory({ jobId, log: 'LATE', detail: NOTE, actorEmail: caller.email, actorName: caller.fullName });
    pushJobUpdated({ id: jobId });
  } catch (err) {
    console.error('[early-job] start-without-depart check failed:', err);
  }
}
```

`src/app/api/mobile/assignments/[id]/start/route.ts`:

1. Import: `import { markLateOnStart } from '@/server/claims/earlyJobStart';`
2. Directly after the closing `}` of `if (target) { … UPDATE fc_detailing_jobs SET workshop_scopes … }`:

```ts
    // Early Job $25: a Start with no Depart on a SCHEDULED job is late (R3).
    if (target) await markLateOnStart(id, { id: String(mobileUser.id), email: mobileUser.email, fullName: attendedBy });
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/server/claims/earlyJobStart.test.ts "src/app/api/mobile/assignments/[id]/start/route.test.ts" && npx tsc --noEmit`
Expected: PASS (existing Start tests unchanged); no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/earlyJobStart.ts src/server/claims/earlyJobStart.test.ts "src/app/api/mobile/assignments/[id]/start"
git commit -m "feat(claims): Start without Depart holds the Early Job \$25

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 12: List tagged jobs + `GET /api/detailing/early-starts`

**Files:**
- Create: `src/server/claims/earlyJobList.ts`
- Modify: `src/app/api/detailing/early-starts/route.ts` (full rewrite below)
- Test: `src/server/claims/earlyJobList.test.ts`, `src/app/api/detailing/early-starts/route.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/server/claims/earlyJobList.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar', Date: 'Date' } }));

import { loadEarlyJobs, toEarlyJobItem } from './earlyJobList';
import type { EarlyJobRow } from './earlyJobStore';

const sgIso = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();

const row = (over: Partial<EarlyJobRow> = {}): EarlyJobRow => ({
  jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: 'Acme', jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ahmad Rizal', ccrEmail: 'ahmad@x.com', departedAt: sgIso('08:18'), startedAt: sgIso('09:02') }]),
  earlyJob: true, source: 'AUTO',
  latest: { decision: 'ON_TIME', mobileUserId: 'mu-1', note: null, decidedBy: 'Ahmad Rizal', decidedAt: sgIso('08:18'), eventAt: sgIso('08:18') },
  ...over,
});

describe('toEarlyJobItem', () => {
  it('builds the Command Center row from the early visit', () => {
    expect(toEarlyJobItem(row())).toEqual({
      jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: 'Acme', jobTime: '08:45',
      jobDate: '2026-10-14', state: 'ON_TIME', source: 'AUTO', taggable: true, visitSeq: 1,
      ccrName: 'Ahmad Rizal', ccrEmail: 'ahmad@x.com', mobileUserId: 'mu-1',
      departedAt: sgIso('08:18'), startedAt: sgIso('09:02'), departLabel: '12 min before 08:30',
      decidedBy: 'Ahmad Rizal', decidedAt: sgIso('08:18'), note: null,
    });
  });

  it('shows an unassigned tagged job as SCHEDULED with no CCR', () => {
    const item = toEarlyJobItem(row({ pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'S' }]), latest: null }));
    expect(item).toMatchObject({ state: 'SCHEDULED', ccrName: null, departedAt: null, departLabel: null });
  });
});

function executor(rows: Record<string, unknown>[]) {
  const inputs: Record<string, unknown> = {};
  let text = '';
  const exec = {
    request: () => ({
      input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return this; },
      query: async (q: string) => { text = q; return { recordset: rows }; },
    }),
  };
  return { exec: exec as never, inputs, sql: () => text };
}

const raw = (id: string, jobTime: string) => ({
  job_id: id, detail_id: null, vehicle_number: id, company: null, job_time: jobTime, job_date: '2026-10-14',
  time_slot: '0930', status: null, workshop_scopes: null, early_job: 1, early_job_source: 'AUTO',
  decision: null, mobile_user_id: null, note: null, decided_by_name: null, decided_at: null, event_at: null,
});

describe('loadEarlyJobs', () => {
  it("lists the day's tagged jobs and Traffic-untagged ones, earliest Job Time first", async () => {
    const { exec, inputs, sql } = executor([raw('b', '09:00'), raw('a', '07:30')]);
    const items = await loadEarlyJobs(exec, { date: '2026-10-14' });
    expect(items.map((i) => i.jobId)).toEqual(['a', 'b']);
    expect(inputs.date).toBe('2026-10-14');
    expect(sql()).toContain("(j.early_job = 1 OR (j.early_job = 0 AND j.early_job_source = 'TRAFFIC'))");
    expect(sql()).toContain("j.status <> 'CANCELLED'");
  });

  it('returns one job whatever its tag (drawer toggle)', async () => {
    const { exec, inputs, sql } = executor([raw('job-1', '10:00')]);
    const [item] = await loadEarlyJobs(exec, { jobId: 'job-1' });
    expect(item).toMatchObject({ state: 'SCHEDULED', taggable: false });
    expect(inputs.job_id).toBe('job-1');
    expect(sql()).toContain('j.id = @job_id');
  });

  it('rejects a malformed date', async () => {
    const { exec } = executor([]);
    await expect(loadEarlyJobs(exec, { date: '14/10/2026' })).rejects.toThrow('Invalid Early Job date');
  });
});
```

`src/app/api/detailing/early-starts/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleView: vi.fn(),
  loadEarlyJobs: vi.fn(),
  hasEarlyJobSchema: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ AuthError: class extends Error { status = 401; } }));
vi.mock('@/lib/db', () => ({ getReadPool: async () => ({ request: () => ({}) }) }));
vi.mock('@/server/accessControl', () => ({ requireModuleView: m.requireModuleView }));
vi.mock('@/server/claims/earlyJobList', () => ({ loadEarlyJobs: m.loadEarlyJobs }));
vi.mock('@/server/claims/earlyJobStore', () => ({ hasEarlyJobSchema: m.hasEarlyJobSchema }));

import { GET } from './route';

const get = (qs: string) => new NextRequest(`http://localhost/api/detailing/early-starts?${qs}`);

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleView.mockResolvedValue({ userId: 1 });
  m.hasEarlyJobSchema.mockResolvedValue(true);
  m.loadEarlyJobs.mockResolvedValue([{ jobId: 'job-1' }]);
});

describe('GET /api/detailing/early-starts', () => {
  it('returns the tagged jobs with the rule constants', async () => {
    const res = await GET(get('date=2026-10-14'));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ cutoff: '08:30', tagLimit: '09:15', amount: 25, items: [{ jobId: 'job-1' }] });
    expect(m.loadEarlyJobs).toHaveBeenCalledWith(expect.anything(), { date: '2026-10-14' });
  });

  it('400 without a date or job', async () => {
    expect((await GET(get('date=nope'))).status).toBe(400);
  });

  it('returns an empty list before the migration ran', async () => {
    m.hasEarlyJobSchema.mockResolvedValue(false);
    expect((await (await GET(get('jobId=job-1'))).json()).data.items).toEqual([]);
    expect(m.loadEarlyJobs).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/server/claims/earlyJobList.test.ts src/app/api/detailing/early-starts/route.test.ts`
Expected: FAIL — `./earlyJobList` not found; the route still returns v1 data.

- [ ] **Step 3: Write minimal implementation**

`src/server/claims/earlyJobList.ts`:

```ts
// Early jobs for the Command Center: the day's tagged jobs from the moment
// they are tagged (plus the ones Traffic untagged, so they can be re-tagged),
// or one job whatever its tag (drawer toggle, Claim / Allowance card).
import { sql } from '@/lib/db';
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { earlyJobState, type EarlyJobSource, type EarlyJobState } from '@/lib/claims/earlyStart';
import { cutoffLabel, isTaggableJobTime, parseJobTimeMinutes } from '@/lib/claims/earlyJobTime';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import { earlyJobFrom, toEarlyJobRow, type EarlyJobRow } from './earlyJobStore';

export interface EarlyJobItem {
  jobId: string;
  jobRef: string | null;
  vehicleNumber: string | null;
  company: string | null;
  jobTime: string | null;
  jobDate: string;
  state: EarlyJobState;
  source: EarlyJobSource | null;
  /** Job Time ≤ 09:15 — Re-tag allowed. */
  taggable: boolean;
  /** The visit the $25 rides on (first CCR visit, Q1). */
  visitSeq: number | null;
  ccrName: string | null;
  ccrEmail: string | null;
  /** CCR the latest Depart / decision row is about (cap identity). */
  mobileUserId: string | null;
  departedAt: string | null;
  startedAt: string | null;
  /** "12 min before 08:30" / "17 min late". */
  departLabel: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  note: string | null;
}

export type EarlyJobFilter = { date: string } | { jobId: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function toEarlyJobItem(row: EarlyJobRow): EarlyJobItem {
  const pairs = withPairSeqs(normalizeWorkshopScopes(row.pairsRaw));
  const visitSeq = earlyVisitSeq(pairs, row.jobRef, row.timeSlot);
  const pair = pairs.find((p) => p.seq === visitSeq);
  const departedAt = pair?.departedAt ?? null;
  return {
    jobId: row.jobId,
    jobRef: row.jobRef,
    vehicleNumber: row.vehicleNumber,
    company: row.company,
    jobTime: row.jobTime,
    jobDate: row.jobDate,
    state: earlyJobState(row.earlyJob, row.latest?.decision ?? null),
    source: row.source,
    taggable: isTaggableJobTime(row.jobTime),
    visitSeq,
    ccrName: pair?.ccr ?? null,
    ccrEmail: pair?.ccrEmail ?? null,
    mobileUserId: row.latest?.mobileUserId ?? null,
    departedAt,
    startedAt: pair?.startedAt ?? null,
    departLabel: cutoffLabel(departedAt),
    decidedBy: row.latest?.decidedBy ?? null,
    decidedAt: row.latest?.decidedAt ?? null,
    note: row.latest?.note ?? null,
  };
}

function whereFor(req: sql.Request, filter: EarlyJobFilter): string {
  if ('jobId' in filter) {
    req.input('job_id', sql.NVarChar(100), filter.jobId);
    return 'j.id = @job_id';
  }
  if (!DATE_RE.test(filter.date)) throw new Error(`Invalid Early Job date: ${filter.date}`);
  req.input('date', sql.Date, filter.date);
  return `j.job_date = @date
    AND (j.early_job = 1 OR (j.early_job = 0 AND j.early_job_source = 'TRAFFIC'))
    AND (j.status IS NULL OR j.status <> 'CANCELLED')`;
}

const jobTimeOrder = (i: EarlyJobItem): number => parseJobTimeMinutes(i.jobTime) ?? 24 * 60;

export async function loadEarlyJobs(executor: ClaimExecutor, filter: EarlyJobFilter): Promise<EarlyJobItem[]> {
  const req = executor.request();
  const where = whereFor(req, filter);
  const r = await req.query(`${earlyJobFrom()} WHERE ${where}`);
  return (r.recordset as Record<string, unknown>[])
    .map((raw) => toEarlyJobItem(toEarlyJobRow(raw)))
    .sort((a, b) => jobTimeOrder(a) - jobTimeOrder(b));
}
```

`src/app/api/detailing/early-starts/route.ts` (replace the whole file):

```ts
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { requireModuleView } from '@/server/accessControl';
import { hasEarlyJobSchema } from '@/server/claims/earlyJobStore';
import { loadEarlyJobs, type EarlyJobFilter } from '@/server/claims/earlyJobList';
import { EARLY_JOB_AMOUNT, EARLY_JOB_CUTOFF, EARLY_JOB_TAG_LIMIT } from '@/lib/claims/earlyStart';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const META = { cutoff: EARLY_JOB_CUTOFF, tagLimit: EARLY_JOB_TAG_LIMIT, amount: EARLY_JOB_AMOUNT };

function parseFilter(params: URLSearchParams): EarlyJobFilter | null {
  const jobId = params.get('jobId')?.trim();
  if (jobId) return jobId.length <= 100 ? { jobId } : null;
  const date = params.get('date')?.trim() ?? '';
  return DATE_RE.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ? { date } : null;
}

/**
 * GET /api/detailing/early-starts?date=YYYY-MM-DD | ?jobId=<id>
 *
 * Early Job $25 — the board day's tagged jobs (Command Center section) or one
 * job (drawer toggle / Claim card). Command Center viewers read; changing the
 * tag is POST ./decision behind detailing::authorize-early-start.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'detailing');
    const filter = parseFilter(new URL(request.url).searchParams);
    if (!filter) {
      return NextResponse.json({ success: false, data: null, error: 'Pass date=YYYY-MM-DD or jobId' }, { status: 400 });
    }
    const pool = await getReadPool();
    const executor = { request: () => pool.request() };
    if (!(await hasEarlyJobSchema(executor))) {
      return NextResponse.json({ success: true, data: { ...META, items: [] }, error: null });
    }
    const items = await loadEarlyJobs(executor, filter);
    return NextResponse.json({ success: true, data: { ...META, items }, error: null });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, data: null, error: error.message }, { status: error.status });
    }
    console.error('[detailing/early-starts] GET failed:', error);
    return NextResponse.json({ success: false, data: null, error: 'Failed to load early jobs' }, { status: 500 });
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/server/claims/earlyJobList.test.ts src/app/api/detailing/early-starts/route.test.ts && npx tsc --noEmit`
Expected: PASS. `tsc` may now report the v1 web hook (`_lib/earlyStarts.ts`) still typing the response as `EarlyStartItem` — it only imports types, so no error is expected; if one appears, it is resolved in Task 19 / 22, note it and continue.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/earlyJobList.ts src/server/claims/earlyJobList.test.ts src/app/api/detailing/early-starts/route.ts src/app/api/detailing/early-starts/route.test.ts
git commit -m "feat(claims): early-starts API lists tagged Early Jobs

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 13: Traffic decisions — UNTAG / RESTORE / RETAG

**Files:**
- Create: `src/server/claims/earlyJobReport.ts` (`findEarlyReport` here; `earlyJobPaysForReport` added in Task 14), `src/server/claims/earlyJobDecide.ts`
- Modify: `src/app/api/detailing/early-starts/decision/route.ts` (full rewrite), `route.test.ts` (full rewrite)
- Test: `src/server/claims/earlyJobDecide.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/server/claims/earlyJobDecide.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  hasEarlyJobSchema: vi.fn(),
  readEarlyJob: vi.fn(),
  setEarlyJobTag: vi.fn(),
  insertEarlyJobLog: vi.fn(),
  mobileUserIdByEmail: vi.fn(),
  lockCcrDay: vi.fn(),
  capConflict: vi.fn(),
  findEarlyReport: vi.fn(),
  runAmendment: vi.fn(),
  auditAmendment: vi.fn(),
  resolveVisitEligibility: vi.fn(),
  logEarlyJobHistory: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  class Transaction { begin = async () => {}; commit = m.commit; rollback = m.rollback; }
  class Request {}
  return { getPool: async () => ({}), sql: { Transaction, Request, NVarChar: () => 'NVarChar', Date: 'Date' } };
});
vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob, setEarlyJobTag: m.setEarlyJobTag,
  insertEarlyJobLog: m.insertEarlyJobLog, mobileUserIdByEmail: m.mobileUserIdByEmail,
  earlyJobFrom: () => '', toEarlyJobRow: vi.fn(),
}));
vi.mock('./earlyJobCap', async (orig) => ({
  ...(await orig<typeof import('./earlyJobCap')>()), lockCcrDay: m.lockCcrDay, capConflict: m.capConflict,
}));
vi.mock('./earlyJobReport', () => ({ findEarlyReport: m.findEarlyReport }));
vi.mock('./visitEligibility', () => ({ resolveVisitEligibility: m.resolveVisitEligibility }));
vi.mock('@/server/detailing/amendReport', () => ({ runAmendment: m.runAmendment, auditAmendment: m.auditAmendment }));
vi.mock('./earlyJobHistory', () => ({ logEarlyJobHistory: m.logEarlyJobHistory }));

import { decideEarlyJob } from './earlyJobDecide';

const sgIso = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();
const latest = (decision: string, mobileUserId: string | null = 'mu-1') =>
  ({ decision, mobileUserId, note: null, decidedBy: null, decidedAt: null, eventAt: null });
const row = (over: Record<string, unknown> = {}, pair: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'S', ccr: 'Ahmad', ccrEmail: 'ahmad@x.com', ...pair }]),
  earlyJob: true, source: 'AUTO', latest: null, ...over,
});
const REPORT = { reportId: 'rep-1', numberOfDetail: 1, tier: null as string | null, mobileUserId: 'mu-1', ccrEmail: 'ahmad@x.com', ccrName: 'Ahmad' };
const actor = { userId: 7, email: 'lee@x.com', fullName: 'Lee K' };
const decide = (action: 'UNTAG' | 'RESTORE' | 'RETAG', note: string | null = null) =>
  decideEarlyJob({ jobId: 'job-1', action, note, actor });

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
  m.capConflict.mockResolvedValue(null);
  m.findEarlyReport.mockResolvedValue(null);
  m.resolveVisitEligibility.mockResolvedValue({ allowed: null });
  m.runAmendment.mockResolvedValue({ newId: 'rep-2', target: { id: 'rep-1' } });
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
});

describe('decideEarlyJob', () => {
  it('untags a scheduled job without a reason and remembers it was Traffic', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    const r = await decide('UNTAG');
    expect(r).toMatchObject({ changed: true, item: { state: 'UNTAGGED', decidedBy: 'Lee K' } });
    expect(m.setEarlyJobTag).toHaveBeenCalledWith(expect.anything(), 'job-1', false, 'TRAFFIC');
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ decision: 'UNTAGGED', note: null }));
    expect(m.runAmendment).not.toHaveBeenCalled();
    expect(m.logEarlyJobHistory).toHaveBeenCalledWith(expect.objectContaining({ log: 'UNTAGGED' }));
  });

  it('restores a late job and amends the filed report +$25', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('LATE') }, { departedAt: sgIso('08:41') }));
    m.findEarlyReport.mockResolvedValue(REPORT);
    const r = await decide('RESTORE', 'Traffic jam on PIE');
    expect(r.item.state).toBe('RESTORED');
    expect(m.lockCcrDay).toHaveBeenCalledWith(expect.anything(), 'mu-1', '2026-10-14');
    expect(m.runAmendment).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      reportId: 'rep-1',
      actor: { kind: 'WEB', userId: 7, email: 'lee@x.com', fullName: 'Lee K' },
      patch: { numberOfDetail: 1, majorJobClaim: '25' },
      changeReason: 'Early Job $25 added by Lee K: Traffic jam on PIE',
    }));
    expect(m.setEarlyJobTag).not.toHaveBeenCalled();
    expect(m.insertEarlyJobLog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ decision: 'RESTORED', reportId: 'rep-2' }));
    expect(m.auditAmendment).toHaveBeenCalled();
  });

  it('untags an on-time job with a reason and amends the $25 out', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('ON_TIME') }, { departedAt: sgIso('08:10') }));
    m.findEarlyReport.mockResolvedValue({ ...REPORT, tier: '25' });
    await decide('UNTAG', 'Departed from home, not the office');
    expect(m.runAmendment.mock.calls[0][1].patch).toEqual({ numberOfDetail: 1, majorJobClaim: null });
  });

  it('re-tags a job that already departed on time straight to ON_TIME (cap-checked)', async () => {
    m.readEarlyJob.mockResolvedValue(row({ earlyJob: false, source: 'TRAFFIC', latest: latest('UNTAGGED', null) }, { departedAt: sgIso('08:10') }));
    m.mobileUserIdByEmail.mockResolvedValue('mu-1');
    const r = await decide('RETAG');
    expect(r.item.state).toBe('ON_TIME');
    expect(m.setEarlyJobTag).toHaveBeenCalledWith(expect.anything(), 'job-1', true, 'TRAFFIC');
    expect(m.capConflict).toHaveBeenCalledWith(expect.anything(), { mobileUserId: 'mu-1', day: '2026-10-14', jobId: 'job-1' });
  });

  it('refuses without a reason, on your own visit, over the cap, or after 09:15 — and rolls back', async () => {
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('LATE') }));
    await expect(decide('RESTORE')).rejects.toMatchObject({ status: 400, message: 'A reason is required' });
    await expect(decideEarlyJob({ jobId: 'job-1', action: 'UNTAG', note: null, actor: { ...actor, email: 'AHMAD@x.com' } }))
      .rejects.toMatchObject({ status: 403 });
    m.capConflict.mockResolvedValue('already has the early $25 on SBA1234X for 2026-10-14');
    await expect(decide('RESTORE', 'ok then')).rejects.toMatchObject({
      status: 409, message: 'Ahmad already has the early $25 on SBA1234X for 2026-10-14. Untag that one first.',
    });
    m.readEarlyJob.mockResolvedValue(row({ earlyJob: false, source: 'TRAFFIC', jobTime: '10:00' }));
    await expect(decide('RETAG')).rejects.toMatchObject({ status: 409 });
    expect(m.rollback).toHaveBeenCalledTimes(4);
    expect(m.runAmendment).not.toHaveBeenCalled();
  });
});
```

`src/app/api/detailing/early-starts/decision/route.test.ts` (replace the whole file):

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public status: number) { super(message); }
  }
  class EarlyJobError extends Error {
    constructor(message: string, public status: number) { super(message); }
  }
  return { AuthError, EarlyJobError, requireModuleAction: vi.fn(), decideEarlyJob: vi.fn(), pushJobUpdated: vi.fn() };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/events', () => ({ pushJobUpdated: m.pushJobUpdated }));
vi.mock('@/server/detailing/amendReport', () => ({ AmendError: class extends Error { status = 409; } }));
vi.mock('@/server/claims/earlyJobDecide', () => ({ decideEarlyJob: m.decideEarlyJob }));
vi.mock('@/server/claims/earlyJobCap', () => ({ EarlyJobError: m.EarlyJobError }));

import { POST } from './route';

const TRAFFIC = { userId: 7, email: 'traffic@x.com', role: 'traffic_controller', fullName: 'Lee K' };
const post = (body: unknown) =>
  new NextRequest('http://localhost/api/detailing/early-starts/decision', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(TRAFFIC);
  m.decideEarlyJob.mockResolvedValue({ item: { state: 'UNTAGGED' }, changed: true });
});

describe('POST /api/detailing/early-starts/decision', () => {
  it('is Traffic-only (detailing::authorize-early-start)', async () => {
    await POST(post({ jobId: 'job-1', decision: 'UNTAG' }));
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'detailing', 'authorize-early-start', {
      legacyRoles: ['traffic_controller'],
    });
  });

  it('passes the action, note and actor and pushes a live refresh', async () => {
    const res = await POST(post({ jobId: 'job-1', decision: 'RESTORE', note: '  Jam on PIE ' }));
    expect(res.status).toBe(200);
    expect(m.decideEarlyJob).toHaveBeenCalledWith({
      jobId: 'job-1', action: 'RESTORE', note: 'Jam on PIE',
      actor: { userId: 7, email: 'traffic@x.com', fullName: 'Lee K' },
    });
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'job-1' });
  });

  it('400 on an unknown decision (v1 AUTHORIZED is gone)', async () => {
    expect((await POST(post({ jobId: 'job-1', decision: 'AUTHORIZED' }))).status).toBe(400);
    expect(m.decideEarlyJob).not.toHaveBeenCalled();
  });

  it('maps EarlyJobError statuses', async () => {
    m.decideEarlyJob.mockRejectedValue(new m.EarlyJobError('A reason is required', 400));
    const res = await POST(post({ jobId: 'job-1', decision: 'RESTORE' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('A reason is required');
  });

  it('403 without the grant', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Forbidden', 403));
    expect((await POST(post({ jobId: 'job-1', decision: 'UNTAG' }))).status).toBe(403);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/server/claims/earlyJobDecide.test.ts src/app/api/detailing/early-starts/decision/route.test.ts`
Expected: FAIL — `./earlyJobDecide` not found; route still validates v1 bodies.

- [ ] **Step 3: Write minimal implementation**

`src/server/claims/earlyJobReport.ts`:

```ts
// The filed report the Early Job $25 rides on: the effective (un-amended,
// non-failed) report of the job's early visit.
import { sql } from '@/lib/db';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';
import type { ClaimExecutor } from './projectRunnerClaim';

export interface EarlyReport {
  reportId: string;
  numberOfDetail: number;
  tier: string | null;
  mobileUserId: string;
  ccrEmail: string | null;
  ccrName: string | null;
}

export async function findEarlyReport(
  executor: ClaimExecutor,
  jobId: string,
  visitSeq: number | null,
): Promise<EarlyReport | null> {
  const r = await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('seq', sql.Int, visitSeq)
    .query<Record<string, unknown>>(`
      SELECT TOP 1 dr.id, dr.number_of_detail, dr.major_job_claim, dr.mobile_user_id, mu.email, mu.full_name
      FROM detailing_reports dr
      LEFT JOIN mobile_users mu ON mu.id = dr.mobile_user_id
      WHERE dr.detailing_job_id = @job_id AND ${effectiveReportPredicate('dr')} AND dr.failed_at IS NULL
        AND (@seq IS NULL OR dr.visit_seq IS NULL OR dr.visit_seq = @seq)
      ORDER BY dr.submitted_at DESC
    `);
  const hit = r.recordset[0];
  if (!hit) return null;
  return {
    reportId: String(hit.id),
    numberOfDetail: Number(hit.number_of_detail ?? 0),
    tier: hit.major_job_claim == null || hit.major_job_claim === '' ? null : String(hit.major_job_claim),
    mobileUserId: String(hit.mobile_user_id),
    ccrEmail: hit.email == null ? null : String(hit.email),
    ccrName: hit.full_name == null ? null : String(hit.full_name),
  };
}
```

`src/server/claims/earlyJobDecide.ts`:

```ts
// Traffic's Early Job controls (D6): Untag, Restore, Re-tag. Money moves only
// when the $25 starts or stops paying AND the visit's report is filed — then
// the claim-amendment chain (WEB actor) adds or removes the `25`, so the claim
// row, timesheet, Job Statement and an APPROVED claim's Finance delta follow.
// The tag, the log row and the amendment commit in one transaction.
import { getPool, sql } from '@/lib/db';
import { auditAmendment, runAmendment, type AmendInput } from '@/server/detailing/amendReport';
import {
  EARLY_JOB_AMOUNT,
  earlyJobPays,
  type EarlyJobAction,
  type EarlyJobLog,
  type EarlyJobState,
} from '@/lib/claims/earlyStart';
import { reasonRequired, trafficTransition } from '@/lib/claims/earlyJobMachine';
import { tierAfterEarlyChange } from '@/lib/claims/earlyJobTier';
import type { ClaimExecutor } from './projectRunnerClaim';
import { resolveVisitEligibility } from './visitEligibility';
import { hasEarlyJobSchema, insertEarlyJobLog, mobileUserIdByEmail, readEarlyJob, setEarlyJobTag } from './earlyJobStore';
import { capConflict, EarlyJobError, lockCcrDay } from './earlyJobCap';
import { findEarlyReport, type EarlyReport } from './earlyJobReport';
import { toEarlyJobItem, type EarlyJobItem } from './earlyJobList';
import { logEarlyJobHistory } from './earlyJobHistory';

export interface EarlyJobActor {
  userId: number;
  email: string;
  fullName: string;
}

export interface DecideEarlyJobInput {
  jobId: string;
  action: EarlyJobAction;
  note: string | null;
  actor: EarlyJobActor;
}

export interface DecideEarlyJobResult {
  item: EarlyJobItem;
  changed: boolean;
}

type Amended = { newId: string; audit: () => void } | null;
type Applied = { item: EarlyJobItem; log: EarlyJobLog; amended: Amended };

const MIN_REASON = 3;
const sameEmail = (a: string | null, b: string) => Boolean(a && a.trim().toLowerCase() === b.trim().toLowerCase());

function guard(item: EarlyJobItem, input: DecideEarlyJobInput): void {
  if (sameEmail(item.ccrEmail, input.actor.email)) {
    throw new EarlyJobError('You cannot change the Early Job on your own visit', 403);
  }
  if (reasonRequired(item.state, input.action) && (input.note ?? '').trim().length < MIN_REASON) {
    throw new EarlyJobError('A reason is required', 400);
  }
}

async function ccrIdOf(executor: ClaimExecutor, item: EarlyJobItem): Promise<string | null> {
  if (item.mobileUserId) return item.mobileUserId;
  return item.ccrEmail ? mobileUserIdByEmail(executor, item.ccrEmail) : null;
}

async function assertCap(executor: ClaimExecutor, item: EarlyJobItem, ccrId: string | null): Promise<void> {
  if (!ccrId) return;
  await lockCcrDay(executor, ccrId, item.jobDate);
  const conflict = await capConflict(executor, { mobileUserId: ccrId, day: item.jobDate, jobId: item.jobId });
  if (conflict) throw new EarlyJobError(`${item.ccrName ?? 'This CCR'} ${conflict}. Untag that one first.`, 409);
}

async function amendIfFiled(
  executor: ClaimExecutor,
  item: EarlyJobItem,
  to: EarlyJobState,
  report: EarlyReport | null,
  input: DecideEarlyJobInput,
): Promise<Amended> {
  const pays = earlyJobPays(to);
  if (!report || earlyJobPays(item.state) === pays) return null;
  const rule = await resolveVisitEligibility(executor, item.jobId, { email: report.ccrEmail ?? '', name: report.ccrName });
  const tier = tierAfterEarlyChange(report.tier, pays, rule.allowed);
  if (tier === report.tier) return null;
  const amendment: AmendInput = {
    reportId: report.reportId,
    actor: { kind: 'WEB', userId: input.actor.userId, email: input.actor.email, fullName: input.actor.fullName },
    patch: { numberOfDetail: report.numberOfDetail, majorJobClaim: tier },
    changeReason: `Early Job $${EARLY_JOB_AMOUNT} ${pays ? 'added' : 'removed'} by ${input.actor.fullName}${input.note ? `: ${input.note}` : ''}`,
  };
  const done = await runAmendment(executor, amendment);
  return { newId: done.newId, audit: () => auditAmendment(amendment, done.target, done.newId) };
}

async function applyDecision(executor: ClaimExecutor, input: DecideEarlyJobInput): Promise<Applied> {
  const row = await readEarlyJob(executor, input.jobId, { lock: true });
  if (!row) throw new EarlyJobError('Job not found', 404);
  const item = toEarlyJobItem(row);
  guard(item, input);
  const step = trafficTransition(item.state, input.action, {
    departedAt: item.departedAt, startedAt: item.startedAt, jobDate: item.jobDate, taggable: item.taggable,
  });
  if (!step.ok) throw new EarlyJobError(step.error, 409);
  const ccrId = await ccrIdOf(executor, item);
  if (earlyJobPays(step.to)) await assertCap(executor, item, ccrId);
  const report = await findEarlyReport(executor, item.jobId, item.visitSeq);
  const amended = await amendIfFiled(executor, item, step.to, report, input);
  if (input.action !== 'RESTORE') await setEarlyJobTag(executor, item.jobId, input.action === 'RETAG', 'TRAFFIC');
  await insertEarlyJobLog(executor, {
    jobId: item.jobId, visitSeq: item.visitSeq, mobileUserId: ccrId,
    reportId: amended?.newId ?? report?.reportId ?? null, decision: step.log, note: input.note,
    eventAt: null, email: input.actor.email, name: input.actor.fullName,
  });
  const next: EarlyJobItem = {
    ...item, state: step.to, mobileUserId: ccrId, decidedBy: input.actor.fullName,
    decidedAt: new Date().toISOString(), note: input.note,
  };
  return { item: next, log: step.log, amended };
}

/** Untag / restore / re-tag one job — all-or-nothing. */
export async function decideEarlyJob(input: DecideEarlyJobInput): Promise<DecideEarlyJobResult> {
  const pool = await getPool();
  if (!(await hasEarlyJobSchema(pool))) throw new EarlyJobError('Early Job is not set up on this server yet', 409);
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let applied: Applied;
  try {
    applied = await applyDecision({ request: () => new sql.Request(tx) }, input);
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch((e) => console.error('[early-job] decision rollback failed:', e));
    throw err;
  }
  applied.amended?.audit();
  logEarlyJobHistory({
    jobId: input.jobId, log: applied.log, detail: input.note,
    actorEmail: input.actor.email, actorName: input.actor.fullName,
  });
  return { item: applied.item, changed: true };
}
```

`src/app/api/detailing/early-starts/decision/route.ts` (replace the whole file):

```ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { pushJobUpdated } from '@/server/events';
import { AmendError } from '@/server/detailing/amendReport';
import { decideEarlyJob } from '@/server/claims/earlyJobDecide';
import { EarlyJobError } from '@/server/claims/earlyJobCap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  jobId: z.string().trim().min(1).max(100),
  decision: z.enum(['UNTAG', 'RESTORE', 'RETAG']),
  note: z.string().trim().max(500).optional(),
});

/**
 * POST /api/detailing/early-starts/decision { jobId, decision, note? }
 *
 * Traffic's Early Job $25 controls: UNTAG (any tagged state), RESTORE (a held
 * LATE job), RETAG (an untagged job with Job Time ≤ 09:15). Restore, and untag
 * after a Depart outcome, need a reason (checked server-side against the
 * current state). One paying Early Job per CCR per day; never your own visit.
 * A filed report is amended ±$25.
 *
 * 200 { success, data: { item, changed } } · 400 body / reason · 403 grant /
 * own visit · 404 · 409 wrong state, cap, report changed.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'detailing', 'authorize-early-start', {
      legacyRoles: ['traffic_controller'],
    });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, data: null, error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
    }
    const body = parsed.data;
    const result = await decideEarlyJob({
      jobId: body.jobId,
      action: body.decision,
      note: body.note || null,
      actor: { userId: user.userId, email: user.email, fullName: user.fullName || user.email },
    });
    if (result.changed) pushJobUpdated({ id: body.jobId });
    return NextResponse.json({ success: true, data: result, error: null });
  } catch (error) {
    if (error instanceof AuthError || error instanceof EarlyJobError || error instanceof AmendError) {
      return NextResponse.json({ success: false, data: null, error: error.message }, { status: error.status });
    }
    console.error('[detailing/early-starts/decision] failed:', error);
    return NextResponse.json({ success: false, data: null, error: 'Failed to save the Early Job change' }, { status: 500 });
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/server/claims/earlyJobDecide.test.ts src/app/api/detailing/early-starts/decision/route.test.ts && npx tsc --noEmit`
Expected: PASS; no type errors (the v1 web hook still posts the old body until Task 19 — it compiles because it only builds JSON).

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/earlyJobReport.ts src/server/claims/earlyJobDecide.ts src/server/claims/earlyJobDecide.test.ts src/app/api/detailing/early-starts/decision
git commit -m "feat(claims): Traffic untags, restores or re-tags an Early Job (amends a filed claim)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 14: Report submit keeps or strips the `25`

**Files:**
- Modify: `src/server/claims/earlyJobReport.ts` (add `earlyJobPaysForReport`)
- Modify: `src/app/api/mobile/detailing-reports/route.ts` (`applyClaimEligibility`, ~line 434)
- Test: `src/server/claims/earlyJobReport.test.ts`, `src/app/api/mobile/detailing-reports/route.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/server/claims/earlyJobReport.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ hasEarlyJobSchema: vi.fn(), readEarlyJob: vi.fn() }));

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar', Int: 'Int' } }));
vi.mock('./earlyJobStore', () => ({ hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob }));

import { earlyJobPaysForReport } from './earlyJobReport';

const latest = (decision: string, mobileUserId = 'mu-1') =>
  ({ decision, mobileUserId, note: null, decidedBy: null, decidedAt: null, eventAt: null });
const row = (over: Record<string, unknown> = {}) => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: null, company: null, jobTime: '08:45', jobDate: '2026-10-14',
  timeSlot: '0930', status: 'IN_PROGRESS',
  pairsRaw: JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'S' }, { seq: 2, workshop: 'GBS', scope: 'Return' }]),
  earlyJob: true, source: 'AUTO', latest: latest('ON_TIME'), ...over,
});
const exec = {} as never;
const who = { visitSeq: 1, mobileUserId: 'mu-1' };

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
});

describe('earlyJobPaysForReport', () => {
  it('pays ON_TIME and RESTORED on the early visit of the CCR who departed', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect(await earlyJobPaysForReport(exec, 'job-1', who)).toBe(true);
    m.readEarlyJob.mockResolvedValue(row({ latest: latest('RESTORED') }));
    expect(await earlyJobPaysForReport(exec, 'job-1', { visitSeq: null, mobileUserId: 'mu-1' })).toBe(true);
  });

  it('does not pay SCHEDULED, LATE, another visit, another CCR, or a cancelled job', async () => {
    const cases: [Record<string, unknown>, typeof who][] = [
      [{ latest: null }, who],
      [{ latest: latest('LATE') }, who],
      [{}, { visitSeq: 2, mobileUserId: 'mu-1' }],
      [{}, { visitSeq: 1, mobileUserId: 'mu-2' }],
      [{ status: 'CANCELLED' }, who],
    ];
    for (const [over, w] of cases) {
      m.readEarlyJob.mockResolvedValue(row(over));
      expect(await earlyJobPaysForReport(exec, 'job-1', w)).toBe(false);
    }
  });

  it('is false before the migration ran', async () => {
    m.hasEarlyJobSchema.mockResolvedValue(false);
    expect(await earlyJobPaysForReport(exec, 'job-1', who)).toBe(false);
  });
});
```

In `src/app/api/mobile/detailing-reports/route.test.ts`: add `earlyJobPaysForReport: vi.fn(),` to `vi.hoisted`, the mock

```ts
vi.mock('@/server/claims/earlyJobReport', () => ({ earlyJobPaysForReport: m.earlyJobPaysForReport }));
```

in the top-level `beforeEach` add `m.earlyJobPaysForReport.mockResolvedValue(false);`, and append:

```ts
describe('Early Job $25 on submit', () => {
  const EARLY = { ...PAYLOAD, numberOfDetail: 1, majorJobClaim: '25', totalTripAllowance: 27 };
  const NOT_ELIGIBLE = {
    facts: { ordinal: 1, startedAt: '2026-10-14T00:20:00Z', outcome: 'COMPLETED' }, allowed: null,
    reason: 'Unlocks from your 5th visit of the day — this is visit 1.',
  };

  it('keeps the locked $25 when the Early Job pays, although the 5th-visit rule allows nothing', async () => {
    m.getPool.mockResolvedValue(makePool([]));
    m.resolveVisitEligibility.mockResolvedValue(NOT_ELIGIBLE);
    m.earlyJobPaysForReport.mockResolvedValue(true);
    expect((await POST(reportReq(EARLY))).status).toBe(200);
    expect(m.create.mock.calls[0][0].data).toMatchObject({ majorJobClaim: '25', totalTripAllowance: 27 });
    expect(m.recordJobAction).not.toHaveBeenCalled();
    expect(m.earlyJobPaysForReport).toHaveBeenCalledWith(expect.anything(), 'job-1', expect.objectContaining({ visitSeq: null }));
  });

  it('strips the $25 when the Early Job is held (LATE / untagged)', async () => {
    m.getPool.mockResolvedValue(makePool([]));
    m.resolveVisitEligibility.mockResolvedValue(NOT_ELIGIBLE);
    expect((await POST(reportReq(EARLY))).status).toBe(200);
    const data = m.create.mock.calls[0][0].data;
    expect(data.majorJobClaim).toBeUndefined();
    expect(data.totalTripAllowance).toBe(2);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/server/claims/earlyJobReport.test.ts src/app/api/mobile/detailing-reports/route.test.ts`
Expected: FAIL — `earlyJobPaysForReport` not exported; the submit strips the `25`.

- [ ] **Step 3: Write minimal implementation**

Append to `src/server/claims/earlyJobReport.ts` (imports at the top):

```ts
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { earlyJobPays, earlyJobState } from '@/lib/claims/earlyStart';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import { hasEarlyJobSchema, readEarlyJob } from './earlyJobStore';
```

```ts
const NO_PAY_STATUS = new Set(['CANCELLED', 'FAILED']);

/**
 * Does the Early Job $25 ride on this report? Only while ON_TIME / RESTORED,
 * on the job's early visit (Q1), for the CCR the Depart row names, on a job
 * that is not cancelled / failed (R6).
 */
export async function earlyJobPaysForReport(
  executor: ClaimExecutor,
  jobId: string,
  who: { visitSeq: number | null; mobileUserId: string },
): Promise<boolean> {
  if (!(await hasEarlyJobSchema(executor))) return false;
  const row = await readEarlyJob(executor, jobId);
  if (!row || NO_PAY_STATUS.has((row.status ?? '').trim().toUpperCase())) return false;
  if (!earlyJobPays(earlyJobState(row.earlyJob, row.latest?.decision ?? null))) return false;
  if (row.latest?.mobileUserId && row.latest.mobileUserId !== who.mobileUserId) return false;
  const seq = earlyVisitSeq(withPairSeqs(normalizeWorkshopScopes(row.pairsRaw)), row.jobRef, row.timeSlot);
  return who.visitSeq === null || who.visitSeq === seq;
}
```

`src/app/api/mobile/detailing-reports/route.ts`:

1. Imports:

```ts
import { earlyJobPaysForReport } from '@/server/claims/earlyJobReport';
import { allowedTierWithEarlyJob } from '@/lib/claims/earlyJobTier';
```

2. In `applyClaimEligibility`, replace the `const result = enforceReportClaim(…)` statement with:

```ts
  // Early Job $25 (spec 2026-10-14): a paying Early Job keeps the locked 25
  // the phone sent; a held one is stripped like any ineligible tier.
  const earlyPays = data.detailingJobId
    ? await earlyJobPaysForReport(pool, data.detailingJobId, { visitSeq: data.visitSeq ?? null, mobileUserId: String(mobileUser.id) })
        .catch((err) => { console.error('[detailing-reports] early job check failed:', err); return false; })
    : false;
  const result = enforceReportClaim(
    { majorJobClaim: data.majorJobClaim, totalTripAllowance: data.totalTripAllowance },
    allowedTierWithEarlyJob(eligibility?.allowed ?? null, earlyPays),
  );
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/server/claims/earlyJobReport.test.ts src/app/api/mobile/detailing-reports/route.test.ts && npx tsc --noEmit`
Expected: PASS (existing "major job claim eligibility on submit" cases unchanged); no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/earlyJobReport.ts src/server/claims/earlyJobReport.test.ts src/app/api/mobile/detailing-reports/route.ts src/app/api/mobile/detailing-reports/route.test.ts
git commit -m "feat(claims): report submit keeps the Early Job \$25 only while it pays

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
## Task 15: Mobile server view — card `earlyJob` + claim-eligibility

**Files:**
- Create: `src/server/claims/earlyJobView.ts`
- Modify: `src/server/mobile/detailingCard.ts` (`DetailingCard`), `src/lib/mobile/types.ts` (`DetailingCard`), `src/app/api/mobile/assignments/route.ts` (active branch, after `stampAssignedDetailNos(out)`), `src/app/api/mobile/assignments/[id]/claim-eligibility/route.ts`
- Test: `src/server/claims/earlyJobView.test.ts`, `src/app/api/mobile/assignments/[id]/claim-eligibility/route.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/server/claims/earlyJobView.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ hasEarlyJobSchema: vi.fn(), readEarlyJob: vi.fn(), readEarlyJobs: vi.fn() }));

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar', Int: 'Int' } }));
vi.mock('./earlyJobStore', () => ({
  hasEarlyJobSchema: m.hasEarlyJobSchema, readEarlyJob: m.readEarlyJob, readEarlyJobs: m.readEarlyJobs,
}));

import { attachEarlyJobs, earlyJobViewFor, loadEarlyJobView } from './earlyJobView';
import type { EarlyJobRow } from './earlyJobStore';

const PAIRS = [
  { seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ahmad', ccrEmail: 'ahmad@x.com', departedAt: '2026-10-14T00:12:00.000Z' },
  { seq: 2, workshop: 'GBS', scope: 'Return', ccr: 'Ravi', ccrEmail: 'ravi@x.com' },
];
const row = (over: Partial<EarlyJobRow> = {}): EarlyJobRow => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45',
  jobDate: '2026-10-14', timeSlot: '0930', status: 'IN_PROGRESS', pairsRaw: JSON.stringify(PAIRS),
  earlyJob: true, source: 'AUTO', latest: null, ...over,
});
const AHMAD = { email: 'ahmad@x.com', name: 'Ahmad' };

beforeEach(() => {
  vi.clearAllMocks();
  m.hasEarlyJobSchema.mockResolvedValue(true);
});

describe('earlyJobViewFor', () => {
  it("gives the early visit's CCR the job's state and their Depart", () => {
    expect(earlyJobViewFor(row(), AHMAD)).toEqual({
      state: 'SCHEDULED', departedAt: '2026-10-14T00:12:00.000Z', cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false,
    });
  });

  it('shows a later visit as UNTAGGED (Depart allowed, no $25)', () => {
    expect(earlyJobViewFor(row(), { email: 'ravi@x.com', name: 'Ravi' })).toMatchObject({ state: 'UNTAGGED', departedAt: null });
  });

  it('flags a cap hold', () => {
    const latest = { decision: 'LATE' as const, mobileUserId: 'mu-1', note: 'Cap reached — already has the early $25 on SBA1234X for 2026-10-14', decidedBy: null, decidedAt: null, eventAt: null };
    expect(earlyJobViewFor(row({ latest }), AHMAD)).toMatchObject({ state: 'LATE', capReached: true });
  });

  it('is null for a caller with no visit, and on the recovery lane', () => {
    expect(earlyJobViewFor(row(), { email: 'nobody@x.com', name: 'Nobody' })).toBeNull();
    expect(earlyJobViewFor(row({ timeSlot: 'BREAKDOWN' }), AHMAD)).toBeNull();
  });
});

describe('loadEarlyJobView / attachEarlyJobs', () => {
  it('loads one job', async () => {
    m.readEarlyJob.mockResolvedValue(row());
    expect((await loadEarlyJobView({} as never, 'job-1', AHMAD))?.state).toBe('SCHEDULED');
  });

  it('adds earlyJob to detailing cards in one read', async () => {
    m.readEarlyJobs.mockResolvedValue([row()]);
    const cards = [{ type: 'DETAILING', id: 'job-1' }, { type: 'DETAILING', id: 'job-2' }];
    const out = await attachEarlyJobs({} as never, cards, AHMAD);
    expect(m.readEarlyJobs).toHaveBeenCalledWith({}, ['job-1', 'job-2']);
    expect(out[0]).toMatchObject({ id: 'job-1', earlyJob: { state: 'SCHEDULED' } });
    expect(out[1]).toEqual({ type: 'DETAILING', id: 'job-2' });
    expect(cards[0]).not.toHaveProperty('earlyJob');
  });

  it('leaves everything untouched before the migration ran', async () => {
    m.hasEarlyJobSchema.mockResolvedValue(false);
    expect(await loadEarlyJobView({} as never, 'job-1', AHMAD)).toBeNull();
    expect(await attachEarlyJobs({} as never, [{ type: 'DETAILING', id: 'job-1' }], AHMAD)).toEqual([{ type: 'DETAILING', id: 'job-1' }]);
  });
});
```

`src/app/api/mobile/assignments/[id]/claim-eligibility/route.test.ts` — add `loadEarlyJobView: vi.fn(),` to `vi.hoisted`, the mock

```ts
vi.mock('@/server/claims/earlyJobView', () => ({ loadEarlyJobView: m.loadEarlyJobView }));
```

add `m.loadEarlyJobView.mockResolvedValue(null);` to `beforeEach`, change the existing expectation to

```ts
    expect((await res.json()).data).toEqual({ allowedTier: 'claim40', ordinal: 6, startedAt: '2026-09-29T00:10:00Z', reason: null, earlyJob: null });
```

and append inside the `describe`:

```ts
  it('allows the locked $25 while the Early Job pays and returns its view', async () => {
    m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu', email: 'ravi@x.com', fullName: 'Ravi' });
    m.resolveVisitEligibility.mockResolvedValue({
      facts: { ordinal: 1, startedAt: null, outcome: 'COMPLETED' }, allowed: null, reason: 'Unlocks from your 5th visit of the day — this is visit 1.',
    });
    const view = { state: 'ON_TIME', departedAt: '2026-10-14T00:12:00.000Z', cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false };
    m.loadEarlyJobView.mockResolvedValue(view);
    const { data } = await (await GET(req(), { params })).json();
    expect(data).toMatchObject({ allowedTier: 'claim25', reason: null, earlyJob: view });
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/server/claims/earlyJobView.test.ts "src/app/api/mobile/assignments/[id]/claim-eligibility/route.test.ts"`
Expected: FAIL — `./earlyJobView` not found; the route has no `earlyJob`.

- [ ] **Step 3: Write minimal implementation**

`src/server/claims/earlyJobView.ts`:

```ts
// What the mobile form shows for the caller's visit (D7): the Early Job state
// when their current visit is the job's early visit, UNTAGGED otherwise (they
// can still Depart, with no money effect), null when they have no visit or the
// job is on the recovery lane (SRT, no Depart).
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import {
  CAP_NOTE_PREFIX,
  EARLY_JOB_AMOUNT,
  EARLY_JOB_CUTOFF,
  EARLY_JOB_DEPART_OPENS,
  earlyJobState,
  type EarlyJobView,
} from '@/lib/claims/earlyStart';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import type { CcrIdentity } from './visitDay';
import { currentVisitOf } from './visitEligibility';
import { hasEarlyJobSchema, readEarlyJob, readEarlyJobs, type EarlyJobRow } from './earlyJobStore';

export function earlyJobViewFor(row: EarlyJobRow, who: CcrIdentity): EarlyJobView | null {
  if ((row.timeSlot ?? '').trim().toUpperCase() === 'BREAKDOWN') return null;
  const pairs = withPairSeqs(normalizeWorkshopScopes(row.pairsRaw));
  const mine = currentVisitOf(pairs, who);
  if (!mine || mine.seq === null) return null;
  const pair = pairs.find((p) => p.seq === mine.seq);
  const isEarlyVisit = earlyVisitSeq(pairs, row.jobRef, row.timeSlot) === mine.seq;
  const state = isEarlyVisit ? earlyJobState(row.earlyJob, row.latest?.decision ?? null) : 'UNTAGGED';
  return {
    state,
    departedAt: pair?.departedAt ?? null,
    cutoff: EARLY_JOB_CUTOFF,
    opensAt: EARLY_JOB_DEPART_OPENS,
    amount: EARLY_JOB_AMOUNT,
    capReached: state === 'LATE' && (row.latest?.note ?? '').startsWith(CAP_NOTE_PREFIX),
  };
}

export async function loadEarlyJobView(
  executor: ClaimExecutor,
  jobId: string,
  who: CcrIdentity,
): Promise<EarlyJobView | null> {
  if (!(await hasEarlyJobSchema(executor))) return null;
  const row = await readEarlyJob(executor, jobId);
  return row ? earlyJobViewFor(row, who) : null;
}

/** New card objects with `earlyJob` set — one read for the whole feed. */
export async function attachEarlyJobs<T extends { type: string; id: string }>(
  executor: ClaimExecutor,
  cards: readonly T[],
  who: CcrIdentity,
): Promise<(T & { earlyJob?: EarlyJobView | null })[]> {
  if (!(await hasEarlyJobSchema(executor))) return [...cards];
  const ids = cards.filter((c) => c.type === 'DETAILING').map((c) => c.id);
  const byId = new Map((await readEarlyJobs(executor, ids)).map((r) => [r.jobId, r]));
  return cards.map((c) => {
    const row = byId.get(c.id);
    return row ? { ...c, earlyJob: earlyJobViewFor(row, who) } : c;
  });
}
```

`src/server/mobile/detailingCard.ts` — add the import `import type { EarlyJobView } from '@/lib/claims/earlyStart';` and, at the end of `interface DetailingCard`:

```ts
  /** Early Job $25 for the caller's visit (spec 2026-10-14); attached by the
   *  active feed, absent elsewhere. */
  earlyJob?: EarlyJobView | null;
```

`src/lib/mobile/types.ts` — same import and, at the end of `interface DetailingCard` (after `visitDelivered?`):

```ts
  /** Early Job $25 for this CCR's visit — badge, Depart button, locked $25. */
  earlyJob?: EarlyJobView | null;
```

`src/app/api/mobile/assignments/route.ts` — import `import { attachEarlyJobs } from '@/server/claims/earlyJobView';` and in the ACTIVE branch replace

```ts
    await enrichJobRefs(pool, out);
    stampAssignedDetailNos(out);

    return NextResponse.json({ success: true, data: out }, {
```

with

```ts
    await enrichJobRefs(pool, out);
    stampAssignedDetailNos(out);
    const cards = await attachEarlyJobs(pool, out, { email: mobileUser.email, name: mobileUser.fullName ?? null })
      .catch((err) => {
        console.error('[mobile-assignments] early job attach failed:', err);
        return out;
      });

    return NextResponse.json({ success: true, data: cards }, {
```

`src/app/api/mobile/assignments/[id]/claim-eligibility/route.ts` — imports:

```ts
import { loadEarlyJobView } from '@/server/claims/earlyJobView';
import { earlyJobPays } from '@/lib/claims/earlyStart';
import { allowedTierWithEarlyJob } from '@/lib/claims/earlyJobTier';
```

replace the body after `const pool = await getReadPool();` with:

```ts
    const who = { email: mobileUser.email, name: mobileUser.fullName ?? null };
    const [e, earlyJob] = await Promise.all([
      resolveVisitEligibility(pool, id, who),
      loadEarlyJobView(pool, id, who).catch((err) => {
        console.error('[claim-eligibility] early job view failed:', err);
        return null;
      }),
    ]);
    const pays = earlyJob ? earlyJobPays(earlyJob.state) : false;
    return NextResponse.json({
      success: true,
      data: {
        allowedTier: allowedTierWithEarlyJob(e.allowed, pays),
        ordinal: e.facts.ordinal,
        startedAt: e.facts.startedAt,
        reason: pays ? null : e.reason,
        earlyJob,
      },
    });
```

and add to the doc comment: `earlyJob` — the caller's Early Job view (badge / Depart / locked $25); a paying Early Job allows `claim25`, mirroring the submit check.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/server/claims/earlyJobView.test.ts "src/app/api/mobile/assignments/[id]/claim-eligibility/route.test.ts" src/server/mobile/detailingCard.test.ts && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/earlyJobView.ts src/server/claims/earlyJobView.test.ts src/server/mobile/detailingCard.ts src/lib/mobile/types.ts src/app/api/mobile/assignments/route.ts "src/app/api/mobile/assignments/[id]/claim-eligibility"
git commit -m "feat(mobile): Early Job view on the job card and claim eligibility

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 16: Offline Depart queue (tap time) + Start ordered behind it

**Files:**
- Create: `src/lib/offline/jobDepart.ts`
- Modify: `src/lib/offline/jobStart.ts` (`startJobOrQueue`), `src/lib/offline/queueDescribe.ts` (`KIND_LABELS`, `describeQueuedItem` switch)
- Test: `src/lib/offline/jobDepart.test.ts`, `src/lib/offline/jobStart.test.ts`, `src/lib/offline/queueDescribe.test.ts`

- [ ] **Step 1: Write the failing tests**

`src/lib/offline/jobDepart.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ submitOrQueue: vi.fn(), listQueued: vi.fn() }));
vi.mock('./submitOrQueue', () => ({ submitOrQueue: m.submitOrQueue }));
vi.mock('./queue', () => ({ listQueued: m.listQueued }));

import { departIsQueued, departOrQueue, departQueueId } from './jobDepart';

const NOW = new Date('2026-10-14T00:12:00.000Z');

beforeEach(() => vi.clearAllMocks());

describe('departOrQueue', () => {
  it('sends the tap time with a stable per-visit id', async () => {
    m.submitOrQueue.mockResolvedValue({ status: 'sent', data: { departedAt: NOW.toISOString(), state: 'ON_TIME', outcome: 'ON_TIME', capReached: false } });
    const out = await departOrQueue('J9', { visitKey: '1', now: NOW });
    expect(out).toEqual({ status: 'sent', data: expect.objectContaining({ state: 'ON_TIME' }) });
    expect(m.submitOrQueue).toHaveBeenCalledWith({
      id: 'unowned:J9:depart:1',
      url: '/api/mobile/assignments/J9/depart',
      body: { tappedAt: NOW.toISOString() },
      kind: 'job-depart',
    });
  });

  it('reports a queued tap with its time so the form can show it', async () => {
    m.submitOrQueue.mockResolvedValue({ status: 'queued' });
    expect(await departOrQueue('J9', { now: NOW })).toEqual({ status: 'queued', tappedAt: NOW.toISOString() });
  });
});

describe('departIsQueued', () => {
  it('finds a parked Depart for the visit', async () => {
    m.listQueued.mockResolvedValue([{ id: departQueueId('J9', '1') }]);
    expect(await departIsQueued('J9', '1')).toBe(true);
    expect(await departIsQueued('J9', '2')).toBe(false);
  });

  it('is false when the queue cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.listQueued.mockRejectedValue(new Error('no IndexedDB'));
    expect(await departIsQueued('J9')).toBe(false);
    vi.mocked(console.error).mockRestore();
  });
});
```

`src/lib/offline/jobStart.test.ts` — below the existing `submitOrQueue` mock add:

```ts
const departIsQueuedMock = vi.fn<(assignmentId: string, visitKey?: string) => Promise<boolean>>(async () => false);
vi.mock('./jobDepart', () => ({
  departIsQueued: (assignmentId: string, visitKey?: string) => departIsQueuedMock(assignmentId, visitKey),
}));
```

change the top-level `beforeEach` to `beforeEach(() => { submitOrQueueMock.mockReset(); departIsQueuedMock.mockReset(); departIsQueuedMock.mockResolvedValue(false); });` and add inside `describe('startJobOrQueue', …)`:

```ts
  it('force-queues start behind a queued Depart so the server sees Depart first', async () => {
    departIsQueuedMock.mockResolvedValue(true);
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: { success: true } })
      .mockResolvedValueOnce({ status: 'queued' });
    await expect(startJobOrQueue('J9', { visitKey: '1' })).resolves.toEqual({ status: 'queued' });
    expect(departIsQueuedMock).toHaveBeenCalledWith('J9', '1');
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ kind: 'job-start', forceQueue: true }));
  });
```

`src/lib/offline/queueDescribe.test.ts` — next to "labels a queued start by its job":

```ts
  it('labels a queued Depart by its job', () => {
    const d = describeQueuedItem({
      ...base, id: 'J9:depart:1', kind: 'job-depart', url: '/api/mobile/assignments/J9/depart', body: { tappedAt: 'x' },
    } as QueuedItem);
    expect(d).toEqual({ label: 'Depart', target: 'job J9' });
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/offline/jobDepart.test.ts src/lib/offline/jobStart.test.ts src/lib/offline/queueDescribe.test.ts`
Expected: FAIL — `./jobDepart` not found; Start never consults it; Depart has no label.

- [ ] **Step 3: Write minimal implementation**

`src/lib/offline/jobDepart.ts`:

```ts
/**
 * Depart now, or queue it with the TAP time (Early Job $25, spec 2026-10-14).
 *
 * The server ignores `tappedAt` on a live tap and honours it on a queued
 * replay (< 12 h old) — see resolveDepartInstant. The route is
 * replay-idempotent (a second Depart on the same visit returns the first
 * stamp), so a LOST response that re-queues is harmless. Its 409s (already
 * started / window not open) are final, so no `conflictOn409`: a queued 409
 * is dropped like any dedupe, a live one throws with the server's message.
 * Start checks `departIsQueued` and force-queues behind it so replay order
 * holds (jobStart.ts).
 */
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { MobileApiError } from '@/lib/mobile/client';
import type { EarlyJobState } from '@/lib/claims/earlyStart';
import { listQueued } from './queue';
import { submitOrQueue } from './submitOrQueue';

export const DEPART_KIND = 'job-depart';

export interface DepartResponse {
  departedAt: string;
  state: EarlyJobState;
  outcome: 'ON_TIME' | 'LATE' | 'NO_EFFECT';
  capReached: boolean;
}

export type DepartOutcome = { status: 'sent'; data: DepartResponse } | { status: 'queued'; tappedAt: string };

export function departQueueId(assignmentId: string, visitKey?: string): string {
  return ownerScopedKey(visitKey ? `${assignmentId}:depart:${visitKey}` : `${assignmentId}:depart`);
}

export async function departOrQueue(
  assignmentId: string,
  opts: { visitKey?: string; now?: Date } = {},
): Promise<DepartOutcome> {
  const tappedAt = (opts.now ?? new Date()).toISOString();
  const outcome = await submitOrQueue<DepartResponse>({
    id: departQueueId(assignmentId, opts.visitKey),
    url: `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/depart`,
    body: { tappedAt },
    kind: DEPART_KIND,
  });
  if (outcome.status === 'queued') return { status: 'queued', tappedAt };
  // Unreachable — this submit never sets conflictOn409 — but it narrows the type.
  if (outcome.status === 'conflict') throw new MobileApiError('Depart rejected (409)', 409);
  return { status: 'sent', data: outcome.data };
}

/** A Depart for this visit is parked in the offline queue. */
export async function departIsQueued(assignmentId: string, visitKey?: string): Promise<boolean> {
  const id = departQueueId(assignmentId, visitKey);
  try {
    return (await listQueued()).some((item) => item.id === id);
  } catch (err) {
    console.error('[jobDepart] queue lookup failed:', err);
    return false;
  }
}
```

`src/lib/offline/jobStart.ts` — import `import { departIsQueued } from './jobDepart';`; in `startJobOrQueue`, after `const checkIn = await checkInOrQueue(assignmentId);` add

```ts
  // A Depart parked offline must replay before this Start (Early Job R3).
  const departQueued = await departIsQueued(assignmentId, opts.visitKey);
```

and replace `...(checkIn === 'queued' ? { forceQueue: true } : {}),` with

```ts
    ...(checkIn === 'queued' || departQueued ? { forceQueue: true } : {}),
```

`src/lib/offline/queueDescribe.ts` — add `'job-depart': 'Depart',` to `KIND_LABELS` (after `'job-start'`) and extend the case list:

```ts
    case 'job-check-in':
    case 'job-start':
    case 'job-depart': {
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/offline/jobDepart.test.ts src/lib/offline/jobStart.test.ts src/lib/offline/queueDescribe.test.ts && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/offline/jobDepart.ts src/lib/offline/jobDepart.test.ts src/lib/offline/jobStart.ts src/lib/offline/jobStart.test.ts src/lib/offline/queueDescribe.ts src/lib/offline/queueDescribe.test.ts
git commit -m "feat(mobile): Depart queues offline with its tap time; Start waits behind it

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 17: Mobile claim — the $25 ticked and locked

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/_lib/claimEligibility.ts`
- Modify: `src/app/m/(app)/assignments/detailing/_components/ClaimAllowanceSection.tsx`
- Test: `src/app/m/(app)/assignments/detailing/_lib/claimEligibility.test.ts`, `.../_lib/useClaimEligibility.test.tsx`, `.../_components/ClaimAllowanceSection.test.tsx`

- [ ] **Step 1: Write the failing tests**

Append to `_lib/claimEligibility.test.ts` (extend its import with `earlyJobHint, earlyJobLock`):

```ts
const v = (state: 'SCHEDULED' | 'ON_TIME' | 'LATE' | 'RESTORED' | 'UNTAGGED') =>
  ({ state, departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false });
const plain = { claim12: false, claim25: false, claim32: false, claim40: false, numberOfDetail: '1' };

describe('Early Job lock (D7)', () => {
  it('ticks and files the $25 while SCHEDULED / ON_TIME / RESTORED — even offline', () => {
    const offline: ClaimEligibilityState = { status: 'offline', allowedTier: null, reason: null, ordinal: null, earlyJob: v('SCHEDULED') };
    expect(earlyJobLock(offline)).toBe(true);
    expect(claimPayload(plain, offline)).toEqual({ majorJobClaim: '25', totalTripAllowance: 27 });
    expect(tierAvailability('claim25', offline).enabled).toBe(false);
    expect(claimPayload({ ...plain, claim40: true }, { ...ready('claim40'), earlyJob: v('ON_TIME') }))
      .toEqual({ majorJobClaim: '25', totalTripAllowance: 27 });
  });

  it('releases the lock when held or untagged', () => {
    expect(earlyJobLock({ ...ready(null), earlyJob: v('LATE') })).toBe(false);
    expect(claimPayload(plain, { ...ready(null), earlyJob: v('UNTAGGED') })).toEqual({ majorJobClaim: undefined, totalTripAllowance: 2 });
  });

  it('explains it', () => {
    expect(earlyJobHint(v('SCHEDULED'))).toBe('Depart before 08:30 to keep the $25.');
    expect(earlyJobHint(v('ON_TIME'))).toBe('Early Job $25 kept.');
    expect(earlyJobHint(v('RESTORED'))).toBe('Early Job $25 kept.');
    expect(earlyJobHint(v('LATE'))).toBeNull();
    expect(earlyJobHint(null)).toBeNull();
  });
});
```

Append to `_lib/useClaimEligibility.test.tsx` inside the `describe`:

```ts
  it('keeps watching a locked, not-yet-started form that has an Early Job (live Traffic changes)', async () => {
    const view = { state: 'SCHEDULED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false } as const;
    m.get.mockResolvedValue({ allowedTier: null, ordinal: 1, startedAt: null, reason: null, earlyJob: { ...view, state: 'UNTAGGED' } });
    const { result } = renderHook(
      () => useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: true, reviewMode: false, fallbackEarlyJob: view }),
      { wrapper },
    );
    expect(result.current.earlyJob?.state).toBe('SCHEDULED');
    await waitFor(() => expect(result.current.earlyJob?.state).toBe('UNTAGGED'));
  });
```

Append to `_components/ClaimAllowanceSection.test.tsx`:

```tsx
describe('ClaimAllowanceSection — Early Job $25', () => {
  const view = (state: 'SCHEDULED' | 'LATE', capReached = false) =>
    ({ state, departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached });

  it('shows the $25 ticked and locked from assignment, before Start', () => {
    render(<ClaimAllowanceSection form={{ ...EMPTY_FORM, numberOfDetail: '1' }} set={vi.fn()} locked
      eligibility={{ status: 'loading', allowedTier: null, reason: null, ordinal: null, earlyJob: view('SCHEDULED') }} />);
    expect(radio('$25').checked).toBe(true);
    expect(radio('$25').disabled).toBe(true);
    expect(screen.getByText('Early Job (set by office)')).toBeTruthy();
    expect(screen.getByText('Depart before 08:30 to keep the $25.')).toBeTruthy();
    expect((screen.getByLabelText(/Total trip allowance/i) as HTMLInputElement).value).toBe('27');
  });

  it('shows a held $25 struck through', () => {
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={vi.fn()} locked={false}
      eligibility={{ ...ready(null), earlyJob: view('LATE') }} />);
    expect(radio('$25').checked).toBe(false);
    expect(screen.getByText('$25 Early Job')).toBeTruthy();
    expect(screen.getByText('Held — Traffic reviewing')).toBeTruthy();
  });

  it('says why a cap hold happened', () => {
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={vi.fn()} locked={false}
      eligibility={{ ...ready(null), earlyJob: view('LATE', true) }} />);
    expect(screen.getByText('Held — you already have an early $25 today')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run "src/app/m/(app)/assignments/detailing/_lib/claimEligibility.test.ts" "src/app/m/(app)/assignments/detailing/_lib/useClaimEligibility.test.tsx" "src/app/m/(app)/assignments/detailing/_components/ClaimAllowanceSection.test.tsx"`
Expected: FAIL — `earlyJobLock` / `earlyJobHint` not exported; no lock behaviour.

- [ ] **Step 3: Write minimal implementation**

`_lib/claimEligibility.ts`:

1. Import: `import { earlyJobLocksTier, type EarlyJobView } from '@/lib/claims/earlyStart';`
2. Add `earlyJob?: EarlyJobView | null;` to `interface EligibilityDto` and, with a doc comment, to `ClaimEligibilityState`:

```ts
  /** Early Job $25 on this visit — from the server, else the cached job card. */
  earlyJob?: EarlyJobView | null;
```

3. Add below `isGoverned`:

```ts
/** The office set an Early Job on this visit: the $25 is ticked and not editable (D7). */
export function earlyJobLock(e: ClaimEligibilityState): boolean {
  return Boolean(e.earlyJob && earlyJobLocksTier(e.earlyJob.state));
}

/** One line under the tiers while an Early Job applies; null otherwise. */
export function earlyJobHint(view: EarlyJobView | null | undefined): string | null {
  if (!view) return null;
  if (view.state === 'SCHEDULED') return `Depart before ${view.cutoff} to keep the $${view.amount}.`;
  if (view.state === 'ON_TIME' || view.state === 'RESTORED') return `Early Job $${view.amount} kept.`;
  return null;
}
```

4. Replace `tierAvailability`, `ineligibleSelectedTiers` and `effectiveClaims` with:

```ts
/** Whether a tier radio may be picked, given what the server said. */
export function tierAvailability(key: TierKey, e: ClaimEligibilityState): { enabled: boolean } {
  if (!isGoverned(key)) return { enabled: true };
  if (earlyJobLock(e)) return { enabled: false };
  return { enabled: e.status === 'ready' && e.allowedTier === key };
}

/** Governed tiers selected (e.g. restored from a draft) that the visit no longer allows. */
export function ineligibleSelectedTiers(
  form: Record<TierKey, boolean>,
  e: ClaimEligibilityState,
): ClaimTier[] {
  if (e.status !== 'ready' || earlyJobLock(e)) return [];
  return GOVERNED.filter((k) => form[k] && e.allowedTier !== k);
}

/**
 * The claim as it will be filed. An Early Job lock files exactly the $25
 * (any other governed tier cleared). Otherwise a governed tier the visit no
 * longer qualifies for is dropped once the server has answered, and the trip
 * total is re-derived to match. The server re-checks on submit either way.
 */
export function effectiveClaims<T extends ClaimFields>(form: T, e: ClaimEligibilityState): T & { totalTripAllowance: string } {
  if (earlyJobLock(e)) {
    const locked = { ...form, claim12: false, claim25: true, claim40: false };
    return { ...locked, totalTripAllowance: deriveTripAllowance(locked) };
  }
  const stale = ineligibleSelectedTiers(form, e);
  const next = stale.reduce((acc, k) => ({ ...acc, [k]: false }), form);
  return { ...next, totalTripAllowance: deriveTripAllowance(next) };
}
```

5. Replace `toState`, `UseClaimEligibilityArgs` and `useClaimEligibility` with:

```ts
function toState(
  q: { data?: EligibilityDto; isError: boolean; fetchStatus: string },
  fallback: EarlyJobView | null,
): ClaimEligibilityState {
  const earlyJob = q.data ? (q.data.earlyJob ?? null) : fallback;
  if (q.data) return { status: 'ready', allowedTier: q.data.allowedTier, reason: q.data.reason, ordinal: q.data.ordinal, earlyJob };
  if (q.isError) return { status: 'error', allowedTier: null, reason: null, ordinal: null, earlyJob };
  if (q.fetchStatus === 'paused') return { status: 'offline', allowedTier: null, reason: null, ordinal: null, earlyJob };
  return { status: 'loading', allowedTier: null, reason: null, ordinal: null, earlyJob };
}

interface UseClaimEligibilityArgs {
  assignmentId: string;
  /** The form is still prefilling from the job card. */
  loading: boolean;
  /** Read-only form (finished job / not this CCR's / not started) — nothing to check. */
  locked: boolean;
  reviewMode: boolean;
  /** The cached job card's Early Job view: shown until the server answers,
   *  and keeps the query live on a not-yet-started form (Traffic changes). */
  fallbackEarlyJob?: EarlyJobView | null;
}

/** Server eligibility (and Early Job view) for the caller's current visit.
 *  Not persisted offline — offline the governed tiers stay locked, except an
 *  Early Job lock taken from the cached card. */
export function useClaimEligibility({
  assignmentId, loading, locked, reviewMode, fallbackEarlyJob = null,
}: UseClaimEligibilityArgs): ClaimEligibilityState {
  const watchEarlyJob = fallbackEarlyJob != null;
  const active = !loading && !reviewMode && Boolean(assignmentId) && (!locked || watchEarlyJob);
  const q = useQuery<EligibilityDto>({
    queryKey: ['mobile-claim-eligibility', assignmentId],
    queryFn: ({ signal }) =>
      mobileApi.get<EligibilityDto>(`/api/mobile/assignments/${encodeURIComponent(assignmentId)}/claim-eligibility`, signal),
    enabled: active,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: active && watchEarlyJob ? 60_000 : false,
  });
  return toState(q, fallbackEarlyJob);
}
```

`_components/ClaimAllowanceSection.tsx`:

1. Import line becomes:

```ts
import {
  earlyJobHint,
  earlyJobLock,
  effectiveClaims,
  eligibilityHint,
  tierAvailability,
  type ClaimEligibilityState,
} from '../_lib/claimEligibility';
```

2. Replace `const shown = locked ? form : effectiveClaims(form, eligibility);` with:

```ts
  // Early Job: the $25 shows ticked and locked from assignment, even on a
  // not-yet-started (read-only) form (D7).
  const earlyLocked = earlyJobLock(eligibility);
  const shown = earlyLocked || !locked ? effectiveClaims(form, eligibility) : form;
  const held = eligibility.earlyJob?.state === 'LATE' ? eligibility.earlyJob : null;
  const hint = earlyJobHint(eligibility.earlyJob) ?? (locked ? null : eligibilityHint(eligibility));
```

3. In the `tiers.map` callback replace the three lines computing `enabled` / `eligible` / `disabled` with:

```ts
              const earlyRow = earlyLocked && key === 'claim25';
              // A read-only form shows what was filed — no eligibility overlay.
              const { enabled } = earlyRow || (locked && !earlyLocked) ? { enabled: true } : tierAvailability(key, eligibility);
              const eligible = !locked && !earlyLocked && enabled && key !== 'claim32';
              const disabled = locked || earlyLocked || !enabled;
```

and after the `{eligible && ( … Eligible … )}` block add:

```tsx
                {earlyRow && (
                  <span className="rounded-sm bg-[var(--color-primary-50)] px-1.5 py-0.5 text-3xs font-bold uppercase tracking-label text-[var(--color-primary-dark)]">
                    Early Job (set by office)
                  </span>
                )}
```

4. Replace the hint paragraph `{!locked && ( <p …>{eligibilityHint(eligibility)}</p> )}` with:

```tsx
          {held && (
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-2xs">
              <span className="font-semibold text-neutral-500 line-through">${held.amount} Early Job</span>
              <span className="font-semibold text-[var(--status-warning-fg)]">
                {held.capReached ? 'Held — you already have an early $25 today' : 'Held — Traffic reviewing'}
              </span>
            </p>
          )}
          {hint && (
            <p className="mt-1.5 text-2xs text-neutral-500" aria-live="polite">{hint}</p>
          )}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run "src/app/m/(app)/assignments/detailing/_lib/claimEligibility.test.ts" "src/app/m/(app)/assignments/detailing/_lib/useClaimEligibility.test.tsx" "src/app/m/(app)/assignments/detailing/_components/ClaimAllowanceSection.test.tsx" && npx tsc --noEmit`
Expected: PASS (existing cases unchanged); no type errors.

- [ ] **Step 5: Commit**

```bash
git add "src/app/m/(app)/assignments/detailing/_lib/claimEligibility.ts" "src/app/m/(app)/assignments/detailing/_lib/claimEligibility.test.ts" "src/app/m/(app)/assignments/detailing/_lib/useClaimEligibility.test.tsx" "src/app/m/(app)/assignments/detailing/_components/ClaimAllowanceSection.tsx" "src/app/m/(app)/assignments/detailing/_components/ClaimAllowanceSection.test.tsx"
git commit -m "feat(mobile): Early Job \$25 ticked and locked in Claim / Allowance

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 18: Mobile Depart bar, badge, and the auto-start hold

**Files:**
- Create: `src/app/m/(app)/assignments/detailing/_lib/useEarlyJobDepart.ts`, `src/app/m/(app)/assignments/detailing/_components/EarlyJobBar.tsx`
- Modify: `src/components/mobile/assignment-card/AssignmentBadges.tsx`, `src/components/mobile/AssignmentCard.tsx`, `src/app/m/(app)/assignments/detailing/page.tsx`
- Test: `src/app/m/(app)/assignments/detailing/_components/EarlyJobBar.test.tsx`, `src/app/m/(app)/assignments/detailing/_lib/useEarlyJobDepart.test.tsx`

- [ ] **Step 1: Write the failing tests**

`_components/EarlyJobBar.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import EarlyJobBar from './EarlyJobBar';

afterEach(cleanup);

const view = (over: Partial<EarlyJobView> = {}): EarlyJobView => ({
  state: 'SCHEDULED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false, ...over,
});
const at = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();
const bar = (v: EarlyJobView, extra: Partial<Parameters<typeof EarlyJobBar>[0]> = {}) =>
  render(<EarlyJobBar view={v} started={false} departing={false} queued={false} error="" onDepart={vi.fn()} {...extra} />);

describe('EarlyJobBar', () => {
  it('shows the $25 badge and Depart on a scheduled Early Job', () => {
    const onDepart = vi.fn();
    bar(view(), { onDepart });
    expect(screen.getByText('$25 Early Job — depart before 08:30')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Depart' }));
    expect(onDepart).toHaveBeenCalled();
    expect(screen.getByText('Tap when you leave the office · opens 07:00')).toBeTruthy();
  });

  it('confirms an on-time Depart', () => {
    bar(view({ state: 'ON_TIME', departedAt: at('08:12') }));
    expect(screen.getByText('Departed 08:12 ✓')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Depart' })).toBeNull();
  });

  it('says a late or capped Depart is held for Traffic', () => {
    bar(view({ state: 'LATE', departedAt: at('08:41') }));
    expect(screen.getByText('Departed 08:41 — held for Traffic')).toBeTruthy();
    cleanup();
    bar(view({ state: 'LATE', departedAt: at('08:05'), capReached: true }));
    expect(screen.getByText('Departed 08:05 — already have an early $25 today, held for Traffic')).toBeTruthy();
  });

  it('shows a queued Depart as waiting to sync', () => {
    bar(view({ departedAt: at('08:12') }), { queued: true });
    expect(screen.getByText('Departed 08:12 — will sync when online')).toBeTruthy();
  });

  it('offers Depart on an untagged job without the badge, and hides once started', () => {
    bar(view({ state: 'UNTAGGED' }));
    expect(screen.queryByText(/Early Job/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Depart' })).toBeTruthy();
    cleanup();
    const { container } = bar(view({ state: 'UNTAGGED' }), { started: true });
    expect(container.innerHTML).toBe('');
  });

  it('shows the server error', () => {
    bar(view(), { error: 'Depart opens at 07:00 on the job day (2026-10-14)' });
    expect(screen.getByRole('alert').textContent).toBe('Depart opens at 07:00 on the job day (2026-10-14)');
  });
});
```

`_lib/useEarlyJobDepart.test.tsx`:

```tsx
// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EarlyJobView } from '@/lib/claims/earlyStart';

const m = vi.hoisted(() => ({ departOrQueue: vi.fn() }));
vi.mock('@/lib/offline/jobDepart', () => ({ departOrQueue: m.departOrQueue }));

import { useEarlyJobDepart } from './useEarlyJobDepart';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const VIEW: EarlyJobView = { state: 'SCHEDULED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false };

beforeEach(() => vi.clearAllMocks());

describe('useEarlyJobDepart', () => {
  it('holds auto-start until the CCR departs, then shows the server verdict', async () => {
    m.departOrQueue.mockResolvedValue({ status: 'sent', data: { departedAt: 'T', state: 'ON_TIME', outcome: 'ON_TIME', capReached: false } });
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', visitKey: '1', view: VIEW }), { wrapper });
    expect(result.current.holdsStart).toBe(true);
    await act(async () => { result.current.depart(); });
    expect(m.departOrQueue).toHaveBeenCalledWith('job-1', { visitKey: '1' });
    expect(result.current.view).toMatchObject({ state: 'ON_TIME', departedAt: 'T' });
    expect(result.current.holdsStart).toBe(false);
  });

  it('keeps a queued tap locally', async () => {
    m.departOrQueue.mockResolvedValue({ status: 'queued', tappedAt: 'Q' });
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: VIEW }), { wrapper });
    await act(async () => { result.current.depart(); });
    expect(result.current).toMatchObject({ queued: true, view: { departedAt: 'Q' } });
  });

  it('surfaces the server message', async () => {
    const { MobileApiError } = await import('@/lib/mobile/client');
    m.departOrQueue.mockRejectedValue(new MobileApiError('This visit has already started — Depart comes before Start', 409));
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: VIEW }), { wrapper });
    await act(async () => { result.current.depart(); });
    expect(result.current.error).toBe('This visit has already started — Depart comes before Start');
  });

  it('does not hold Start on untagged jobs', () => {
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: { ...VIEW, state: 'UNTAGGED' } }), { wrapper });
    expect(result.current.holdsStart).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run "src/app/m/(app)/assignments/detailing/_components/EarlyJobBar.test.tsx" "src/app/m/(app)/assignments/detailing/_lib/useEarlyJobDepart.test.tsx"`
Expected: FAIL — modules not found.

- [ ] **Step 3: Write minimal implementation**

`src/components/mobile/assignment-card/AssignmentBadges.tsx` — append:

```tsx
/** "$25 Early Job — depart before 08:30" — shown while the Early Job is scheduled. */
export function EarlyJobBadge({ amount, cutoff }: { amount: number; cutoff: string }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-md bg-[var(--color-primary-50)] px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-[0.06em] text-[var(--color-primary-dark)]">
      ${amount} Early Job — depart before {cutoff}
    </span>
  );
}
```

`src/components/mobile/AssignmentCard.tsx` — add `EarlyJobBadge` to the badge import, and directly after the summary `<p …>{view.summary}</p>`:

```tsx
      {assignment.type === 'DETAILING' && assignment.earlyJob?.state === 'SCHEDULED' && !assignment.earlyJob.departedAt && (
        <div className="mt-1.5">
          <EarlyJobBadge amount={assignment.earlyJob.amount} cutoff={assignment.earlyJob.cutoff} />
        </div>
      )}
```

`_lib/useEarlyJobDepart.ts`:

```ts
'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MobileApiError } from '@/lib/mobile/client';
import { departOrQueue } from '@/lib/offline/jobDepart';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import { ACTIVE_KEY } from './loadDetailingCard';

export interface EarlyJobDepart {
  /** Server view, overlaid with this tap until the server confirms a Depart. */
  view: EarlyJobView | null;
  departing: boolean;
  queued: boolean;
  error: string;
  depart: () => void;
  /** An undeparted scheduled Early Job — the form must not auto-open Start. */
  holdsStart: boolean;
}

/** Depart button state for the detailing form (D4, R2). */
export function useEarlyJobDepart({ assignmentId, visitKey, view }: {
  assignmentId: string;
  visitKey?: string;
  view: EarlyJobView | null;
}): EarlyJobDepart {
  const qc = useQueryClient();
  const [local, setLocal] = useState<Partial<EarlyJobView> | null>(null);
  const [departing, setDeparting] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState('');
  // The server wins once it has a Depart; until then this tap shows.
  const merged = view && local && !view.departedAt ? { ...view, ...local } : view;

  async function run(): Promise<void> {
    if (departing || !merged || merged.departedAt) return;
    setDeparting(true);
    setError('');
    try {
      const outcome = await departOrQueue(assignmentId, visitKey ? { visitKey } : {});
      if (outcome.status === 'queued') {
        setLocal({ departedAt: outcome.tappedAt });
        setQueued(true);
        return;
      }
      setLocal({ departedAt: outcome.data.departedAt, state: outcome.data.state, capReached: outcome.data.capReached });
      void qc.invalidateQueries({ queryKey: ['mobile-claim-eligibility', assignmentId] });
      void qc.invalidateQueries({ queryKey: ACTIVE_KEY });
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Depart not saved — try again');
    } finally {
      setDeparting(false);
    }
  }

  return {
    view: merged,
    departing,
    queued,
    error,
    depart: () => void run(),
    holdsStart: merged?.state === 'SCHEDULED' && !merged.departedAt,
  };
}
```

`_components/EarlyJobBar.tsx`:

```tsx
'use client';

import Button from '@/components/ui/Button';
import { EarlyJobBadge } from '@/components/mobile/assignment-card/AssignmentBadges';
import { fmtSgTime } from '@/lib/sgTime';
import type { EarlyJobView } from '@/lib/claims/earlyStart';

interface EarlyJobBarProps {
  view: EarlyJobView;
  /** The visit's Start is pressed — Depart is over. */
  started: boolean;
  departing: boolean;
  queued: boolean;
  error: string;
  onDepart: () => void;
}

function departedLine(view: EarlyJobView, queued: boolean): string | null {
  if (!view.departedAt) return null;
  const t = fmtSgTime(view.departedAt);
  if (queued) return `Departed ${t} — will sync when online`;
  if (view.state === 'ON_TIME') return `Departed ${t} ✓`;
  if (view.state === 'RESTORED') return `Departed ${t} — restored by Traffic ✓`;
  if (view.state === 'LATE') {
    return view.capReached
      ? `Departed ${t} — already have an early $${view.amount} today, held for Traffic`
      : `Departed ${t} — held for Traffic`;
  }
  return `Departed ${t}`;
}

/**
 * Depart (D4): one tap when the CCR leaves, before Start. On a scheduled
 * Early Job it carries the "$25 — depart before 08:30" badge; on any other
 * job Depart is optional and has no money effect (R2).
 */
export default function EarlyJobBar({ view, started, departing, queued, error, onDepart }: EarlyJobBarProps) {
  const showBadge = view.state === 'SCHEDULED' && !view.departedAt;
  const canDepart = !view.departedAt && !started;
  const line = departedLine(view, queued);
  if (!showBadge && !canDepart && !line) return null;
  return (
    <section aria-label="Depart" className="card flex flex-col gap-2 p-3">
      {showBadge && <EarlyJobBadge amount={view.amount} cutoff={view.cutoff} />}
      {canDepart && (
        <>
          <Button size="lg" variant="primary" loading={departing} onClick={onDepart}>Depart</Button>
          <p className="text-2xs text-neutral-500">Tap when you leave the office · opens {view.opensAt}</p>
        </>
      )}
      {line && <p className="text-sm font-semibold text-charcoal" aria-live="polite">{line}</p>}
      {error && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
    </section>
  );
}
```

`src/app/m/(app)/assignments/detailing/page.tsx`:

1. Imports:

```ts
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import { useEarlyJobDepart } from './_lib/useEarlyJobDepart';
import EarlyJobBar from './_components/EarlyJobBar';
```

2. Next to `const [replacementDecision, setReplacementDecision] = useState<string | null>(null);`:

```ts
  // Early Job $25 view from the cached card — the claim query refreshes it.
  const [cardEarlyJob, setCardEarlyJob] = useState<EarlyJobView | null>(null);
```

3. In the prefill, right after `setReplacementDecision(card.replacementDecision ?? null);`:

```ts
      setCardEarlyJob(card.earlyJob ?? null);
```

4. Replace the `useClaimEligibility({ … })` call with:

```ts
  const claimEligibility = useClaimEligibility({
    assignmentId, loading: prefillLoading, locked: fieldsLocked, reviewMode, fallbackEarlyJob: cardEarlyJob,
  });
  // Depart (Early Job $25). Never on the recovery lane (SRT).
  const early = useEarlyJobDepart({
    assignmentId,
    visitKey: currentVisitPair ? String(currentVisitPair.seq) : undefined,
    view: isRecoveryLane || reviewMode ? null : claimEligibility.earlyJob ?? null,
  });
```

5. In the auto-start `useEffect`, after `if (leadCheckPending || suppressAutoStart) return;` add:

```ts
    // An undeparted scheduled Early Job: the CCR must see Depart first, and
    // after Depart they Start by hand (no surprise sheet on the road).
    if (early.holdsStart) {
      autoStartAttempted.current = true;
      return;
    }
```

and add `early.holdsStart` to that effect's dependency array.

6. Immediately before `<VehicleSection`:

```tsx
          {early.view && (
            <EarlyJobBar
              view={early.view}
              started={!notStarted}
              departing={early.departing}
              queued={early.queued}
              error={early.error}
              onDepart={early.depart}
            />
          )}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run "src/app/m/(app)/assignments/detailing" src/components/mobile && npx tsc --noEmit && npm run lint`
Expected: PASS; no type or lint errors (the existing eslint-disable on the auto-start effect still covers the dependency list).

- [ ] **Step 5: Manual check (mobile web, dev server)**

`pm2 restart fleetops-web-4010`, sign in on `/m` as a CCR assigned to a job with Job Time 08:45 on today's date (Task 9 tagged it). Expected: list card shows "$25 Early Job — depart before 08:30"; opening the job does NOT open the Start sheet; Depart shows above the vehicle section; the Claim / Allowance $25 is ticked and disabled with "Early Job (set by office)". Tap Depart → "Departed HH:MM ✓" (before 08:30) or "— held for Traffic". DevTools offline → Depart → "will sync when online"; Start → queued; back online → `/m/sync` drains Depart then Start.

- [ ] **Step 6: Commit**

```bash
git add "src/app/m/(app)/assignments/detailing/_lib/useEarlyJobDepart.ts" "src/app/m/(app)/assignments/detailing/_lib/useEarlyJobDepart.test.tsx" "src/app/m/(app)/assignments/detailing/_components/EarlyJobBar.tsx" "src/app/m/(app)/assignments/detailing/_components/EarlyJobBar.test.tsx" "src/app/m/(app)/assignments/detailing/page.tsx" src/components/mobile/assignment-card/AssignmentBadges.tsx src/components/mobile/AssignmentCard.tsx
git commit -m "feat(mobile): Depart button, Early Job badge, no auto-Start before Depart

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
## Task 19: Command Center — "Early jobs" section

**Files:**
- Create: `src/app/(dashboard)/command-center/_lib/earlyJobs.ts`
- Create: `src/app/(dashboard)/command-center/_components/early-jobs/useEarlyJobRows.ts`, `EarlyJobReasonDialog.tsx`, `EarlyJobActions.tsx`, `EarlyJobRow.tsx`, `EarlyJobsSection.tsx`
- Test: `src/app/(dashboard)/command-center/_components/early-jobs/EarlyJobsSection.test.tsx`

- [ ] **Step 1: Write the failing test** — `.../early-jobs/EarlyJobsSection.test.tsx`:

```tsx
// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { EarlyJobItem } from '../../_lib/earlyJobs';

vi.mock('@/components/ui/Toast', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import EarlyJobsSection from './EarlyJobsSection';

const item = (over: Partial<EarlyJobItem> = {}): EarlyJobItem => ({
  jobId: 'job-1', jobRef: 'DTL0000412', vehicleNumber: 'GBF7285T', company: 'Acme', jobTime: '08:45',
  jobDate: '2026-10-14', state: 'LATE', source: 'AUTO', taggable: true, visitSeq: 1,
  ccrName: 'Ahmad Rizal', ccrEmail: 'ahmad@x.com', mobileUserId: 'mu-1',
  departedAt: '2026-10-14T00:47:00.000Z', startedAt: null, departLabel: '17 min late',
  decidedBy: 'Ahmad Rizal', decidedAt: null, note: null, ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;

function mount(items: EarlyJobItem[], canDecide = true) {
  fetchMock = vi.fn(async (url: string) => ({
    ok: true,
    json: async () => (String(url).includes('/decision')
      ? { success: true, data: { changed: true } }
      : { success: true, data: { cutoff: '08:30', tagLimit: '09:15', amount: 25, items } }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EarlyJobsSection date="2026-10-14" canDecide={canDecide} />
    </QueryClientProvider>,
  );
}

const decisionBody = () => {
  const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/decision'));
  return call ? JSON.parse((call[1] as RequestInit).body as string) : null;
};
const expand = () => fireEvent.click(screen.getByRole('button', { name: /Early jobs/ }));

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('EarlyJobsSection', () => {
  it('opens by itself while a job is late, Job Time first, with the Depart verdict', async () => {
    mount([item()]);
    expect(await screen.findByText('08:45')).toBeTruthy();
    expect(screen.getByText('Depart 08:47 · 17 min late')).toBeTruthy();
    expect(screen.getByText('Late — $25 held · Ahmad Rizal')).toBeTruthy();
    expect(screen.getByText('1 late')).toBeTruthy();
  });

  it('asks for a reason before restoring', async () => {
    mount([item()]);
    fireEvent.click(await screen.findByRole('button', { name: /Restore Early Job \$25 for GBF7285T/ }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Restore $25' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Jam on PIE' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(decisionBody()).toEqual({ jobId: 'job-1', decision: 'RESTORE', note: 'Jam on PIE' }));
  });

  it('untags a scheduled job in one click (office planning, no reason)', async () => {
    mount([item({ state: 'SCHEDULED', departedAt: null, departLabel: null, decidedBy: null, ccrName: null, ccrEmail: null })]);
    await screen.findByText('1 job');
    expand();
    expect(await screen.findByText('Unassigned')).toBeTruthy();
    expect(screen.getByText('Not departed yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Untag Early Job GBF7285T/ }));
    await waitFor(() => expect(decisionBody()).toEqual({ jobId: 'job-1', decision: 'UNTAG' }));
  });

  it('cannot re-tag a job whose Job Time is after 09:15', async () => {
    mount([item({ state: 'UNTAGGED', taggable: false, jobTime: '09:30', departedAt: null, departLabel: null })]);
    await screen.findByText('1 job');
    expand();
    const retag = (await screen.findByRole('button', { name: /Re-tag Early Job GBF7285T/ })) as HTMLButtonElement;
    expect(retag.disabled).toBe(true);
  });

  it('keeps a collapsed header on a quiet day with the auto-tag explanation', async () => {
    mount([]);
    expect(await screen.findByText('None today')).toBeTruthy();
    expand();
    expect(await screen.findByText('No early jobs today — jobs with Job Time up to 09:15 are tagged automatically.')).toBeTruthy();
  });

  it('stays hidden for users without the Traffic grant (and does not fetch)', async () => {
    mount([item()], false);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Early jobs')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run "src/app/(dashboard)/command-center/_components/early-jobs/EarlyJobsSection.test.tsx"`
Expected: FAIL — `./EarlyJobsSection` not found.

- [ ] **Step 3: Write minimal implementation**

`src/app/(dashboard)/command-center/_lib/earlyJobs.ts`:

```ts
'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { EarlyJobAction } from '@/lib/claims/earlyStart';
import type { EarlyJobItem } from '@/server/claims/earlyJobList';

export type { EarlyJobItem };

export interface EarlyJobList {
  cutoff: string;
  tagLimit: string;
  amount: number;
  items: EarlyJobItem[];
}

type Filter = { date: string } | { jobId: string };

/** Own root key — NOT under ['detailing']: board-wide cache writers treat
 *  every ['detailing', …] entry as a board payload. Live refresh comes from
 *  useSocketEvents' job:updated handler. */
export const EARLY_JOBS_KEY = ['early-jobs'] as const;
const keyOf = (f: Filter) => [...EARLY_JOBS_KEY, 'date' in f ? `d:${f.date}` : `j:${f.jobId}`] as const;

async function errorOf(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(body?.error ?? fallback);
}

async function fetchList(f: Filter): Promise<EarlyJobList> {
  const qs = 'date' in f ? `date=${encodeURIComponent(f.date)}` : `jobId=${encodeURIComponent(f.jobId)}`;
  const res = await fetch(`/api/detailing/early-starts?${qs}`);
  if (!res.ok) throw await errorOf(res, 'Failed to load early jobs');
  const json = (await res.json()) as { data: EarlyJobList };
  return json.data;
}

export function useEarlyJobs(filter: Filter, enabled = true) {
  return useQuery({ queryKey: keyOf(filter), queryFn: () => fetchList(filter), staleTime: 15_000, enabled });
}

export interface EarlyJobVars {
  item: EarlyJobItem;
  action: EarlyJobAction;
  note?: string;
}

async function postAction({ item, action, note }: EarlyJobVars): Promise<void> {
  const res = await fetch('/api/detailing/early-starts/decision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId: item.jobId, decision: action, ...(note ? { note } : {}) }),
  });
  if (!res.ok) throw await errorOf(res, 'Early Job change not saved');
}

const DONE: Record<EarlyJobAction, string> = {
  UNTAG: 'Early Job untagged',
  RESTORE: 'Early Job $25 restored',
  RETAG: 'Tagged Early Job',
};

/** Untag / restore / re-tag. Not optimistic — the server re-checks state, cap and reason. */
export function useEarlyJobAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: postAction,
    onSuccess: (_d, { item, action }) => toast.success(`${DONE[action]} — ${item.vehicleNumber ?? item.jobRef ?? 'job'}`),
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Early Job change not saved', 6000),
    onSettled: (_d, _e, { item }) => {
      void qc.invalidateQueries({ queryKey: EARLY_JOBS_KEY });
      void qc.invalidateQueries({ queryKey: ['job-claims', item.jobId] });
    },
  });
}

export function stateCounts(items: readonly EarlyJobItem[]) {
  return {
    late: items.filter((i) => i.state === 'LATE').length,
    tagged: items.filter((i) => i.state !== 'UNTAGGED').length,
  };
}
```

`.../early-jobs/useEarlyJobRows.ts`:

```ts
'use client';

import { useState } from 'react';
import { reasonRequired } from '@/lib/claims/earlyJobMachine';
import type { EarlyJobAction } from '@/lib/claims/earlyStart';
import { useEarlyJobAction, type EarlyJobItem } from '../../_lib/earlyJobs';

export interface PendingReason {
  item: EarlyJobItem;
  action: EarlyJobAction;
}

/** Shared row wiring: which job is saving, and which change waits for a reason. */
export function useEarlyJobRows() {
  const mutation = useEarlyJobAction();
  const [pending, setPending] = useState<PendingReason | null>(null);
  const busyJob = mutation.isPending ? mutation.variables?.item.jobId : undefined;
  return {
    pending,
    isBusy: (item: EarlyJobItem) => busyJob === item.jobId,
    act: (item: EarlyJobItem, action: EarlyJobAction) => {
      if (reasonRequired(item.state, action)) setPending({ item, action });
      else mutation.mutate({ item, action });
    },
    confirm: (note: string) => {
      if (pending) mutation.mutate({ ...pending, note });
      setPending(null);
    },
    cancel: () => setPending(null),
  };
}

export type EarlyJobRows = ReturnType<typeof useEarlyJobRows>;
```

`.../early-jobs/EarlyJobReasonDialog.tsx`:

```tsx
'use client';

import ReasonDialog from '../ReasonDialog';
import type { PendingReason } from './useEarlyJobRows';

/** Restore (LATE) or untag after a Depart outcome — both need a reason for the history. */
export default function EarlyJobReasonDialog({ pending, amount, onConfirm, onCancel }: {
  pending: PendingReason;
  amount: number;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const who = pending.item.ccrName ?? pending.item.ccrEmail ?? 'The CCR';
  const restore = pending.action === 'RESTORE';
  return (
    <ReasonDialog
      title={restore ? `Restore Early Job $${amount}` : 'Untag Early Job'}
      message={restore
        ? `${who} departed late or started without Depart. Restoring pays the $${amount}; a filed claim is amended (+$${amount}). Give the reason — it shows on the job history.`
        : `${who} loses the $${amount} on this job. A filed claim is amended (−$${amount}; a Finance delta if already approved). Give the reason — it shows on the job history.`}
      confirmLabel={restore ? `Restore $${amount}` : 'Untag'}
      tone={restore ? 'primary' : 'danger'}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
```

`.../early-jobs/EarlyJobActions.tsx`:

```tsx
'use client';

import Button from '@/components/ui/Button';
import type { EarlyJobAction, EarlyJobState } from '@/lib/claims/earlyStart';
import type { EarlyJobItem } from '../../_lib/earlyJobs';

const PILL = 'rounded-full px-2 py-0.5 text-2xs font-semibold';
const NEUTRAL = `${PILL} border border-[var(--color-warm-border)] bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)]`;

const CHIP: Record<EarlyJobState, { label: (amount: number) => string; className: string }> = {
  SCHEDULED: { label: () => 'Scheduled', className: NEUTRAL },
  ON_TIME: { label: () => 'On time', className: `chip-success ${PILL}` },
  LATE: { label: (a) => `Late — $${a} held`, className: `chip-warning ${PILL}` },
  RESTORED: { label: () => 'Restored', className: `chip-success ${PILL}` },
  UNTAGGED: { label: () => 'Untagged', className: NEUTRAL },
};

export function EarlyJobStateChip({ item, amount }: { item: EarlyJobItem; amount: number }) {
  const chip = CHIP[item.state];
  const by = item.decidedBy && item.state !== 'SCHEDULED' ? ` · ${item.decidedBy}` : '';
  return <span className={chip.className} title={item.note ?? undefined}>{chip.label(amount)}{by}</span>;
}

interface EarlyJobActionsProps {
  item: EarlyJobItem;
  amount: number;
  /** Holds detailing::authorize-early-start (Traffic) — otherwise the state reads only. */
  canDecide: boolean;
  busy: boolean;
  onAction: (action: EarlyJobAction) => void;
}

/** State chip plus the Traffic controls that fit it: Restore + Untag, Untag, or Re-tag. */
export default function EarlyJobActions({ item, amount, canDecide, busy, onAction }: EarlyJobActionsProps) {
  const plate = item.vehicleNumber ?? item.jobRef ?? 'job';
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <EarlyJobStateChip item={item} amount={amount} />
      {canDecide && item.state === 'LATE' && (
        <Button size="sm" variant="primary" loading={busy} onClick={() => onAction('RESTORE')} aria-label={`Restore Early Job $${amount} for ${plate}`}>
          Restore ${amount}
        </Button>
      )}
      {canDecide && item.state !== 'UNTAGGED' && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAction('UNTAG')} aria-label={`Untag Early Job ${plate}`}>
          Untag
        </Button>
      )}
      {canDecide && item.state === 'UNTAGGED' && (
        <Button
          size="sm"
          variant="command"
          loading={busy}
          disabled={!item.taggable}
          title={item.taggable ? undefined : 'Job Time is after 09:15'}
          onClick={() => onAction('RETAG')}
          aria-label={`Re-tag Early Job ${plate}`}
        >
          Re-tag
        </Button>
      )}
    </div>
  );
}
```

`.../early-jobs/EarlyJobRow.tsx`:

```tsx
'use client';

import { cn } from '@/lib/utils';
import { fmtSgTime } from '@/lib/sgTime';
import type { EarlyJobAction } from '@/lib/claims/earlyStart';
import type { EarlyJobItem } from '../../_lib/earlyJobs';
import EarlyJobActions from './EarlyJobActions';

interface EarlyJobRowProps {
  item: EarlyJobItem;
  amount: number;
  canDecide: boolean;
  busy: boolean;
  onAction: (action: EarlyJobAction) => void;
  /** Hide the job context (already shown by the job card it sits in). */
  compact?: boolean;
}

function movement(item: EarlyJobItem): string {
  const depart = item.departedAt
    ? `Depart ${fmtSgTime(item.departedAt)}${item.departLabel ? ` · ${item.departLabel}` : ''}`
    : 'Not departed yet';
  return item.startedAt ? `${depart} · Start ${fmtSgTime(item.startedAt)}` : depart;
}

/**
 * One Early Job: Job Time leads (what the office tagged on), then who and
 * the Depart verdict against 08:30, then the state chip and Traffic controls.
 */
export default function EarlyJobRow({ item, amount, canDecide, busy, onAction, compact = false }: EarlyJobRowProps) {
  const who = item.ccrName ?? item.ccrEmail;
  return (
    <li className={cn(
      'grid grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[4.25rem_minmax(0,1fr)_auto] sm:items-center',
      item.state === 'LATE' && 'bg-[color-mix(in_srgb,var(--status-warning-bg)_35%,white)]',
    )}>
      <div className="flex flex-col">
        <span className="text-lg font-semibold leading-none tabular-nums text-charcoal">{item.jobTime ?? '—'}</span>
        <span className="mt-1 text-2xs font-medium uppercase tracking-label text-neutral-500">Job Time</span>
      </div>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className={cn('font-semibold', who ? 'text-charcoal' : 'text-neutral-400')}>{who ?? 'Unassigned'}</span>
          {!compact && <span className="font-medium tabular-nums text-neutral-700">{item.vehicleNumber}</span>}
          {!compact && item.jobRef && <span className="font-mono text-xs text-neutral-500">{item.jobRef}</span>}
        </p>
        <p className="truncate text-xs text-neutral-500">{movement(item)}</p>
      </div>
      <div className="col-span-2 sm:col-span-1">
        <EarlyJobActions item={item} amount={amount} canDecide={canDecide} busy={busy} onAction={onAction} />
      </div>
    </li>
  );
}
```

`.../early-jobs/EarlyJobsSection.tsx`:

```tsx
'use client';

import Button from '@/components/ui/Button';
import BacklogSectionShell from '@/components/command-center/backlog/BacklogSectionShell';
import { useCollapsible } from '@/components/command-center/backlog/useCollapsible';
import { EARLY_JOB_AMOUNT, EARLY_JOB_CUTOFF, EARLY_JOB_TAG_LIMIT } from '@/lib/claims/earlyStart';
import { stateCounts, useEarlyJobs, type EarlyJobItem } from '../../_lib/earlyJobs';
import EarlyJobRow from './EarlyJobRow';
import EarlyJobReasonDialog from './EarlyJobReasonDialog';
import { useEarlyJobRows, type EarlyJobRows } from './useEarlyJobRows';

interface EarlyJobsSectionProps {
  /** Board date — that day's Early Jobs. */
  date: string;
  /** Holds detailing::authorize-early-start (Traffic only). The section is theirs. */
  canDecide: boolean;
}

function HeaderBadges({ late, failed }: { late: number; failed: boolean }) {
  return (
    <>
      {failed && <span className="chip-danger rounded-full px-2 py-0.5 text-2xs font-semibold">Couldn&apos;t load</span>}
      {late > 0 && <span className="chip-warning rounded-full px-2 py-0.5 text-2xs font-semibold">{late} late</span>}
    </>
  );
}

function countLabel(loading: boolean, failed: boolean, tagged: number): string {
  if (loading) return 'Loading…';
  if (failed) return '—';
  if (tagged === 0) return 'None today';
  return `${tagged} job${tagged === 1 ? '' : 's'}`;
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-[var(--status-danger-fg)]">
      <span>Early jobs could not be loaded — {message}</span>
      <Button size="sm" variant="command" onClick={onRetry}>Retry</Button>
    </div>
  );
}

function JobList({ items, amount, rows }: { items: EarlyJobItem[]; amount: number; rows: EarlyJobRows }) {
  return (
    <>
      <ul className="divide-y divide-[var(--color-warm-border)]">
        {items.map((item) => (
          <EarlyJobRow
            key={item.jobId}
            item={item}
            amount={amount}
            canDecide
            busy={rows.isBusy(item)}
            onAction={(action) => rows.act(item, action)}
          />
        ))}
      </ul>
      <p className="border-t border-[var(--color-warm-border)] px-4 py-2 text-2xs text-neutral-500">
        One early ${amount} per CCR per day. Restoring or untagging a filed claim amends it; Finance approves it in Incentives as usual.
      </p>
    </>
  );
}

/**
 * Early jobs — the board day's jobs tagged Early Job (Job Time up to 09:15),
 * from the moment they are tagged. Traffic restores a late one or untags /
 * re-tags. Always present for Traffic (a collapsed "None today" line on quiet
 * days) and opens by itself while any job is LATE. Hidden for everyone else.
 */
export default function EarlyJobsSection({ date, canDecide }: EarlyJobsSectionProps) {
  const query = useEarlyJobs({ date }, canDecide);
  const items = query.data?.items ?? [];
  const { late, tagged } = stateCounts(items);
  const { collapsed, toggle } = useCollapsible(late === 0, late);
  const rows = useEarlyJobRows();
  if (!canDecide) return null;
  const amount = query.data?.amount ?? EARLY_JOB_AMOUNT;
  const tagLimit = query.data?.tagLimit ?? EARLY_JOB_TAG_LIMIT;
  const failed = query.isError;
  const quiet = !query.isLoading && !failed && items.length === 0;
  return (
    <>
      <BacklogSectionShell
        id="early-jobs"
        title="Early jobs"
        subtitle={`Job Time up to ${tagLimit} · $${amount} when the CCR departs before ${query.data?.cutoff ?? EARLY_JOB_CUTOFF}`}
        badges={<HeaderBadges late={late} failed={failed} />}
        count={countLabel(query.isLoading, failed, tagged)}
        collapsed={collapsed}
        onToggle={toggle}
        empty={quiet ? `No early jobs today — jobs with Job Time up to ${tagLimit} are tagged automatically.` : null}
      >
        {failed
          ? <LoadError message={query.error instanceof Error ? query.error.message : 'try again'} onRetry={() => void query.refetch()} />
          : <JobList items={items} amount={amount} rows={rows} />}
      </BacklogSectionShell>
      {rows.pending && (
        <EarlyJobReasonDialog pending={rows.pending} amount={amount} onConfirm={rows.confirm} onCancel={rows.cancel} />
      )}
    </>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run "src/app/(dashboard)/command-center/_components/early-jobs/EarlyJobsSection.test.tsx" && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(dashboard)/command-center/_lib/earlyJobs.ts" "src/app/(dashboard)/command-center/_components/early-jobs"
git commit -m "feat(command-center): Early jobs section — restore, untag, re-tag

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 20: Drawer toggle, Claim / Allowance block, page wiring

**Files:**
- Create: `.../early-jobs/EarlyJobToggle.tsx`, `.../early-jobs/EarlyJobClaimNote.tsx`
- Modify: `src/app/(dashboard)/command-center/_components/job-detail/JobDetailsCard.tsx` (Job Time `FieldRow`), `src/app/(dashboard)/command-center/_components/ClaimAllowanceCard.tsx`, `src/app/(dashboard)/command-center/page.tsx` (import ~line 31, render ~line 305)
- Test: `.../early-jobs/EarlyJobToggle.test.tsx`

- [ ] **Step 1: Write the failing test** — `.../early-jobs/EarlyJobToggle.test.tsx`:

```tsx
// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { EarlyJobItem } from '../../_lib/earlyJobs';

const m = vi.hoisted(() => ({ canDecide: true }));
vi.mock('@/components/ui/Toast', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canDo: () => m.canDecide }) }));

import EarlyJobToggle from './EarlyJobToggle';

const item = (over: Partial<EarlyJobItem> = {}): EarlyJobItem => ({
  jobId: 'job-1', jobRef: 'DTL1', vehicleNumber: 'GBF7285T', company: null, jobTime: '08:45', jobDate: '2026-10-14',
  state: 'SCHEDULED', source: 'AUTO', taggable: true, visitSeq: 1, ccrName: 'Ahmad', ccrEmail: 'ahmad@x.com',
  mobileUserId: null, departedAt: null, startedAt: null, departLabel: null, decidedBy: null, decidedAt: null, note: null, ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;
function mount(it: EarlyJobItem) {
  fetchMock = vi.fn(async (url: string) => ({
    ok: true,
    json: async () => (String(url).includes('/decision')
      ? { success: true, data: { changed: true } }
      : { success: true, data: { cutoff: '08:30', tagLimit: '09:15', amount: 25, items: [it] } }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EarlyJobToggle jobId="job-1" />
    </QueryClientProvider>,
  );
}
const body = () => {
  const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/decision'));
  return call ? JSON.parse((call[1] as RequestInit).body as string) : null;
};

beforeEach(() => { vi.clearAllMocks(); m.canDecide = true; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('EarlyJobToggle', () => {
  it('is on for a tagged job and untags it', async () => {
    mount(item());
    const sw = await screen.findByRole('switch', { name: 'Early Job' });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    await waitFor(() => expect(body()).toEqual({ jobId: 'job-1', decision: 'UNTAG' }));
  });

  it('re-tags an untagged job', async () => {
    mount(item({ state: 'UNTAGGED' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Early Job' }));
    await waitFor(() => expect(body()).toEqual({ jobId: 'job-1', decision: 'RETAG' }));
  });

  it('is disabled with the reason when Job Time is after 09:15', async () => {
    mount(item({ state: 'UNTAGGED', taggable: false, jobTime: '09:30' }));
    expect(((await screen.findByRole('switch', { name: 'Early Job' })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Job Time is after 09:15')).toBeTruthy();
  });

  it('asks a reason to untag after an on-time Depart', async () => {
    mount(item({ state: 'ON_TIME', departedAt: '2026-10-14T00:12:00.000Z' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Early Job' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(body()).toBeNull();
  });

  it('reads only for non-Traffic users', async () => {
    m.canDecide = false;
    mount(item());
    expect(((await screen.findByRole('switch', { name: 'Early Job' })) as HTMLButtonElement).disabled).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run "src/app/(dashboard)/command-center/_components/early-jobs/EarlyJobToggle.test.tsx"`
Expected: FAIL — `./EarlyJobToggle` not found.

- [ ] **Step 3: Write minimal implementation**

`.../early-jobs/EarlyJobToggle.tsx`:

```tsx
'use client';

import { useModulePermissions } from '@/hooks/useModulePermissions';
import { EARLY_JOB_TAG_LIMIT } from '@/lib/claims/earlyStart';
import { cn } from '@/lib/utils';
import { useEarlyJobs } from '../../_lib/earlyJobs';
import EarlyJobReasonDialog from './EarlyJobReasonDialog';
import { useEarlyJobRows } from './useEarlyJobRows';

/**
 * "Early Job" switch beside Job Time in the job drawer. On = tagged (any
 * state but UNTAGGED). Traffic flips it (untag / re-tag); it is disabled with
 * the reason when Job Time is after 09:15, and read-only for everyone else.
 */
export default function EarlyJobToggle({ jobId }: { jobId: string }) {
  const canDecide = useModulePermissions('detailing').canDo('authorize-early-start');
  const { data } = useEarlyJobs({ jobId });
  const rows = useEarlyJobRows();
  const item = data?.items[0];
  if (!data || !item) return null;
  const tagged = item.state !== 'UNTAGGED';
  const tooLate = !tagged && !item.taggable;
  const disabled = !canDecide || tooLate || rows.isBusy(item);
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={tagged}
        aria-label="Early Job"
        disabled={disabled}
        title={!canDecide ? 'Only Traffic changes the Early Job tag' : tagged ? 'Untag Early Job' : 'Tag Early Job'}
        onClick={() => rows.act(item, tagged ? 'UNTAG' : 'RETAG')}
        className={cn(
          'interactive inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-2xs font-semibold',
          'disabled:cursor-not-allowed disabled:opacity-60',
          tagged
            ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
            : 'border-neutral-200 bg-white text-neutral-500',
        )}
      >
        <span aria-hidden className={cn('size-2 rounded-full', tagged ? 'bg-[var(--color-primary)]' : 'bg-neutral-300')} />
        Early Job
      </button>
      {tooLate && <span className="text-2xs text-neutral-500">Job Time is after {EARLY_JOB_TAG_LIMIT}</span>}
      {rows.pending && (
        <EarlyJobReasonDialog pending={rows.pending} amount={data.amount} onConfirm={rows.confirm} onCancel={rows.cancel} />
      )}
    </>
  );
}
```

`.../early-jobs/EarlyJobClaimNote.tsx`:

```tsx
'use client';

import { useEarlyJobs } from '../../_lib/earlyJobs';
import EarlyJobRow from './EarlyJobRow';
import EarlyJobReasonDialog from './EarlyJobReasonDialog';
import { useEarlyJobRows } from './useEarlyJobRows';

/**
 * The job's Early Job inside Claim / Allowance — state and Depart time for
 * everyone, Traffic's controls for Traffic. Hidden when the job is not tagged.
 */
export default function EarlyJobClaimNote({ jobId, canDecide }: { jobId: string; canDecide: boolean }) {
  const { data } = useEarlyJobs({ jobId });
  const rows = useEarlyJobRows();
  const item = data?.items[0];
  if (!data || !item || item.state === 'UNTAGGED') return null;
  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-[color-mix(in_srgb,var(--status-warning-fg)_25%,transparent)] bg-white">
      <p className="label-th border-b border-[var(--color-warm-border)] px-4 py-1.5">
        Early Job · ${data.amount} when departed before {data.cutoff}
      </p>
      <ul>
        <EarlyJobRow
          item={item}
          amount={data.amount}
          canDecide={canDecide}
          busy={rows.isBusy(item)}
          onAction={(action) => rows.act(item, action)}
          compact
        />
      </ul>
      {rows.pending && (
        <EarlyJobReasonDialog pending={rows.pending} amount={data.amount} onConfirm={rows.confirm} onCancel={rows.cancel} />
      )}
    </div>
  );
}
```

`JobDetailsCard.tsx` — import `import EarlyJobToggle from '../early-jobs/EarlyJobToggle';` and replace the Job Time row with:

```tsx
        <FieldRow label="Job Time">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <TimeCell value={s(j.jobTime)} jobId={j.id} field="jobTime" variant="box" disabled={!canEdit('jobTime')} onSave={handleSave} />
            </div>
            <EarlyJobToggle jobId={j.id} />
          </div>
        </FieldRow>
```

`ClaimAllowanceCard.tsx` — replace `import EarlyStartClaimNote from './early-starts/EarlyStartClaimNote';` with `import EarlyJobClaimNote from './early-jobs/EarlyJobClaimNote';`, rename `canDecideEarlyStart` → `canDecideEarlyJob`, render `<EarlyJobClaimNote jobId={jobId} canDecide={canDecideEarlyJob} />`, and change the doc-comment line to "Traffic (detailing:authorize-early-start) restores / untags the Early Job $25 here;".

`page.tsx` — replace `import EarlyStartsSection from './_components/early-starts/EarlyStartsSection';` with `import EarlyJobsSection from './_components/early-jobs/EarlyJobsSection';` and `<EarlyStartsSection date={date} canDecide={canDo('authorize-early-start')} />` with `<EarlyJobsSection date={date} canDecide={canDo('authorize-early-start')} />`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run "src/app/(dashboard)/command-center" && npx tsc --noEmit && npm run lint`
Expected: PASS; no type or lint errors.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(dashboard)/command-center/_components/early-jobs/EarlyJobToggle.tsx" "src/app/(dashboard)/command-center/_components/early-jobs/EarlyJobToggle.test.tsx" "src/app/(dashboard)/command-center/_components/early-jobs/EarlyJobClaimNote.tsx" "src/app/(dashboard)/command-center/_components/job-detail/JobDetailsCard.tsx" "src/app/(dashboard)/command-center/_components/ClaimAllowanceCard.tsx" "src/app/(dashboard)/command-center/page.tsx"
git commit -m "feat(command-center): Early Job toggle beside Job Time and on the claim card

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 21: History labels, live refresh key, access label

**Files:**
- Modify: `src/app/api/detailing/history/route.ts` (`ACTION_LABEL`), `src/components/ui/case/historyEvents.ts` (`KIND_TONE`), `src/hooks/useSocketEvents.ts` (`job:updated` handler), `src/lib/accessCatalog/core.ts` (line 37)
- Test: `src/components/ui/case/historyEvents.test.ts`, `src/hooks/useSocketEvents.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `src/components/ui/case/historyEvents.test.ts`:

```ts
describe('Early Job history tones', () => {
  it('tones each Early Job line', () => {
    const tones = ['EARLY_JOB_TAGGED', 'EARLY_JOB_UNTAGGED', 'EARLY_JOB_DEPARTED', 'EARLY_JOB_LATE', 'EARLY_JOB_RESTORED']
      .map((kind) => fromAuditHistory([{ at: '2026-10-14T00:00:00Z', kind, label: kind, detail: null, actor: null }])[0].tone);
    expect(tones).toEqual(['info', 'neutral', 'success', 'warning', 'success']);
  });
});
```

Append to `src/hooks/useSocketEvents.test.ts`:

```ts
describe('useSocketEvents — job:updated', () => {
  beforeEach(() => {
    handlers.clear();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { id: 1 } }) })));
  });

  it('refreshes the Early jobs section and drawer', () => {
    const { spy } = renderWithClient();
    spy.mockClear();
    handlers.get('job:updated')?.({ id: 'job-1' });
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['early-jobs']));
    expect(keys).not.toContain(JSON.stringify(['early-starts']));
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/ui/case/historyEvents.test.ts src/hooks/useSocketEvents.test.ts`
Expected: FAIL — tones are `neutral`; the socket handler invalidates `['early-starts']`.

- [ ] **Step 3: Write minimal implementation**

`src/app/api/detailing/history/route.ts` — in `ACTION_LABEL`, after the two `CLAIM_EARLY_START_*` lines (kept: old rows stay readable, Q3):

```ts
  EARLY_JOB_TAGGED: 'Tagged Early Job ($25)',
  EARLY_JOB_UNTAGGED: 'Early Job untagged',
  EARLY_JOB_DEPARTED: 'Departed on time — Early Job $25 kept',
  EARLY_JOB_LATE: 'Early Job $25 held — late',
  EARLY_JOB_RESTORED: 'Early Job $25 restored',
```

`src/components/ui/case/historyEvents.ts` — in `KIND_TONE`, after `CLAIM_EARLY_START_DECLINED: 'warning',`:

```ts
  EARLY_JOB_TAGGED: 'info',
  EARLY_JOB_UNTAGGED: 'neutral',
  EARLY_JOB_DEPARTED: 'success',
  EARLY_JOB_LATE: 'warning',
  EARLY_JOB_RESTORED: 'success',
```

`src/hooks/useSocketEvents.ts` — in the `job:updated` handler replace

```ts
      // Command Center → Early starts (Traffic's $25 decisions, new filings).
      queryClient.invalidateQueries({ queryKey: ['early-starts'] });
```

with

```ts
      // Command Center → Early jobs (tag, Depart, Traffic's changes).
      queryClient.invalidateQueries({ queryKey: ['early-jobs'] });
```

`src/lib/accessCatalog/core.ts` line 37 — keep the key (existing grants stay valid), change the label:

```ts
    { key: 'authorize-early-start', label: 'Early Job $25 (Traffic)', sensitive: true },
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/ui/case/historyEvents.test.ts src/hooks/useSocketEvents.test.ts src/app/api/detailing/history/route.test.ts && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/detailing/history/route.ts src/components/ui/case/historyEvents.ts src/components/ui/case/historyEvents.test.ts src/hooks/useSocketEvents.ts src/hooks/useSocketEvents.test.ts src/lib/accessCatalog/core.ts
git commit -m "feat(claims): Early Job history lines and live refresh

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 22: Remove the 2026-10-13 code paths

Nothing imports the v1 modules after Tasks 6, 13 and 20; this task deletes them and trims `earlyStart.ts` to the Early Job block.

**Files:**
- Delete: `src/server/claims/earlyStartList.ts`, `src/server/claims/earlyStartList.test.ts`, `src/server/claims/earlyStartDecide.ts`, `src/server/claims/earlyStartDecide.test.ts`, `src/server/claims/earlyStartStore.ts`, `src/app/(dashboard)/command-center/_lib/earlyStarts.ts`, `src/app/(dashboard)/command-center/_components/early-starts/` (folder)
- Modify: `src/lib/claims/earlyStart.ts`, `src/lib/claims/earlyStart.test.ts`, `src/server/detailing/jobActions.ts`

- [ ] **Step 1: Prove nothing still imports v1**

Run:

```bash
cd "/Users/eliyazar/Documents/MX Project/fleetops-early-start" && grep -rnE "earlyStartList|earlyStartDecide|earlyStartStore|_lib/earlyStarts|early-starts/Early|classifyEarlyStart|withEarlyStartTier|withoutEarlyStartTier|startedBeforeCutoff|minutesBeforeCutoff|EARLY_START_(CUTOFF|TIER|AMOUNT|TABLE_DDL)|EarlyStartDecision|EarlyStartState|EarlyStartVisit" src scripts --include='*.ts' --include='*.tsx' | grep -vE "src/server/claims/earlyStart(List|Decide|Store)|command-center/_lib/earlyStarts.ts|_components/early-starts/|src/lib/claims/earlyStart(\.test)?\.ts"
```

Expected: no output. If a line prints, repoint that import to the Early Job module named in this plan before deleting.

- [ ] **Step 2: Delete the v1 files**

```bash
cd "/Users/eliyazar/Documents/MX Project/fleetops-early-start" && git rm src/server/claims/earlyStartList.ts src/server/claims/earlyStartList.test.ts src/server/claims/earlyStartDecide.ts src/server/claims/earlyStartDecide.test.ts src/server/claims/earlyStartStore.ts "src/app/(dashboard)/command-center/_lib/earlyStarts.ts" && git rm -r "src/app/(dashboard)/command-center/_components/early-starts"
```

- [ ] **Step 3: Trim `src/lib/claims/earlyStart.ts` to the Early Job block**

Replace the whole file with the Task 1 block, with this header (the v1 `sgMinutesOfDay` import, constants, tier helpers, `EarlyStartVisit`, `classifyEarlyStart` all go):

```ts
// Early Job $25 — the office's jobs with Job Time up to 09:15 are tagged
// Early Job; the CCR earns the $25 by tapping Depart before 08:30 SGT. The tag
// is fc_detailing_jobs.early_job; the state is the latest
// fc_early_start_decisions row. Constants live here (R7); time rules in
// ./earlyJobTime, transitions in ./earlyJobMachine, tier CSV in ./earlyJobTier.
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md
// (supersedes 2026-10-13-early-start-authorization-design.md)
```

followed by every declaration from Task 1 Step 3 unchanged (`EARLY_JOB_TAG_LIMIT` … `earlyJobLocksTier`).

Replace `src/lib/claims/earlyStart.test.ts` with only the Task 1 test block, importing from `./earlyStart`:

```ts
import { describe, it, expect } from 'vitest';
import {
  EARLY_JOB_AMOUNT,
  EARLY_JOB_CUTOFF,
  EARLY_JOB_DEPART_OPENS,
  EARLY_JOB_TAG_LIMIT,
  EARLY_JOB_TIER,
  earlyJobLocksTier,
  earlyJobPays,
  earlyJobState,
  isEarlyJobLog,
} from './earlyStart';
```

followed by the five `describe` blocks from Task 1 Step 1 unchanged.

- [ ] **Step 4: Drop the v1 action kinds**

In `src/server/detailing/jobActions.ts` delete the `CLAIM_EARLY_START_AUTHORIZED` / `CLAIM_EARLY_START_DECLINED` members and their comment from `JobActionKind` (nothing writes them any more; `history/route.ts` and `historyEvents.ts` keep their labels/tones for old rows — those maps are `Record<string, …>`).

- [ ] **Step 5: Verify**

Run: `npx tsc --noEmit && npx vitest run src/lib/claims src/server/claims "src/app/(dashboard)/command-center"`
Expected: no type errors; PASS.

Run: `grep -rn "early-starts" src --include='*.ts' --include='*.tsx' | grep -v "api/detailing/early-starts"`
Expected: no output (the API path `/api/detailing/early-starts` is kept on purpose — spec §API).

- [ ] **Step 6: Commit**

```bash
git add -A src/lib/claims src/server/claims src/server/detailing/jobActions.ts "src/app/(dashboard)/command-center"
git commit -m "refactor(claims): remove the 2026-10-13 early-start authorization paths

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 23: Full verification

- [ ] **Step 1: Lint, types, tests**

Run:

```bash
cd "/Users/eliyazar/Documents/MX Project/fleetops-early-start" && npm run lint && npx tsc --noEmit && npm test
```

Expected: all three succeed; vitest reports 0 failed.

- [ ] **Step 2: Production build (dev server stopped first — CLAUDE.md)**

```bash
pm2 stop fleetops-web-4010 && npm run build; pm2 restart fleetops-web-4010
```

Expected: `next build` completes with no errors; the new route `/api/mobile/assignments/[id]/depart` is listed.

- [ ] **Step 3: Size and style gates**

Run: `wc -l src/lib/claims/earlyJob*.ts src/lib/claims/earlyStart.ts src/server/claims/earlyJob*.ts src/app/api/mobile/assignments/\[id\]/depart/route.ts "src/app/(dashboard)/command-center/_components/early-jobs/"*.tsx "src/app/m/(app)/assignments/detailing/_components/EarlyJobBar.tsx"`
Expected: every non-test file < 400 lines.

- [ ] **Step 4: End-to-end walk on the local dev DB (after Task 6's migration)**

1. Command Center → create a job for today, Job Time 08:45 → History shows "Tagged Early Job ($25)"; Early jobs section lists it as Scheduled / Unassigned.
2. Edit Job Time to 09:30 → it leaves the section (auto-untagged); back to 08:45 → re-tagged.
3. Traffic untags it → it stays listed as Untagged with Re-tag; edit Job Time again → still untagged (R1).
4. Re-tag, assign a CCR, open the job on `/m` → badge, Depart, locked $25, no Start sheet.
5. Depart (before 08:30 → On time; or set the dev clock / use a late time → Late — $25 held). Section opens itself on Late.
6. Start → Submit → `detailing_reports.major_job_claim` is `25` only when On time / Restored.
7. Traffic restores a Late job after the report is filed → a new report revision with `25`; Incentives shows the amended claim (and a Finance delta if it was approved).
8. Second tagged job, same CCR, departs on time → Late with "Cap reached"; mobile says "already have an early $25 today".

- [ ] **Step 5: Commit any fixes, then hand off for review**

If Steps 1–4 needed fixes, commit them as `fix(claims): …` with the Co-Authored-By line. Then run the code review (`superpowers:requesting-code-review`).

---

## Self-review against the spec

**Coverage (spec item → task):**

| Spec | Task |
|------|------|
| D1 no tag = no $25; Start-stamp detection removed | 14 (submit strips unless paying), 22 (v1 removed) |
| D2 Job Time ≤ 09:15 eligible | 2 (`isTaggableJobTime`), 3 |
| D3 auto-tag on save; Traffic can untag; > 09:15 / blank can't be tagged | 3, 9, 13 (RETAG refuses), 20 (toggle disabled) |
| D4 Depart from 07:00 on the job's day | 2 (`departWindowOpen`), 10, 18 |
| D5 on time = before 08:30 SGT | 2 (`departOutcome`), 10 |
| D6 late / Start without Depart → LATE; only Traffic restores | 10, 11, 13 |
| D7 $25 visible from assignment, ticked, not editable; live | 15, 17, 18 (card fallback + 60 s / focus refetch), 21 (web live) |
| States table + transitions | 1, 3, 10, 11, 13 |
| Reason on untag/restore after a decision; none on auto | 3 (`reasonRequired`), 9 (auto rows `note: null`), 13, 19 |
| R1 auto-tag only before a visit started; Traffic untag never overridden | 3, 9 (departed or started counts) |
| R2 one Depart per visit, server time, offline tap time, optional on untagged | 2, 10, 16, 18 |
| R3 Start with no Depart → LATE | 11, 18 (auto-start hold) |
| R4 cap one per CCR per day, applock | 7, 8, 10, 13 |
| R5 reassign before Depart keeps tag | job-level tag (9); new CCR's pair has no `departedAt` (code fact 3) |
| R6 cancelled / failed → no $25 | 3 (cancel untags), 9 (DELETE hook), 12 (list hides cancelled), 14 |
| R7 constants in `earlyStart.ts` | 1 |
| R8 one $25 per visit | 4, 13, 14 |
| Money before filing (keep / strip on submit) | 14 |
| Money after filing (runAmendment, one transaction) | 13 |
| Web §1 section (renamed, rows, opens on LATE, empty text) | 19 |
| Web §2 drawer toggle + Claim / Allowance block | 20 |
| Web §3 history kinds + `job:updated` | 8, 21 |
| Mobile badge / Depart / locked $25 | 17, 18 |
| Data (columns, pair stamps, log values) | 5, 6, 7 |
| API (GET, decision body, depart, card `earlyJob`) | 10, 12, 13, 15 |
| Rollout (migration, no backfill, old rows history-only, ship together) | 6, 21, 23 |
| Q1 / Q2 / Q3 | 3 (`earlyVisitSeq`), 2 + 3, 7 (`isEarlyJobLog`) + 21 |
| Command Center only, Traffic only, nobody decides on own visit, CCR visits only | 13 (grant + self-check), 15 (BREAKDOWN → null), 3 (recovery leg skipped) |

**Placeholder scan:** every code step carries the code; no "TBD"/"similar to". Task 12 Step 4 notes a possible transient type message from the not-yet-replaced v1 hook — it names the task that removes it.

**Name consistency (checked):** `EarlyJobState`, `EarlyJobLog`, `EarlyJobView`, `EarlyJobRow`, `EarlyJobItem`, `EarlyJobError`, `earlyJobState`, `earlyJobPays`, `earlyJobLocksTier`, `earlyVisitSeq`, `trafficTransition`, `reasonRequired`, `tierAfterEarlyChange`, `allowedTierWithEarlyJob`, `readEarlyJob(s)`, `insertEarlyJobLog`, `setEarlyJobTag`, `writePairs`, `payingJobForCcrDay`, `mobileUserIdByEmail`, `hasEarlyJobSchema`, `earlyJobFrom`, `lockCcrDay`, `capConflict`, `logEarlyJobHistory`, `applyAutoTag` / `autoTagAfterSave`, `departVisit`, `markLateOnStart`, `loadEarlyJobs` / `toEarlyJobItem`, `findEarlyReport` / `earlyJobPaysForReport`, `decideEarlyJob`, `earlyJobViewFor` / `loadEarlyJobView` / `attachEarlyJobs`, `departOrQueue` / `departIsQueued` / `departQueueId`, `earlyJobLock` / `earlyJobHint`, `useEarlyJobDepart`, `useEarlyJobs` / `useEarlyJobAction` / `EARLY_JOBS_KEY`, `useEarlyJobRows` — each defined once and used with the same signature.

**Decisions this plan makes where the spec is silent (flag to the user):**
1. **Depart tap time vs "client time ignored" (R2).** Live taps use server time; a queued offline tap's time is used if it is in the past and < 12 h old (code fact 6). Start never carried tap time, so "same as Start" is not literally possible.
2. **Depart button on every non-recovery job** (spec: "optional on untagged jobs"), badge only while SCHEDULED. The mobile form's auto-Start is held only for undeparted scheduled Early Jobs.
3. **Re-tag after the visit moved** lands on the state the facts give (departed before 08:30 → ON_TIME, otherwise LATE), not always SCHEDULED.
4. **Reason rule:** untagging a SCHEDULED job needs no reason (office planning); untag from ON_TIME / LATE / RESTORED and every Restore do.
5. **Reassignment after Depart:** the pair's `departedAt` is reset by `applyCcrStamp`; the ON_TIME row keeps the departing CCR's id, so the new CCR's report does not carry the $25 (submit checks the row's CCR). Traffic can untag/re-tag if it should move.
6. **Rule tier $40 + Early Job paying:** the locked $25 wins (allowed = `claim25`); a 5th-visit early-morning visit is practically impossible.
7. **The Early jobs section stays Traffic-only** (as v1); the drawer toggle and Claim block are visible to all Command Center viewers, controls for Traffic only.
