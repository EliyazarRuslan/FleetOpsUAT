# M5 — Hardening: contracts, concurrency, reviews, design gates, E2E, runbook

Read first:
- `00-index.md`, all of it, including the open questions
- `docs/ops/damage-billing-rollout.md` (the runbook template)
- `docs/ops/accident-management-rollout.md`
- `e2e/playwright.condition.config.ts` and `e2e/condition.{setup,spec,teardown,state}.ts` (the E2E template)
- `tests/design/dark-mode-guards.test.ts`
- `doctor.config.json`

---

### Task 5.1: Flag-off and schema-absent contract test

**Files:**
- Create: `src/app/api/__contract__/preopen.off.contract.test.ts`

- [ ] **Step 1: Write the test.**
  - **Route table.** List every pre-open route and method (`src/app/api/pre-open/**`, `src/app/api/mobile/pre-open/**`, `src/app/api/settings/preopen-qc`) and assert:
    - with the flag off: 404, and no `getReadPool` / `getPool` call;
    - with the flag on but `hasPreopenQcSchema` false: 404 (the settings route still works).
  - **Route walker.** Walk `src/app/api/pre-open/**/route.ts` and `src/app/api/mobile/pre-open/**/route.ts` with `fs`. Fail if any route file is missing from the table, so an unguarded new route cannot slip in. The table includes `GET /api/pre-open/status` (Task 4.9), which is not wrapped by `preopenRoute`.
  - **Touched existing routes.** For each of check-out, exchange, mobile check-out, mobile exchange, detailing POST, Delivered, both check-ins and generate:
    - with the flag off, the response body keys and status equal the pre-change fixtures;
    - no SQL text mentioning `fc_preopen` is issued;
    - a body carrying `preOpenOverride` / `preOpenJobId` is treated exactly like one without them.

    Also cover the non-route surfaces from HARD RULE 4 with the flag off: `baselineFor` for a rental open leg returns null; the condition history source output is unchanged; `walkaroundSetEnabled()` equals `damageBillingEnabled()`; `offeredTemplates` equals `VOUCHER_TEMPLATES`.

    Spy on the db mock's `query` and grep the captured SQL.
- [ ] **Step 2: Run** `npx vitest run src/app/api/__contract__/preopen.off.contract.test.ts`. Expected: PASS. Fix the code, not the test, if it fails.
- [ ] **Step 3: Commit**
```bash
git add src/app/api/__contract__/preopen.off.contract.test.ts
git commit -m "test(preopen): flag-off and schema-absent contract"
```

---

### Task 5.2: Concurrency tests (mocked pool with real ordering)

**Files:**
- Create: `src/server/preopen/concurrency.test.ts`

- [ ] **Step 1: Write the tests.** Use a fake transaction that models UPDLOCK row locks, copying `src/server/accidents/incidentNo.concurrency.test.ts`. Cases:
  - **Two generate replays race `ensurePreopenCheck`:** one check and one ref; the loser returns `EXISTS`; there is no gap in the counter after the loser's rollback.
  - **QC PASS racing an action re-open on the same `rowVersion`:** exactly one wins; the other gets `CONFLICT`; a PASS that loses after rendering leaves only an orphan PDF (the URL is not stored).
  - **Two consumptions with different refs on the same plate** (web check-out `event:41` and mobile Delivered `job:J` for a different job): exactly one CONSUMED event; the second returns `{ consumed:false, uncovered:true }` **and** writes one `CONSUME_FAILED` event naming both refs, so the uncovered handover is audited.
  - **Same job, two handover points** (mobile check-out with `bookingId = J`, then Delivered on J): one CONSUMED event (`job:J`); the second guard reads SAME_HANDOVER and the second consume is `already:true`.
  - **Create racing consume on the same plate:** the consume's range lock on `IX_fc_preopen_checks_plate` makes the new check either visible (consume sees it as latest, not consumable → uncovered) or inserted after (the old pass is consumed). Never a deadlock: create locks counter → check, consume locks check only.
  - **The same ref twice** (a client timeout and re-tap): it is idempotent.
  - **Lapse racing a consume:** the final state is either CONSUMED or LAPSED, never both, with a single matching event.
  - **Workshop send double-click:** the claim bumps the version, so the second call returns `CONFLICT` before `checkInWorkshopJob` is called a second time.
- [ ] **Step 2: Run.** Expected: PASS. If a case fails, fix the service in its own `fix(preopen): …` commit.
- [ ] **Step 3: Commit**
```bash
git add src/server/preopen/concurrency.test.ts
git commit -m "test(preopen): create, QC, consume, lapse and workshop races"
```

---

### Task 5.3: Security review

- [ ] **Step 1.** Run the `security-review` skill on the full branch diff (`git diff main...HEAD`), then the `everything-claude-code:security-reviewer` agent. Check at least:
  - **Authorization.**
    - Every staff route goes through `preopenRoute`.
    - The sensitive actions (`preopen:qc-sign`, `preopen:override`) are denied by default under v2.
    - `legacyRoles` are derived from the grants.
    - Mobile routes are creator-scoped where they touch vouchers.
    - The status hint endpoint does not leak checks to non-bookers.
  - **IDOR.** An action id from another check gives 404. `[id]` is UUID-validated. The PDF URL is bound to its check id (`isQcPdfUrl`).
  - **Private file.** `preopen-qc` is refused by `/uploads/*` and `/api/media/*` in every case and encoding. It is never in SharePoint. The DB CHECK pins the prefix.
  - **Injection.** Every SQL value is parameterised. CHECK lists and identifiers come only from constants.
  - **XSS.** Labels, notes and reasons are rendered as text. Every PDF string passes through `safeLine`.
  - **Override audit.** It is written before the booking; failure returns 503 with nothing booked. The reason is 10–500 characters after trimming. The phone can never override.
  - **Rate limits** (`preopen-write:`, `preopen-status:`), and CSRF via `assertSameOrigin` on every write.
  - **Error bodies** contain no stack traces or SQL.
- [ ] **Step 2.** Fix every CRITICAL and HIGH finding (one `fix(preopen): …` commit each, with explicit pathspecs). Record MEDIUM decisions in `docs/ops/preopen-qc-rollout.md` §5.
- [ ] **Step 3.** Re-run `npm test`.

---

### Task 5.4: Correctness review

- [ ] **Step 1.** Run the `code-review` skill at level `high` on the branch diff, plus a focused manual pass against the spec. Check that:
  - **E1 (consumption).** Every handover point consumes. Add job does not. `CHECK_IN` lapses. The defence-in-depth `usedSincePass` covers a failed consume. A client-supplied `preOpenJobId` / `bookingId` is only honoured after `verifyHandoverJob` (same plate, rental job), so it cannot be used to re-open a consumed check for a different job.
  - **E2.** The default is `warn`, and an unknown stored value reads as `warn`.
  - **E3.** The CHECKLIST role is used. `CK_vc_role` is unchanged. CCE checklist behaviour is unchanged.
  - **E4.** The web has no Stage 1 edit path.
  - **E6.** The replacement assign, the fleet replacements route and the detailing PATCH have no pre-open guard (grep `guardPreOpen`).
  - **Lock order** matches HARD RULE 9. No pre-open row lock is held across `checkInWorkshopJob`, `assignVendor` or `patchVehicleAvailability`.
  - **Baseline.** Stability holds (open question 9), and pre-open marks are never billed (D).
  - **Status writes.** No direct status writes and no `changeVehicleStatus` calls from `src/server/preopen/**` (grep).
  - **Size.** Functions are ≤ 50 lines and files ≤ 400.
- [ ] **Step 2.** Fix the CRITICAL and HIGH findings in separate commits, and list the rest in the runbook §5.

---

### Task 5.5: Design gates and build

- [ ] **Step 1.** `npx vitest run tests/design/dark-mode-guards.test.ts tests/design/color-contrast.test.ts`. Expected: PASS. Fix offenders: `text-ink`, `bg-surface-raised`, status tokens, `bg-inverse text-on-inverse`.
- [ ] **Step 2.** `npx react-doctor`. The score must be **100**. Fix regressions; do not add new `doctor.config.json` ignores. The inline disable comments copied from `vehicle-checks/page.tsx` are the only allowed suppressions.
- [ ] **Step 3.** `npm run lint && npx tsc --noEmit && npm test`.
- [ ] **Step 4.** Build in **this worktree** only, with its own `node_modules`. Never build in the shared checkout while PM2 serves 4010 (CLAUDE.md). Run `npm run build`. It must pass with both flags off and with `NEXT_PUBLIC_PREOPEN_QC_ENABLED=true`.
- [ ] **Step 5 (only on the user's go-ahead; open question 16).** Take Playwright screenshots of `/pre-open` (Prep, QC, drawer) at 320, 768, 1024 and 1440 widths, in light and dark. Starting `next dev` reads `.env` and can reach the database through auth or layout code, so:
  - ask first; without a yes, skip this step and say so in the M5 report;
  - with a yes, run `next dev` from this worktree on a spare port (never PM2's 4010), with every DB env var overridden to an unreachable host so any stray query fails fast instead of reaching a real server: `DB_SERVER=127.0.0.1 DB_PORT=1 PLATFORM_SERVER=127.0.0.1 PLATFORM_PORT=1` (the two prefixes in `src/lib/db.ts` `buildConfig`) and `DATABASE_URL` pointed at `127.0.0.1:1` (Prisma, `prisma.config.ts`);
  - mock every `/api/**` call with `page.route`;
  - store the shots under `test-results/preopen-visual/` (not committed) and check there is no horizontal scroll at 320.
- [ ] **Step 6: Commit** any fixes with explicit pathspecs, using `fix(preopen): design gates`.

---

### Task 5.6: E2E spec (written now; run only on the user's go-ahead)

**Files:**
- Create: `e2e/playwright.preopen.config.ts` (copy `e2e/playwright.condition.config.ts`; port `E2E_PREOPEN_PORT ?? 4022`; opt-in `E2E_PREOPEN=1`; flags `PREOPEN_QC_ENABLED`, `VEHICLE_CONDITION_ENABLED` and the `NEXT_PUBLIC_*` twins on; mailer off)
- Create: `e2e/preopen.setup.ts`, `e2e/preopen.teardown.ts`, `e2e/preopen.state.ts`
- Create: `e2e/preopen.spec.ts`

- [ ] **Step 1: Write the spec.** The flow:
  1. A mobile user creates a **Pre-Open Check** for the test plate.
  2. Fill the tyres, including one tyre with DOT `0119` (an age flag) and FL tread `1.2` (the legal flag); one kit item MISSING; warning lights ON with a detail; a NEW door scratch with a photo; all 8 walk-around shots.
  3. Sign, then Issue. A check `POC-…` appears in `/pre-open?tab=prep` with derived actions (panel, two tyres, kit, warning lights).
  4. CCE: mark actions Done (with notes), waive one as a manager, and send the bodywork action to the workshop.
  5. The check moves to READY_FOR_QC.
  6. QC Lead: verify all, then Ready for Delivery. The QC Log PDF opens.
  7. Confirm Available.
  8. **Warn mode:** check-out of a *different* plate with no check → it proceeds and the alert shows.
  9. Switch to **block** in Settings. A check-out with no check → 409 dialog → manager override with a reason → booked; the OVERRIDE event is in history.
  10. The test plate's check-out consumes the check, and a second check-out of the same plate is blocked.
  11. The open leg on the test plate shows the door scratch as "Recorded at pre-open check" (PRE_EXISTING).
  12. Rental check-in of a passed-but-unused plate lapses its check.
  13. Private file checks from §6 of the runbook.

  Teardown purges everything the run created, mirroring `e2e/db/conditionCleanup.ts` / `conditionFixtures.ts`. Delete in FK order: `fc_preopen_events` → `fc_preopen_actions` → `fc_preopen_checks` **before** the condition photos, marks, conditions and vouchers (the new FKs on `voucher_id` and `condition_id` otherwise make the existing condition cleanup fail). Also delete the workshop job, the rental events and the settings row (`preopen.enforcement` back to its prior value) the run created.

  `e2e/preopen.*.ts` modules must open no DB connection at import time (connect inside the setup/teardown functions only), so `--list` below stays connection-free.
- [ ] **Step 2: Do not run it.**
  - The setup creates users on the dev DB and needs the pre-open schema applied there, which is the user's step.
  - Verify only with `npx tsc --noEmit`, and `npx playwright test -c e2e/playwright.preopen.config.ts --list` (lists the tests without executing setup).
  - Hand off with the exact command the user runs once the dev schema is applied: `E2E_PREOPEN=1 node_modules/.bin/playwright test -c e2e/playwright.preopen.config.ts`.
- [ ] **Step 3: Commit**
```bash
git add e2e/playwright.preopen.config.ts e2e/preopen.setup.ts e2e/preopen.teardown.ts e2e/preopen.state.ts e2e/preopen.spec.ts
git commit -m "test(preopen): end-to-end spec (opt-in, dev DB)"
```

---

### Task 5.7: Rollout runbook and role docs

**Files:**
- Create: `docs/ops/preopen-qc-rollout.md`
- Modify: `docs/access-control-redesign.md` ("## Roles (GBCR target model)" table: add `qc_lead`, QC Lead, signs pre-open QC)

- [ ] **Step 1: Write the runbook**, mirroring the sections of `docs/ops/damage-billing-rollout.md`:
  1. **What ships:**
     - mobile Stage 1 (template, tyre grid, required walk-around, sign gate, action-item photos);
     - `/pre-open` Prep / QC / All;
     - the workshop dispatch;
     - Pending QC / Available suggestion;
     - QC sign-off and the QC Log PDF;
     - the delivery guard (warn / block) at six points;
     - consumption and lapse;
     - the open-leg baseline;
     - history rows;
     - Settings → Pre-Open QC.
  2. **Prerequisites:**
     - the vehicle condition engine migrated, with `VEHICLE_CONDITION_ENABLED` on;
     - `fc_app_settings` present (`scripts/add-vendor-portal.ts`);
     - `PRIVATE_UPLOADS_ROOT` set;
     - accident management live, if its hold is also wanted.
  3. **Environments:**
     - The table of steps per dev / UAT / PROD, all *pending*. Each migration needs explicit sign-off per environment (AGENTS.md → Migrations).
     - **Migration (dev / UAT):** `npx tsx scripts/add-preopen-qc.ts` (dry run), then `--apply`. List the tables and indexes it creates; nothing is altered or dropped.
     - **Migration (PROD):** `--print-tsql > preopen-qc.sql`, then SSMS.
     - **Permission seed:** `npx tsx scripts/seed-preopen-qc-permissions.ts`, then `--apply --no-flip`. Include the grant table from spec §9; module VIEW **is** granted here.
     - **Role:** assign `qc_lead` to Rick and Lucia in Settings → Users. First check `SELECT * FROM fc_custom_roles WHERE role_key = 'qc_lead'` returns nothing (a duplicate would list twice).
     - **Environment table:**
       - `PREOPEN_QC_ENABLED` / `NEXT_PUBLIC_PREOPEN_QC_ENABLED` (rebuild, not just restart; UAT reads `.env`);
       - `PRIVATE_UPLOADS_ROOT` (`preopen-qc/<checkId>/`).
     - **Settings:** `preopen.enforcement` starts as **warn** (E2). Switch it to **block** only after every fleet vehicle about to go out has a QC-passed check. Also `preopen.tyre_max_age_years` (5) and `preopen.tread_replace_mm` (3.0); the legal 1.6 mm is fixed.
     - **Order:** prerequisites → migration → seed → role assignment → env flags → **rebuild** → smoke test (warn) → a few days in warn → switch to block.
  4. **Flag off:**
     - every `/api/pre-open/**` route and the settings API return 404;
     - no nav item, no template in the picker, no guard (no reads), no baseline change, no history rows;
     - walk-around semantics revert to the damage-billing flag;
     - private files stay refused either way.
  5. **Behaviour worth knowing:**
     - one sign-off equals one handover;
     - Add job warns or blocks but does not consume;
     - Delivered consumes on an Open Rental or Open-Close pair only;
     - replacement assigns are not guarded (E6);
     - a failed consume is logged as `CONSUME_FAILED`, and the guard still treats the pass as used after any later rental event;
     - two handovers that race past the guard: the second is recorded as `CONSUME_FAILED` ("not covered");
     - one Open Rental job recorded at two points (web/mobile check-out and Delivered) consumes once (`job:<id>`); the second point reads it as the same handover (open question 12);
     - an overridden hand-out consumes the plate's open check with kind OVERRIDE (open question 13);
     - if the accident override audit commits and the pre-open audit then fails, nothing is booked but an accident `BOOKING_OVERRIDE` event remains (an attempt, not a booking);
     - QC pass suggests Available, which clears replacement cover when confirmed;
     - a signed voucher whose check was not created shows under "Not yet logged" with **Log it**;
     - the open questions from `00-index.md` that are still open, and MEDIUM review decisions.
  6. **Private file checks:** the curl matrix for `/uploads/preopen-qc/…` (cased and encoded), `/api/media/preopen-qc/…` and `/api/pre-open/<id>/pdf` (401 / 403), plus the on-disk location.
  7. **Smoke test:** a condensed version of the E2E flow in Task 5.6, in warn mode first.
  8. **Rollback:**
     - flags off and rebuild; tables, events and PDFs stay (the PDFs are the QC record, do not delete them);
     - setting `preopen.enforcement` back to `warn` is the soft rollback with no rebuild;
     - roles and grants can stay.
- [ ] **Step 2: Commit**
```bash
git add docs/ops/preopen-qc-rollout.md docs/access-control-redesign.md
git commit -m "docs(preopen): rollout runbook and qc_lead role"
```

---

**M5 exit (branch ready for the user's review):**
- All green: lint, tsc, test, dark-mode guard, react-doctor 100, build.
- The runbook is committed.
- The E2E spec is written and listed but not executed.
- **No push.** Report to the user: the commit list, the open questions still unresolved, and the exact migration, seed and E2E commands for them to run.
