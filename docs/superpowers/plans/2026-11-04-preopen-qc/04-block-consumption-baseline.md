# M4 — Delivery block, consumption, lapse, baseline carry, history

Read first:
- the spec, §7–§8 and decisions E1, E2 and E6
- `00-index.md` (HARD RULES and open questions 1–3 and 9)
- the accident hold, which is the template for everything here:
  - `src/lib/accidents/bookingHold.ts`
  - `src/server/accidents/bookingHold.ts` (`guardBooking`, `guardMobileBooking`, `recordBookingOverride`, `holdResponseExtra`)
  - `src/lib/accidents/holdClient.ts`
  - `src/components/accidents/hold/*`
  - `src/components/mobile/AccidentHoldBlockedCard.tsx`
- the tests to mirror:
  - `src/server/accidents/bookingHold.test.ts`
  - `src/app/api/rentals/accidentHold.test.ts`
  - `src/app/api/mobile/rentals/accidentHold.test.ts`
  - `src/app/api/detailing/route.accidentHold.test.ts`
- the baseline code: `src/server/vehicleCondition/api.ts` (`baselineFor`), `store.read.ts` (`findBaseline`), `store.write.ts` (`withCarriedBaseline`) and `store.carry.ts`

**Guard contract** (each item is a regression test somewhere in this milestone):
- **Flag off:** `PREOPEN_CLEAR` is returned **before** any pool call, schema probe or settings read. No response keys are added, and the override field in the body is ignored.
- **Schema absent:** CLEAR.
- **No plate** (a blank or non-rental lane): CLEAR.
- **Reads** go through `getReadPool()` only, so `getPool()` recordset orders in existing tests (`HAPPY` in `route.accidentHold.test.ts`) are untouched.
- **Settings:** `preopen.enforcement` is read only after the state is found not valid.
- **Ordering in every route:**
  1. accident guard
  2. pre-open guard
  3. accident override audit
  4. pre-open override audit (503 on failure, nothing booked)
  5. the booking write
  6. pre-open consume (or warn event)
  7. the response
- **One signature, one plate.** Unlike `guardBooking(user, plates[], override)`, every handover point hands out exactly one own vehicle, so the pre-open API takes a **single plate** everywhere:
  - `guardPreOpen(user, plate: string | null, rawOverride: unknown, opts?: { jobId?: string | null })`
  - `guardMobilePreOpen(plate: string | null, opts?: { jobId?: string | null })`

  Do not mix array and scalar forms between tasks.
- **Job-keyed handover** (open question 12). When the handover belongs to a Command Center job, the route passes `jobId`. The guard honours it only after `verifyHandoverJob(jobId, plate)` (new `src/server/preopen/handoverJob.ts`, read pool, Task 4.2) confirms that `fc_detailing_jobs.id = @jobId` exists, that its normalised `vehicle_number` equals the plate, and that it is a rental job (`isOpenRentalDetailingJob`). An unverified `jobId` is ignored (never trusted from the client). With a verified job:
  - the consume ref is `job:<jobId>`;
  - a latest check that is CONSUMED with `consumed_ref = 'job:<jobId>'` classifies as `SAME_HANDOVER`, which is clear for this request only;
  - `usedSincePass` ignores rental events whose `booking_id = @jobId`.

  Sources of `jobId`: mobile check-out → `data.bookingId` (the phone sends `presetJobId` there); Delivered → the route's `[id]`; web check-out → a new optional body field `preOpenJobId`, sent by `CheckOutModal` only when the browser flag is on (Task 4.11). Exchange and Add job have no job key.
- **Consume refs** when no job is verified: `event:<eventId>` (check-out), `exchange:<exchangeRef>` (exchange).

---

### Task 4.1: Guard rules and the delivery-plate helper (pure)

**Files:**
- Create: `src/lib/preopen/guard.ts`
- Create: `src/lib/preopen/deliveryPlate.ts`
- Test: `src/lib/preopen/guard.test.ts`
- Test: `src/lib/preopen/deliveryPlate.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - **`classifyPreopen(plate, latest, handoverRef?: string | null)`** returns `{ plate, kind, checkId, ref, status }`, where `kind` is:
    - `'MISSING'` when there is no row;
    - `'VALID'` for QC_PASSED with `consumedAt` and `lapsedAt` null and `usedSincePass` false;
    - `'SAME_HANDOVER'` for CONSUMED with `consumedRef === handoverRef` (a non-null `job:<id>`); this counts as clear;
    - `'USED'` for any other CONSUMED, or QC_PASSED but `usedSincePass` (defence in depth, open question 1);
    - `'LAPSED'`;
    - `'NOT_PASSED'` for any other status.
  - `isPreopenClear(kind)` is true for VALID and SAME_HANDOVER only.
  - **`preopenOverrideSchema`:** `z.strictObject({ reason })` with trim and 10–500 characters. A reason that is under 10 characters after trimming is rejected with "Give a reason of at least 10 characters".
  - **`preopenHeadline(state)`:**
    - "SBA1234A has no pre-open check"
    - "SBA1234A pre-open POC-2026-00012 is In prep — not QC-passed"
    - "SBA1234A pre-open was already used for a handover"
  - **`parsePreopenConflict(409, { code:'PREOPEN_REQUIRED', … })`** returns `{ state, canOverride, message }`, and null for any other status or code.
  - **`openRentalDeliveryPlate(timeSlot, fields)`:**
    - OPEN_RENTAL → `fields.vehicleNumber`;
    - RETURNS without a replacement → `fields.vehicleNumber`;
    - RETURNS with a replacement → **null**. In `dispatchedJobPlates` (`src/lib/accidents/dispatchPlates.ts`) a RETURNS job with a replacement reads as a **Close** Rental: the own vehicle is coming back in, and the only car going out is the replacement, which E6 does not guard;
    - CLOSE_RENTAL and SAFEKEEPING → null;
    - a servicing slot `'0930'` → null.

    This is exactly the `own` half of `dispatchedJobPlates`, never the replacement half. Implement it by sharing the lane rule (extract the `opensRental` predicate from `dispatchPlates.ts` into an exported `opensRentalLane(timeSlot, fields)`, behaviour-neutral, with its existing test unchanged) rather than re-deriving it.
- [ ] **Step 2: Run** `npx vitest run src/lib/preopen/guard.test.ts src/lib/preopen/deliveryPlate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** These are pure modules; the lane constants come from `src/lib/rentalState.ts`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/preopen/guard.ts src/lib/preopen/guard.test.ts src/lib/preopen/deliveryPlate.ts src/lib/preopen/deliveryPlate.test.ts src/lib/accidents/dispatchPlates.ts
git commit -m "feat(preopen): delivery guard rules and delivery-plate helper"
```

---

### Task 4.2: Server guard, override audit and warn event

**Files:**
- Create: `src/server/preopen/guard.ts`
- Test: `src/server/preopen/guard.test.ts`

- [ ] **Step 1: Write the failing test.** Copy the mocks from `src/server/accidents/bookingHold.test.ts`: `@/lib/db`, `./schema`, `./events`, `./txn`, `@/server/accessControl`, `@/lib/auth`, `@/server/appSettings`. Cases:
  - **Off and clear paths:**
    - flag off → CLEAR, no reads, override ignored, `getEnumSetting` not called;
    - schema missing → CLEAR with no state query;
    - a blank or null plate → CLEAR.
  - **State query:**
    - The plate is normalised (`normalizeVehiclePlate`, then `normalizePlate`).
    - The SQL takes the **latest** check by `submitted_at DESC`.
    - `usedSincePass` is computed with `EXISTS` over `rental_events re LEFT JOIN vehicles v ON v.id = re.asset_id` where:
      - the plate matches on **either** side, because `rental_events.asset_id` holds the vehicle id on today's writers but the plate on older rows (see `getRentalEventsForVehicle` in `src/server/rentalEvents.ts`): `UPPER(REPLACE(REPLACE(COALESCE(v.vehicle_number, re.asset_id),' ',''),'-','')) = @plate`;
      - `re.event_type IN ('CHECK_OUT','EXCHANGE_OUT','CHECK_IN')` (TEST_DRIVE and PICKUP are not handovers);
      - `re.created_at > p.qc_signed_at`;
      - with a verified job, `(re.booking_id IS NULL OR re.booking_id <> @jobId)`.

      Timestamps are SGT `GETDATE()` on both sides. Note this in a comment.
    - A VALID or SAME_HANDOVER state returns `{ ok:true, state, mode:null, override:null }` without reading the settings.
  - **`verifyHandoverJob(jobId, plate)`** (`src/server/preopen/handoverJob.ts`, own test file): read pool, parameterised; returns the job id only when the row exists, the plate matches after normalising both sides, and `isOpenRentalDetailingJob` holds; otherwise null. A null or blank `jobId` returns null with no query.
  - **Warn mode:** not valid → `{ ok:true, state, mode:'warn', override:null }`.
  - **Block mode:**
    - no override → `{ ok:false }` with a 409 body `{ success:false, error, code:'PREOPEN_REQUIRED', plate, checkId, ref, status, kind, canOverride }`;
    - an override from a user without `preopen:override` → 403 `OVERRIDE_DENIED`;
    - a short reason → 400 `INVALID_OVERRIDE`;
    - a valid override → `{ ok:true, override:{ reason } }`.
  - **`guardMobilePreOpen(plate)`:** warn passes; block → 409 with `canOverride:false` and the message "Ask the office to finish the pre-open QC for <plate> before handing it over."
  - **`recordPreOpenOverride(guard, user, { where, ref })`:**
    - writes OVERRIDE in `inPreopenTransaction` with `checkId` = the state's `checkId` (may be null), `from` = status or MISSING, `to` = `[where, ref, plate].join(' · ')`, `note` = `${reason} (by ${email})`;
    - returns null on success, and 503 `{ code:'OVERRIDE_AUDIT_FAILED', error:'The override could not be recorded, so nothing was booked. Try again.' }` on failure;
    - returns null without writing when `guard.override` is null.
  - **`recordPreOpenWarning(guard, actor, ctx)`:** writes a WARN event when `mode === 'warn'`. It is best-effort and never throws (logs `[preopen]`).
  - **`preOpenResponseExtra(guard)`:** `{}` unless `mode === 'warn'`, in which case `{ preOpenWarning: state }`.
  - **`guard.handoverRef`:** the guard result carries the consume ref the route must use: `job:<id>` for a verified job, else null (the route then builds `event:` / `exchange:`).
- [ ] **Step 2: Run** `npx vitest run src/server/preopen/guard.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** by mirroring `src/server/accidents/bookingHold.ts` (`mayOverrideHold`, which maps `AuthError` to false; `blockedResponse`; `failure`). Use `legacyRolesFor('preopen:override')` from `src/lib/preopen/permissions.ts`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/guard.ts src/server/preopen/guard.test.ts src/server/preopen/handoverJob.ts src/server/preopen/handoverJob.test.ts
git commit -m "feat(preopen): server delivery guard with warn/block and audited override"
```

---

### Task 4.3: Consume and lapse

**Files:**
- Create: `src/server/preopen/consume.ts`
- Test: `src/server/preopen/consume.test.ts`

- [ ] **Step 1: Write the failing test.**
  - **`consumePreOpen({ plate, kind: 'RENTAL_CHECK_OUT'|'EXCHANGE'|'DELIVERED'|'OVERRIDE', ref, actor })`:**
    - flag off or schema absent → `{ consumed:false }` with no write;
    - otherwise, in `inPreopenTransaction`:
      1. select the latest check for the plate (`TOP 1 … ORDER BY submitted_at DESC`) `WITH (UPDLOCK, HOLDLOCK)`, which range-locks the plate on `IX_fc_preopen_checks_plate` so a concurrent create for the same plate waits;
      2. if it is consumable (`isConsumable`): `UPDATE … SET status='CONSUMED', consumed_by_kind, consumed_ref (≤100), consumed_at=GETDATE(), updated_at=GETDATE() WHERE id=@id AND status='QC_PASSED' AND consumed_at IS NULL`, and require `@@ROWCOUNT = 1`;
      3. record a CONSUMED event.
    - **`kind:'OVERRIDE'`** (open question 13): also consumes a latest check in SUBMITTED, IN_PREP, READY_FOR_QC or QC_FAILED (`WHERE status IN (…) AND consumed_at IS NULL AND lapsed_at IS NULL`), with event CONSUMED, `from` = the old status. MISSING, LAPSED or already CONSUMED → no-op.
    - **Idempotent:** if the latest is already CONSUMED with the same `consumed_ref`, it is a no-op `{ consumed:false, already:true }`.
    - **Uncovered handover:** if the latest is CONSUMED by a **different** ref (two handovers raced past the guard), or is not consumable for a non-OVERRIDE kind while the guard had said VALID, it records a `CONSUME_FAILED` event with `note = 'handover <ref> not covered: already consumed by <consumed_ref>'` (same transaction) and returns `{ consumed:false, uncovered:true }`. The second handover is therefore always visible in the audit trail.
    - **Never throws:** on error it logs, then best-effort writes a `CONSUME_FAILED` event (autocommit, its own try/catch), and returns `{ consumed:false, error:true }`.
  - **`lapsePreOpen({ plate, ref, actor })`:** QC_PASSED and unconsumed → LAPSED with `lapsed_at` and a LAPSED event (`note = ref`); otherwise a no-op. It never throws.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/consume.ts src/server/preopen/consume.test.ts
git commit -m "feat(preopen): idempotent consumption and lapse"
```

---

### Task 4.4: Wire web Open Rentals check-out and exchange

**Files:**
- Modify: `src/app/api/rentals/check-out/route.ts`
- Modify: `src/app/api/rentals/exchange/route.ts`
- Test: `src/app/api/rentals/preOpen.test.ts` (create; same harness as `accidentHold.test.ts`, wrapping the real guard with spies)

- [ ] **Step 1: Write the failing test.**
  - **Flag off:**
    - the exact body is `{ success:true, data:{ eventId:41 } }` (check-out);
    - `getReadPool` is not called for pre-open;
    - `consumePreOpen` is still invoked but returns immediately (or is not called; assert there are no pool calls either way).
  - **Flag-off status:** check-out stays **201** with `{ success:true, data:{ eventId:41 } }` (`voucherRef` undefined is dropped by JSON); exchange stays 201 with `{ exchangeRef, voucherRef }`. A `preOpenJobId` or `preOpenOverride` key in the body is ignored.
  - **Check-out:**
    - `guardPreOpen` is called with `(USER, 'SBB2B', body.preOpenOverride, { jobId: body.preOpenJobId ?? null })` (`preOpenJobId`: `z.string().trim().min(1).max(100).optional()`, parsed only when the flag is on);
    - block → 409 with no `recordRentalEvent` and no `changeVehicleStatus`;
    - override → `recordPreOpenOverride` (`where:'Rental check-out'`, the same `ref` as the accident audit) is called before `recordRentalEvent` (`invocationCallOrder`), and 503 → nothing written;
    - success → `consumePreOpen({ plate, kind:'RENTAL_CHECK_OUT', ref: guard.handoverRef ?? `event:${eventId}` })`;
    - success after an override → `consumePreOpen({ …, kind:'OVERRIDE' })` instead;
    - a verified job whose check is already CONSUMED by `job:<id>` (SAME_HANDOVER) → no 409, no new consume;
    - warn → the body carries `preOpenWarning` and `recordPreOpenWarning` is called.
  - **Exchange:**
    - guards the **incoming** plate only (no job key);
    - the consume `ref` is `exchange:${json.data.exchangeRef}`, with `kind:'EXCHANGE'` (or `'OVERRIDE'` after an override).
  - **Both guards block:** the accident 409 comes first; a retry with `accidentHoldOverride` then hits the pre-open 409.
  - **Existing tests:** `src/app/api/rentals/accidentHold.test.ts` still passes unchanged.
- [ ] **Step 2: Run** `npx vitest run src/app/api/rentals`. Expected: FAIL.
- [ ] **Step 3: Implement.** Destructure `preOpenOverride` from the body the same way as `accidentHoldOverride`. Keep each route handler under 50 lines by extracting a local `afterBooking` helper if needed.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/app/api/rentals/check-out/route.ts src/app/api/rentals/exchange/route.ts src/app/api/rentals/preOpen.test.ts
git commit -m "feat(preopen): guard and consume on web check-out and exchange"
```

---

### Task 4.5: Wire mobile hand-out and exchange

**Files:**
- Modify: `src/app/api/mobile/rentals/check-out/route.ts`
- Modify: `src/app/api/mobile/rentals/exchange/route.ts`
- Test: `src/app/api/mobile/rentals/preOpen.test.ts` (create)

- [ ] **Step 1: Write the failing test.**
  - Check-out: `guardMobilePreOpen(data.vehicleNumber, { jobId: data.bookingId ?? null })` (the phone sends the Command Center job id as `bookingId` from `/m/rentals?jobId=`). Exchange: `guardMobilePreOpen(data.incomingVehicle)`. No override on the phone.
  - Block → 409 with `canOverride:false` and no event.
  - **Warn:** `preOpenWarning` goes **inside `data`**, because `mobileApi.post` returns `json.data` only. Check-out stays HTTP **200**; exchange stays **201**.
  - Consume kinds: `RENTAL_CHECK_OUT` with `ref = guard.handoverRef ?? `event:${eventId}``; `EXCHANGE` with `ref = `exchange:${exchangeRef}``.
  - **Same job twice:** a mobile check-out for job J after Delivered on J consumed the check (`job:J`) is clear (SAME_HANDOVER), not blocked.
  - These routes are online-only today (`mobileApi.post`, not queued), so a 409 cannot be replayed into a permanent offline failure. Assert in the RentalForm test that the submit still does not enqueue.
  - Flag off: the exact bodies are unchanged. `src/app/api/mobile/rentals/accidentHold.test.ts` still passes.
- [ ] **Step 2: Run** `npx vitest run src/app/api/mobile/rentals`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/app/api/mobile/rentals/check-out/route.ts src/app/api/mobile/rentals/exchange/route.ts src/app/api/mobile/rentals/preOpen.test.ts
git commit -m "feat(preopen): guard and consume on mobile hand-out and exchange"
```

---

### Task 4.6: Wire Command Center Add job (guard only)

**Files:**
- Modify: `src/app/api/detailing/route.ts` (POST only, at about line 1192. Destructure `preOpenOverride` next to `accidentHoldOverride`. Guard `openRentalDeliveryPlate(timeSlot, fields)` right after `guardBooking` at about line 1295. Write `recordPreOpenOverride(…, { where:'Command Center job', ref:id })` right after `recordBookingOverride` at about line 1373. **PATCH is untouched (E6).**)
- Test: `src/app/api/detailing/route.preOpen.test.ts` (create; reuse `recordingPool` and the `HAPPY` recordsets from `route.accidentHold.test.ts`)

- [ ] **Step 1: Write the failing test.**
  - **Flag off:** `Object.keys(body)` is `['success','data']`, and there is no `fc_preopen_checks` query.
  - **OPEN_RENTAL:** guards `'SBA1234X'`.
  - **RETURNS with a replacement:** guard called with a null plate → CLEAR (the replacement is not guarded, E6).
  - **Servicing `'0930'`:** guard called with a null plate → CLEAR.
  - **Block:** no `INSERT INTO fc_detailing_jobs`.
  - **Override:** the audit `ref` equals `body.data.id`; 503 → no INSERT.
  - **No consumption** on Add job (E1: creating a job is not a handover).
  - `route.accidentHold.test.ts` and `route.test.ts` are still green.
- [ ] **Step 2: Run** `npx vitest run src/app/api/detailing`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/app/api/detailing/route.ts src/app/api/detailing/route.preOpen.test.ts
git commit -m "feat(preopen): guard Command Center Add job for rental deliveries"
```

---

### Task 4.7: Wire mobile detailing Delivered

**Files:**
- Modify: `src/app/api/mobile/assignments/[id]/delivered/route.ts`
- Test: `src/app/api/mobile/assignments/[id]/delivered/route.test.ts` (create; no test exists today)

- [ ] **Step 0 (read first).** Confirm which plate an Open Rental pair and an Open-Close pair hand over. Read `src/lib/openRental.ts`, `src/app/(dashboard)/command-center/_lib/workshopScopes.ts` and `scope-completed/route.ts` (about line 115). If it is not `fc_detailing_jobs.vehicle_number`, stop and report (open question 3).
- [ ] **Step 1: Write the failing test.**
  - **SELECT:** extend it to `workshop_scopes, vehicle_number, time_slot, job_scope`.
  - **Which pairs are guarded:**
    - a non-rental pair is not guarded (no pre-open read);
    - `isOpenRentalScopePair` and `isOpenCloseRentalScopePair` pairs **are** guarded, with `guardMobilePreOpen(job.vehicle_number, { jobId: id })`. Test `isOpenCloseRentalScopePair` **first** (see the comment in `src/lib/openRental.ts`); a pure Close Rental pair is not guarded.
  - **Order:**
    - An already-delivered re-tap returns `{ delivered:true }` with **no guard call**: the guard sits after both early returns.
    - Block → 409 with no `UPDATE fc_detailing_jobs`.
    - Success → `consumePreOpen({ kind:'DELIVERED', ref: guard.handoverRef ?? `job:${id}` })` after the UPDATE.
    - A check already consumed by `job:<id>` (for example by the mobile check-out of the same job) is SAME_HANDOVER → no 409.
    - A concurrent double-tap that passes both early returns consumes once; the second consume is `already:true` (same ref).
  - **Warn:** `data.preOpenWarning`.
  - **Flag off:** the bodies are identical to today's behaviour. Write those baseline cases **first** and see them pass against the unmodified route, then add the pre-open cases.
- [ ] **Step 2: Run.** Expected: the new cases FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/api/mobile/assignments/[id]/delivered/route.ts" "src/app/api/mobile/assignments/[id]/delivered/route.test.ts"
git commit -m "feat(preopen): guard and consume on Open Rental Delivered"
```

---

### Task 4.8: Lapse on rental check-in

**Files:**
- Modify: `src/app/api/rentals/check-in/route.ts` (after `recordRentalEvent`, beside `finalizeOpenRentalClose`)
- Modify: `src/app/api/mobile/rentals/check-in/route.ts`
- Test: `src/app/api/rentals/preOpenLapse.test.ts` (create; covers both routes)

- [ ] **Step 1: Write the failing test.**
  - After a successful CHECK_IN, `lapsePreOpen({ plate: data.vehicleNumber, ref: `event:${eventId}` })` is called, after `recordRentalEvent` and before `finalizeOpenRentalClose` (which is unchanged).
  - The response body and status are unchanged (web 201 `{ eventId, voucherRef }`; mobile 200 `{ eventId }`); the lapse adds no key.
  - A rejected lapse is logged and the response is unchanged.
  - Flag off: no pre-open pool call.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/app/api/rentals/check-in/route.ts src/app/api/mobile/rentals/check-in/route.ts src/app/api/rentals/preOpenLapse.test.ts
git commit -m "feat(preopen): lapse unconsumed QC passes on rental check-in"
```

---

### Task 4.9: Status hint endpoint and client helpers

**Files:**
- Create: `src/server/bookingAccess.ts`. Move the private `mayBookVehicles(roles)` out of `src/app/api/accidents/hold/route.ts` verbatim, then import it back there. This is a behaviour-neutral move.
- Modify: `src/app/api/accidents/hold/route.ts` (import only)
- Create: `src/app/api/pre-open/status/route.ts` (GET `?plate=`)
- Create: `src/lib/preopen/holdClient.ts` (`PreOpenRequiredError`, `throwIfPreOpenRequired(res, body)`, `preOpenOverrideFields(reason)` returning `{ preOpenOverride: { reason } }` or `{}`, `mobilePreOpenBlock(err)`)
- Test: `src/app/api/pre-open/status/route.test.ts`
- Test: `src/lib/preopen/holdClient.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - **Status route:**
    - flag or schema off → 404;
    - 403 unless `mayBookVehicles` or pre-open view;
    - `checkRateLimit('preopen-status:'+userId, { max:120, windowMs:60_000 })`;
    - `parseVehiclePlate` (`src/lib/vehiclePlate.ts`);
    - returns `{ success, data: PreopenState & { mode } }`.
  - **Client helpers:** mirror `src/lib/accidents/holdClient.test.ts`.
  - **Accident hold route:** the existing tests still pass.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run src/app/api/accidents src/app/api/pre-open src/lib/preopen`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/bookingAccess.ts src/app/api/accidents/hold/route.ts src/app/api/pre-open/status/route.ts src/app/api/pre-open/status/route.test.ts src/lib/preopen/holdClient.ts src/lib/preopen/holdClient.test.ts
git commit -m "feat(preopen): status hint endpoint and client helpers"
```

---

### Task 4.10: Web alert, override dialog and hooks

**Files:**
- Create: `src/components/preopen/usePreOpenStatus.ts` (react-query key `['preopen-status', plate]`, `staleTime` 30 s, `retry:false`, enabled only with `preopenQcEnabledInBrowserBundle()` and a parseable plate; 403 / 404 → null)
- Create: `src/components/preopen/PreOpenAlert.tsx` (`ErrorInlineAlert` with tone `warning` in warn mode and `danger` in block mode; an "Open check" link to `preopenCheckHref`; renders nothing when VALID)
- Create: `src/components/preopen/usePreOpenOverride.ts`
- Create: `src/components/preopen/PreOpenDialog.tsx` (blocked notice versus `ConfirmDialog variant="warning"`, title "Deliver without QC sign-off?", `confirmLabel="Override and continue"`, `reason.minLength=10`)
- Test: `src/components/preopen/preopen.test.tsx`

- [ ] **Step 1: Write the failing test** by mirroring `src/components/accidents/hold/hold.test.tsx`:
  - the alert tones;
  - the dialog requires a 10+ character reason, then calls retry;
  - the no-permission notice;
  - flag off → the hook never fetches.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** Use dark-mode tokens. **Step 4: Run** the tests, plus the dark-mode guard. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/components/preopen/usePreOpenStatus.ts src/components/preopen/PreOpenAlert.tsx src/components/preopen/usePreOpenOverride.ts src/components/preopen/PreOpenDialog.tsx src/components/preopen/preopen.test.tsx
git commit -m "feat(preopen): web alert, override dialog and hooks"
```

---

### Task 4.11: Wire Open Rentals check-out modal and exchange button

**Files:**
- Modify: `src/app/(dashboard)/open-rentals/_components/CheckOutModal.tsx`
- Modify: `src/app/(dashboard)/open-rentals/_components/ExchangeButton.tsx`
- Test: `src/app/(dashboard)/open-rentals/_components/preOpen.test.tsx` (create)

- [ ] **Step 1: Write the failing test.**
  - **Dual reasons:** the mutation variable becomes `{ accidentReason?: string; preOpenReason?: string }`. The body spreads `holdOverrideFields(v.accidentReason)` and `preOpenOverrideFields(v.preOpenReason)`.
    - An accident 409 → dialog → retry with `{ accidentReason }`.
    - Then a pre-open 409 → dialog → retry with **both** reasons.
  - **Alerts:** `<PreOpenAlert>` renders beside `<AccidentHoldAlert>`.
  - **Warn:** a response carrying `preOpenWarning` shows `toast.warning`.
  - **Job key:** with the browser flag on, `CheckOutModal` receives the Open Rentals job id (thread `job.id` through `checkOutTarget` in `src/app/(dashboard)/open-rentals/page.tsx`) and sends it as `preOpenJobId`. With the flag off, the request body is byte-identical to today (assert the exact payload).
  - **Flag off:** the existing behaviour and tests are unchanged.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run "src/app/(dashboard)/open-rentals"`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/open-rentals/_components/CheckOutModal.tsx" "src/app/(dashboard)/open-rentals/_components/ExchangeButton.tsx" "src/app/(dashboard)/open-rentals/page.tsx" "src/app/(dashboard)/open-rentals/_components/preOpen.test.tsx"
git commit -m "feat(preopen): pre-open alert and override on Open Rentals"
```

---

### Task 4.12: Wire Command Center create-job modal

**Files:**
- Modify: `src/app/(dashboard)/command-center/_components/CreateJobModal.tsx`
- Modify: `src/app/(dashboard)/command-center/_components/create-job/VehicleSection.tsx` (a `preOpenState` prop rendered with `PreOpenAlert`)
- Test: `src/app/(dashboard)/command-center/_components/createJob.preOpen.test.tsx` (create)

- [ ] **Step 1: Write the failing test.**
  - The hint uses `usePreOpenStatus(openRentalDeliveryPlate(form.timeSlot, form))`.
  - Dual-reason retry, as in 4.11.
  - A servicing slot shows no alert and makes no fetch.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/command-center/_components/CreateJobModal.tsx" "src/app/(dashboard)/command-center/_components/create-job/VehicleSection.tsx" "src/app/(dashboard)/command-center/_components/createJob.preOpen.test.tsx"
git commit -m "feat(preopen): pre-open alert and override on Add job"
```

---

### Task 4.13: Mobile blocked card (hand-out and Delivered)

**Files:**
- Create: `src/components/mobile/PreOpenBlockedCard.tsx` (cloned from `AccidentHoldBlockedCard.tsx`: `role="alert"`, title "Pre-open QC not signed off", the server message, then "Do not hand this vehicle out. Call the office before you continue.")
- Modify: `src/app/m/(app)/rentals/_components/RentalForm.tsx` (`mobilePreOpenBlock(err)` → `setPreOpenBlock`; cleared on submit and on a vehicle change; a warn shows an inline notice from `data.preOpenWarning`)
- Modify: `src/app/m/(app)/assignments/detailing/_lib/useVisitMilestones.ts` (`handleDelivered`: on a pre-open 409, set a dedicated `blocked` message instead of the generic `errorText`)
- Modify: `src/app/m/(app)/assignments/detailing/_components/DetailingActionBar.tsx` (`StatusLines`: render `PreOpenBlockedCard` when blocked)
- Test: `src/components/mobile/PreOpenBlockedCard.test.tsx`; extend the RentalForm and useVisitMilestones tests where they exist, otherwise create `src/app/m/(app)/rentals/_components/RentalForm.preOpen.test.tsx`

- [ ] **Step 1: Write the failing tests:** the 409 shows the card on both hand-out and Delivered; a warn (`data.preOpenWarning`) shows an inline notice on both (on Delivered the `{ delivered:true }` success path still runs); the accident-hold card behaviour is unchanged. Use dark-mode tokens in the new card even though `DetailingActionBar` still has legacy `bg-red-50` classes (do not copy them).
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/components/mobile/PreOpenBlockedCard.tsx src/components/mobile/PreOpenBlockedCard.test.tsx "src/app/m/(app)/rentals/_components/RentalForm.tsx" "src/app/m/(app)/assignments/detailing/_lib/useVisitMilestones.ts" "src/app/m/(app)/assignments/detailing/_components/DetailingActionBar.tsx" <touched test files>
git commit -m "feat(preopen): blocked card on mobile hand-out and Delivered"
```

---

### Task 4.14: Baseline lookup for the rental open leg

**Files:**
- Create: `src/server/preopen/baseline.ts` (`findPreopenBaseline({ voucherId, sectionKey, plate })`)
- Modify: `src/server/vehicleCondition/store.read.ts` (export a `conditionBaselineById(conditionId, exec?)` that reuses the existing row and `readMarks(…, { excludeResolved: true })` readers and requires `locked_at IS NOT NULL`)
- Modify: `src/server/vehicleCondition/api.ts` (`baselineFor`: add a branch **before** the CHECK_IN early return)
- Test: `src/server/preopen/baseline.test.ts`; extend `src/server/vehicleCondition/api.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - **When the branch runs.** It applies only when all of these hold:
    - `spec.role === 'CHECK_OUT'` and `spec.vehicle === 'PRIMARY'`;
    - the voucher template category is RENTAL (pass the template, or check `sectionKey === 'open'` together with the existing call site's template);
    - `preopenQcEnabled()` and `hasPreopenQcSchema` are true.

    Otherwise `baselineFor` returns exactly what it returns today: null for CHECK_OUT. Write a regression test with the flag off.
  - **Stability (open question 9).** `findPreopenBaseline` first reads `fc_vehicle_conditions.baseline_condition_id` for `(voucher_id, section_key)`. If it is set, it returns `conditionBaselineById(thatId)` **regardless of the check's current status**, so consumption between autosaves never yields a 400. Only when nothing is stored does it pick the latest check for the plate with status QC_PASSED, `consumed_at IS NULL`, `lapsed_at IS NULL` and `condition_id IS NOT NULL`, then load that condition.
  - **Visibility.** `callerOnJob` and `limitedBaseline` apply unchanged.
  - **SWOP.** A SWOP `replacement-vehicle` (CHECK_OUT / REPLACEMENT) never gets a pre-open baseline (E6).
  - **Both callers.** `baselineFor` is called by the conditions GET (`src/app/api/mobile/voucher-forms/[id]/conditions/route.ts` line 53) **and** the PUT (`[sectionKey]/route.ts` line 69, which stores `baselineConditionId`). Cover both. The GET's `compareWith(baseline, condition)` now runs for the open leg: assert what it returns for a CHECK_OUT, and that the phone still computes a compare only for CHECK_IN (`VehicleConditionCard.tsx` line 96), so no readings delta appears on the open leg.
  - **Downstream readers of `baseline_condition_id`.** The voucher PDF (`pdfConditions.ts`, `pdf.ts` line 811) and the staff drawer (`staffDetail.ts`) will now show the pre-open as the open leg's baseline. Damage billing (`src/server/damageBilling/inputs.ts`) reads the **close** leg's baseline (the open leg), so it is unaffected; add a regression assertion.
- [ ] **Step 2: Run** `npx vitest run src/server/preopen/baseline.test.ts src/server/vehicleCondition`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep the read on the read pool, as `findBaseline` does today. **Lock order:** this is a read outside the condition transaction. `assertBaselineRefs` inside `upsertCondition` re-validates that the baseline is locked and on the same plate.
- [ ] **Step 4: Run.** Expected: PASS. Also run `npx vitest run src/app/api/mobile/voucher-forms src/server/damageBilling` (no regressions).
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/baseline.ts src/server/preopen/baseline.test.ts src/server/vehicleCondition/store.read.ts src/server/vehicleCondition/api.ts src/server/vehicleCondition/api.test.ts
git commit -m "feat(preopen): QC-passed pre-open as the rental open-leg baseline"
```

---

### Task 4.15: Carry pre-open marks onto the open leg as PRE_EXISTING

**Files:**
- Modify: `src/server/vehicleCondition/store.write.ts` (`withCarriedBaseline`, line 134: also carry when `w.spec.role === 'CHECK_OUT' && baselineId`; the CHECK_IN behaviour is unchanged)
- Modify: `src/app/m/(app)/voucher-forms/_components/condition/MarkSheet.tsx` (line 51: for a CHECK_OUT card, `fromBaseline` reads "Recorded at pre-open check"; CHECK_IN keeps "Recorded at check-out". Thread the role as a prop.)
- Test: extend `src/server/vehicleCondition/store.test.ts` (or `store.carry.test.ts`) and `MarkSheet.test.tsx`

- [ ] **Step 1: Write the failing tests.**
  - Open-leg upsert with `baselineConditionId` = a pre-open condition: the missing baseline marks are added as PRE_EXISTING with `baselineMarkId`, using `missingBaselineMarks` from `store.carry.ts`.
  - **Repaired marks (open question 11).** Implement the carry through a small predicate `carryBaselineMark(mark)` that returns true for every mark (the spec as written). Do not build option (b) or (c) until the owner decides; the seam keeps that a one-line change. Note the open question in the commit body.
  - With no baseline id, the CHECK_OUT behaviour is unchanged.
  - The close leg (`baselineFrom: 'open'`) carries the open leg's PRE_EXISTING marks as PRE_EXISTING.
  - **Billing:** a damage-billing engine test (`src/lib/damageBilling/engine.ts` `bucketMarks`) shows those marks are **not** billed. Add the case to the existing engine test file.
  - MarkSheet shows the new wording.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run src/server/vehicleCondition src/lib/damageBilling "src/app/m/(app)/voucher-forms/_components/condition"`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/vehicleCondition/store.write.ts "src/app/m/(app)/voucher-forms/_components/condition/MarkSheet.tsx" <touched test files>
git commit -m "feat(preopen): carry pre-open marks into the open leg as pre-existing"
```

---

### Task 4.16: Vehicle history rows (folded into the condition source)

**Files:**
- Create: `src/server/vehicleHistory/sources/preopenEvents.ts` (`preopenHistoryOn(pool)`, `fetchPreopenEvents(pool, plate, range)`, `preopenEventStats(pool, plate)`)
- Modify: `src/server/vehicleHistory/sources/condition.ts`:
  - append the pre-open events, the same way `accident.ts` folds in `accidentIncidents.ts`;
  - retitle CHECKLIST rows whose `voucherType === 'pre-open-check'` as "Pre-open check", **only when `preopenQcEnabled()`** (flag off = identical output, HARD RULE 4).
- Test: `src/server/vehicleHistory/sources/preopenEvents.test.ts`; extend the condition source test

- [ ] **Step 1: Write the failing tests.**
  - **Off:** flag off or schema absent → `[]` and `{ count: 0 }`, with no query; the condition source output is identical to today.
  - **On:**
    - only these kinds appear: CREATED, QC_PASS, QC_FAIL, OVERRIDE, CONSUMED, LAPSED;
    - row id `preopen:<checkId|plate>:<eventId>`;
    - `link = preopenCheckHref(checkId)` when there is a check;
    - `actor` from the `users` / `mobile_users` join;
    - `TOP (ROW_CAP)`;
    - the plate is bound through `normalizePlate`.
  - `stats` matches what `fetch` can return.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by copying `src/server/vehicleHistory/sources/accidentIncidents.ts`. **No new `VEHICLE_EVENT_TYPES` entry**, so the public chip filter and export contract are unchanged.
- [ ] **Step 4: Run** `npx vitest run src/server/vehicleHistory`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/vehicleHistory/sources/preopenEvents.ts src/server/vehicleHistory/sources/preopenEvents.test.ts src/server/vehicleHistory/sources/condition.ts <touched test file>
git commit -m "feat(preopen): pre-open events in vehicle history"
```

---

**M4 exit:**
- `npm run lint`, `npx tsc --noEmit`, `npm test`, the dark-mode guard, `npx react-doctor` (100).
- Re-run every accident-hold suite (`npx vitest run src/server/accidents src/app/api/rentals src/app/api/mobile/rentals src/app/api/detailing src/components/accidents`). All must stay green.
