# M2 — Mobile Stage 1: walk-around on CHECKLIST, tyre grid, sign gate, submit → check row

Read first:
- the spec, §3–§5
- `00-index.md` (HARD RULES)
- the walk-around code: `src/lib/damageBilling/walkaround.ts`, `src/server/vehicleVoucherForms/walkaroundGate.ts`, `src/server/vehicleCondition/store.photos.ts`, `src/app/api/mobile/photos/conditionUpload.ts`
- the condition UI: `src/app/m/(app)/voucher-forms/_components/condition/{VehicleConditionCard,SectionCondition,useVoucherConditions,useWalkaroundPhotos,gateModel}.ts(x)` and `.../_components/voucherOfflineSign.ts`
- `src/app/m/(app)/voucher-forms/detail/page.tsx` (the `signGateFor` helper at about line 257), `_components/VoucherSectionCard.tsx` and `_components/damageBillingGate.ts`
- the sign path: `src/server/vehicleVoucherForms/lockedWrites.ts` (`signLocked`)
- the issue path: `src/app/api/mobile/voucher-forms/[id]/generate/route.ts`

**Invariants:**
- **Signing.** The bodywork section carries the only required STAFF slot (Task 1.11). Signing it locks the CHECKLIST condition through the existing `completedSignatureSections` → `lockSection` path. **`signLocked` itself is not modified.**
- **Check row.** The check row and its derived actions are created at **generate**, never at sign: the other sections stay editable until Issue.
- **Offline.** No new queue kind. The existing chain is draft → condition → walk-around shots → PNG → sign → generate. The server creates the check when generate lands, including the replayed generate.

---

### Task 2.1: Walk-around predicate and flag, server side

**Files:**
- Modify: `src/lib/damageBilling/walkaround.ts`
- Modify: `src/server/vehicleVoucherForms/walkaroundGate.ts`
- Modify: `src/server/vehicleCondition/store.photos.ts`
- Modify: `src/app/api/mobile/photos/conditionUpload.ts`
- Modify: `src/server/vehicleVoucherForms/conditionModel.ts` (line 164, `buildPhotos`: `walkaroundSet = walkaroundSetEnabled()`, so the pre-open voucher PDF orders and captions the walk-around set by angle like the rental close leg)
- Test: extend `src/lib/damageBilling/walkaround.test.ts`, `src/server/vehicleVoucherForms/walkaroundGate.test.ts` and the store.photos tests (`src/server/vehicleCondition/store.test.ts` or `store.photoContext.test.ts`). Create any of these test files if absent.

- [ ] **Step 1: Write the failing tests.**
  - **`walkaroundRequired(spec)`:**
    - true for `{role:'CHECK_IN', baselineFrom:'open'}` (unchanged);
    - true for `{role:'CHECKLIST', walkaround:'REQUIRED'}`;
    - false for `{role:'CHECKLIST'}` (CCE stays unchanged).
  - **`walkaroundOffered(spec)`** (signature changes from a `role` to a spec):
    - true for CHECK_IN, for CHECK_OUT, and whenever `walkaround` is set;
    - false for a bare CHECKLIST.
  - **`walkaroundSetEnabled()`** = `damageBillingEnabled() || preopenQcEnabled()`.
    - Also `walkaroundSetEnabledInBrowserBundle()`.
    - Export both from a new `src/lib/preopen/walkaroundFlag.ts`, so `damageBilling` does not import `preopen`. Add this file to the commit.
  - **`walkaroundGateApplies(PREOPEN_TEMPLATE,'bodywork')`:** true with `PREOPEN_QC_ENABLED` and `VEHICLE_CONDITION_ENABLED` on; false when either is off. The rental close result is unchanged with damage billing on and pre-open off.
  - **store.photos:** with only the pre-open flag on, a WALKAROUND photo:
    - requires a valid angle and no `markId`;
    - a retake under the same id replaces the image;
    - the budget is `photoBudget('WALKAROUND', true)`.

    With **both flags off**, the behaviour is identical to today (regression test).
  - **conditionUpload `isWalkaroundSet`** follows `walkaroundSetEnabled()`.
  - **conditionModel `buildPhotos`:** with only the pre-open flag on, WALKAROUND photos follow the mark photos in angle order with angle captions; with both flags off, the order and captions are unchanged (extend `src/server/vehicleVoucherForms/conditionModel.test.ts`, or create it).
  - **Caller audit:** `grep -rnE "walkaroundOffered|damageBillingEnabled\(" src` after the change. The only remaining `damageBillingEnabled()` uses in walk-around code must be inside `walkaroundSetEnabled`. Leave the non-walk-around uses (`cleanlinessFor` in `store.write.ts`, `cleanlinessThrough.ts`, `findTemplate`) on the damage-billing flag.
- [ ] **Step 2: Run** `npx vitest run src/lib/damageBilling/walkaround.test.ts src/server/vehicleVoucherForms src/server/vehicleCondition src/app/api/mobile/photos`. Expected: FAIL.
- [ ] **Step 3: Implement.**
```ts
export const walkaroundRequired = (spec: Pick<SectionConditionSpec, 'role' | 'baselineFrom' | 'walkaround'>): boolean =>
  spec.walkaround === 'REQUIRED' || (spec.role === 'CHECK_IN' && Boolean(spec.baselineFrom));
export const walkaroundOffered = (spec: Pick<SectionConditionSpec, 'role' | 'walkaround'>): boolean =>
  spec.walkaround !== undefined || spec.role === 'CHECK_IN' || spec.role === 'CHECK_OUT';
```
  Replace the four server `damageBillingEnabled()` walk-around uses with `walkaroundSetEnabled()`:
  - `walkaroundGate.ts` line 35;
  - `store.photos.ts` lines 48–49 and line 87;
  - `conditionUpload.ts` line 114;
  - `conditionModel.ts` line 164.

  Keep `conditionEnabled()` in the gate.
- [ ] **Step 4: Run** the tests again. Expected: PASS. Also run `npx vitest run src/server/damageBilling` to confirm no regression.
- [ ] **Step 5: Commit**
```bash
git add src/lib/preopen/walkaroundFlag.ts src/lib/damageBilling/walkaround.ts src/lib/damageBilling/walkaround.test.ts src/server/vehicleVoucherForms/walkaroundGate.ts src/server/vehicleVoucherForms/walkaroundGate.test.ts src/server/vehicleCondition/store.photos.ts src/app/api/mobile/photos/conditionUpload.ts src/server/vehicleVoucherForms/conditionModel.ts <touched test files>
git commit -m "feat(preopen): required walk-around on the pre-open CHECKLIST (server)"
```

---

### Task 2.2: Walk-around on the phone

**Files:**
- Modify: `src/app/m/(app)/voucher-forms/_components/condition/VehicleConditionCard.tsx` (line 85: `walkaroundOn = walkaroundSetEnabledInBrowserBundle() && walkaroundOffered(spec)`; pass the spec in, not just the role)
- Modify: `src/app/m/(app)/voucher-forms/_components/condition/SectionCondition.tsx` (pass `spec` through; `walkaroundRequired(spec)` is unchanged in shape)
- Modify: `src/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions.ts` (line 55, `loadQueuedWalkaround`)
- Modify: `src/app/m/(app)/voucher-forms/_components/voucherOfflineSign.ts` (line 69, `walkaroundPredecessor`)
- Test: extend `VehicleConditionCard.test.tsx` and the voucherOfflineSign tests

- [ ] **Step 1: Write the failing tests.**
  - With only `NEXT_PUBLIC_PREOPEN_QC_ENABLED` on, the CHECKLIST card with `walkaround:'REQUIRED'` renders `WalkaroundCard` with `required`.
  - Signing is gated: "Take the walk-around photos before signing — 8 still needed." It is still gated while a shot is uploading.
  - The CCE checklist card (bare CHECKLIST) shows no walk-around card.
  - A pre-open sign queued offline `waitsFor` the newest queued walk-around shot.
  - **Action-item and mark photos too.** Signing locks the bodywork condition, and `linkPhoto` refuses any photo on a locked condition (`SECTION_LOCKED`), so a photo replayed after the sign is lost. For a pre-open voucher, `walkaroundPredecessor` (rename to `conditionPhotoPredecessor`, keeping the old export as an alias) returns the newest queued **`vehicle-condition` photo of any kind** for that voucher's conditions, not only `WALKAROUND`. Other templates keep today's walk-around-only behaviour (regression test).
  - With all flags off, the rendering is identical (existing tests stay green).
- [ ] **Step 2: Run** `npx vitest run "src/app/m/(app)/voucher-forms/_components"`. Expected: FAIL.
- [ ] **Step 3: Implement** the four swaps. Do not change `gateModel.ts` ordering or wording.
- [ ] **Step 4: Run** the tests again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/m/(app)/voucher-forms/_components/condition/VehicleConditionCard.tsx" "src/app/m/(app)/voucher-forms/_components/condition/SectionCondition.tsx" "src/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions.ts" "src/app/m/(app)/voucher-forms/_components/voucherOfflineSign.ts" <touched test files>
git commit -m "feat(preopen): walk-around card and offline sign chain on the pre-open"
```

---

### Task 2.3: Mobile pre-open config endpoint and hook

**Files:**
- Create: `src/app/api/mobile/pre-open/config/route.ts`
- Create: `src/app/m/(app)/voucher-forms/_components/preopen/usePreopenConfig.ts`
- Test: `src/app/api/mobile/pre-open/config/route.test.ts`
- Test: `src/app/m/(app)/voucher-forms/_components/preopen/usePreopenConfig.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - **Route:**
    - 404 when the flag is off (no settings read);
    - 401 without a mobile JWT (`getMobileUserFromRequest`);
    - 200 `{ tyreMaxAgeYears, treadReplaceMm, legalTreadMm }` read through `getNumberSetting`.
    - The response is no-store (`vendorJson`).
  - **Hook:**
    - uses TanStack Query (`staleTime` 1 h);
    - falls back to `DEFAULT_TYRE_MAX_AGE_YEARS` / `DEFAULT_TREAD_REPLACE_MM` while loading, offline or on error;
    - is disabled when the browser flag is off.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/app/api/mobile/pre-open/config/route.ts src/app/api/mobile/pre-open/config/route.test.ts "src/app/m/(app)/voucher-forms/_components/preopen/usePreopenConfig.ts" "src/app/m/(app)/voucher-forms/_components/preopen/usePreopenConfig.test.ts"
git commit -m "feat(preopen): mobile config endpoint for tyre thresholds"
```

---

### Task 2.4: Tyre grid with DOT input and advisory flags

**Files:**
- Create: `src/app/m/(app)/voucher-forms/_components/preopen/TyreGrid.tsx`
- Modify: `src/app/m/(app)/voucher-forms/_components/VoucherSectionCard.tsx` (new optional prop `fieldsSlot?: ReactNode`, rendered **instead of** `SectionFields` when set; thread it like `conditionSlot`; the folded state is unchanged)
- Modify: `src/app/m/(app)/voucher-forms/detail/page.tsx` (when `template.id === PREOPEN_VOUCHER_TYPE && section.key === 'tyres'`, pass `fieldsSlot={<TyreGrid … onChange={draft.handleChange} />}`)
- Test: `src/app/m/(app)/voucher-forms/_components/preopen/TyreGrid.test.tsx`

- [ ] **Step 1: Write the failing test** (jsdom).
  - The grid shows five rows (FL, FR, RL, RR, Spare), each with a DOT input, a tread input and a sidewall OK/Damaged chip pair.
  - **DOT input:** `inputMode="numeric"`, `maxLength=4`, `pattern="[0-9]{4}"`. Typing `2423` writes `tyres.dotFL = '2423'`.
  - **Tread input:** `inputMode="decimal"`.
  - **Advisory chips** come from `tyreFlags` with the `usePreopenConfig` values:
    - "Over 5 years" (warning)
    - "Below legal 1.6 mm" (danger)
    - "Replace soon (< 3 mm)" (warning)
    - "Sidewall damaged" (danger)
  - **Invalid DOT:** an inline hint "Enter week + year, e.g. 2423".
  - **Read-only mode** renders text.
  - **Touch targets** are 44px or more (`INPUT_CLS`, `CHIP_*` from `voucherFieldKinds.tsx`).
- [ ] **Step 2: Run** `npx vitest run "src/app/m/(app)/voucher-forms/_components/preopen"`. Expected: FAIL.
- [ ] **Step 3: Implement.** Read and write the same flat keys as the template fields, so the PDF, progress, the read-only view and drafts work unchanged. Use the existing `CHIP_BASE` / `CHIP_ON` / `CHIP_OFF` / `INPUT_CLS`. Mobile components are outside the dark-mode guard's scan, but still use tokens.
- [ ] **Step 4: Run** the tests again, plus `npx vitest run "src/app/m/(app)/voucher-forms"`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/m/(app)/voucher-forms/_components/preopen/TyreGrid.tsx" "src/app/m/(app)/voucher-forms/_components/preopen/TyreGrid.test.tsx" "src/app/m/(app)/voucher-forms/_components/VoucherSectionCard.tsx" "src/app/m/(app)/voucher-forms/detail/page.tsx"
git commit -m "feat(preopen): tyre grid with DOT input and advisory flags"
```

---

### Task 2.5: Pre-open sign gate

**Files:**
- Create: `src/app/m/(app)/voucher-forms/_components/preopen/preopenGate.ts`
- Modify: `src/app/m/(app)/voucher-forms/_components/damageBillingGate.ts` (`voucherFieldGate` delegates to `preopenFieldGate` when `template.id === PREOPEN_VOUCHER_TYPE`; the damage-billing branch is unchanged)
- Test: `src/app/m/(app)/voucher-forms/_components/preopen/preopenGate.test.ts`

- [ ] **Step 1: Write the failing test.** `preopenFieldGate(template, 'bodywork', data)` returns a `ConditionGate` with `ready:false` and `targetId: sectionAnchorId(<section>)` (from `voucherLegs.ts`) pointing at the first problem, in this order:
  1. Any road wheel (FL, FR, RL, RR) has a blank or invalid DOT (`parseDot`), or a blank or non-numeric tread, or a tread outside 0–20. The reason names the wheel: "Front left tyre: enter DOT week/year (WWYY)".
  2. `electrical.warningLights=ON` without a detail: "Say which warning lights are on".
  3. `fluidLeak` or `engineNoise` is `SEEN` without a detail.
  4. A blank value in any interior, kit or electrical select: "Answer every check in Interior / Kit / Electrical".

  It returns `undefined` when everything is complete, and for every non-pre-open template.

  **Issue is gated too** (open question 14). Signing locks only the bodywork section, so the other answers can still be cleared after the sign. In `detail/page.tsx`, the pre-open's Issue (generate) button also runs `preopenFieldGate(template, 'bodywork', data)` and stays disabled with the same reason until it returns `undefined`. Test that in the page or an extracted helper.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** This is a pure function. Use `progress: { filled, total }` counts so the existing progress UI works. Add `"src/app/m/(app)/voucher-forms/detail/page.tsx"` to the commit if you wire the Issue gate there.
- [ ] **Step 4: Run** the test again, plus `npx vitest run "src/app/m/(app)/voucher-forms"`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/m/(app)/voucher-forms/_components/preopen/preopenGate.ts" "src/app/m/(app)/voucher-forms/_components/preopen/preopenGate.test.ts" "src/app/m/(app)/voucher-forms/_components/damageBillingGate.ts"
git commit -m "feat(preopen): sign gate for tyres, warning lights and observations"
```

---

### Task 2.6: Action-item photos (optional photo per extra item)

**Files:**
- Create: `src/app/m/(app)/voucher-forms/_components/preopen/ActionItemPhotos.tsx`
- Create: `src/app/m/(app)/voucher-forms/_components/preopen/actionItemPhotoId.ts` (deterministic id, like `walkaroundPhotoId` in `src/lib/damageBilling/walkaround.ts`)
- Modify: `src/app/m/(app)/voucher-forms/detail/page.tsx` (for the pre-open `action-items` section, render `<ActionItemPhotos conditionId={bodyworkConditionId} />` below the fields, through `conditionSlot`)
- Test: `src/app/m/(app)/voucher-forms/_components/preopen/ActionItemPhotos.test.tsx`

- [ ] **Step 1: Write the failing test.**
  - Each non-blank item shows a "Add photo" tile.
  - Capturing a photo calls `uploadOrQueuePhotosDetailed` (`src/lib/mobile/photoUpload.ts`) with:
    - `{ category:'vehicle-condition', conditionId, kind:'OTHER', angle:'ITEM-<n>' }`;
    - `clientPhotoIds:[actionItemPhotoId(conditionId, n)]`.
  - It calls `discardQueued(id)` first, so a retake is never overtaken by an older queued shot.
  - With no bodywork condition id yet, the tile is disabled with "Save the bodywork check first".
  - Once the bodywork section is signed (locked), the tiles are disabled with "Photos are taken before signing". The server would refuse them anyway (`SECTION_LOCKED`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by mirroring `useWalkaroundPhotos.ts`.
  - The server already accepts `kind:'OTHER'` with `angle ≤ 30` (`src/lib/vehicleCondition/schemas.ts`), so no server change is needed.
  - Photos count toward the shared budget of 40.
  - Derivation (Task 2.7) links an item's photo by `angle = ITEM-<n>`.
- [ ] **Step 4: Run** the tests again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/m/(app)/voucher-forms/_components/preopen/ActionItemPhotos.tsx" "src/app/m/(app)/voucher-forms/_components/preopen/ActionItemPhotos.test.tsx" "src/app/m/(app)/voucher-forms/_components/preopen/actionItemPhotoId.ts" "src/app/m/(app)/voucher-forms/detail/page.tsx"
git commit -m "feat(preopen): optional photo per extra action item"
```

---

### Task 2.7: Create check row and derived actions (`ensurePreopenCheck`)

**Files:**
- Create: `src/server/preopen/create.ts`
- Test: `src/server/preopen/create.test.ts` (use `src/server/damageBilling/__fixtures__/fakeDb.ts`, or a local fake modelled on it)

- [ ] **Step 1: Write the failing test.** `ensurePreopenCheck(voucherId)`:
  - **Off paths:**
    - flag off: returns `{ created:false, reason:'OFF' }` with **no** pool call;
    - schema absent (`hasPreopenQcSchema` false): returns `{ created:false, reason:'NO_SCHEMA' }`.
  - **Voucher checks:** a voucher that is not `pre-open-check`, or not SIGNED, returns `{ created:false, reason:'NOT_APPLICABLE' }` with no write.
  - **Happy path:** it reads the voucher, the bodywork condition (`getConditionsForVoucherStaff(voucherId)` from `src/server/vehicleCondition/store.read.ts`) and the settings, calls `deriveActions`, then in **one** `inPreopenTransaction`:
    1. `allocatePreopenRef(exec)`;
    2. INSERT the check:
       - `vehicle_number = normalizePlate(condition.vehicleNumber ?? voucher.vehicleNumber)`;
       - `submitted_by` = the creator mobile user id; `submitted_by_name`;
       - `submitted_at = voucher.signedAt`;
       - `status = initialStatus(n)`;
    3. INSERT each action (source DERIVED, `mark_ids` JSON). Action-item photos are not copied: the web detail (Task 3.2) shows the condition photo with `angle = ITEM-<n>` next to the `item:<n>` action;
    4. `recordPreopenEvent(kind 'CREATED', to: ref)`.

    It returns `{ created:true, checkId, ref }`.
  - **Replay fast path:** before deriving or opening a transaction, a read-pool `SELECT id FROM fc_preopen_checks WHERE voucher_id = @id` hit returns `{ created:false, reason:'EXISTS', checkId }`. Every replayed offline generate takes this path, so it never touches the counter lock.
  - **Race:** a unique violation on `voucher_id` (2601/2627) inside the transaction is rolled back, re-read and returns `{ created:false, reason:'EXISTS', checkId }`, not an error. The counter increment rolls back with it, so the refs stay gapless.
  - **Rollback:** an INSERT failure rolls back, so the ref is not consumed.
  - **No condition:** an orphan voucher without a condition still creates the check (`condition_id` NULL) with form-derived actions only.
- [ ] **Step 2: Run** `npx vitest run src/server/preopen/create.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Insert ids with `randomUUID()`.
  - Bind every value with `sql.NVarChar(n)` / `sql.Int` / `sql.VarChar(n)`.
  - Read the voucher with `getVoucherFormWithOwner(id)` from `src/server/vehicleVoucherForms/store.ts`, which uses the write pool and gives the creator mobile user. Do not add a raw query.
  - Insert actions sequentially (reduce chain), never with `Promise.all` on one transaction.
  - Functions stay under 50 lines; split `loadInputs`, `insertCheck` and `insertActions`.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/create.ts src/server/preopen/create.test.ts
git commit -m "feat(preopen): create the check and derived actions from a signed voucher"
```

---

### Task 2.8: Hook `ensurePreopenCheck` into generate (all three paths)

**Files:**
- Modify: `src/app/api/mobile/voucher-forms/[id]/generate/route.ts`
- Test: `src/app/api/mobile/voucher-forms/[id]/generate/route.test.ts` (extend)

- [ ] **Step 1: Write the failing test.** Mock `@/server/preopen/create` with `ensurePreopenCheck: vi.fn(async () => ({ created: true }))`.
  - **Called once** with the voucher id:
    - on the success path, after `finalizeVoucher` and `attachVoucherPdfToJob`;
    - on the already-SIGNED early return (`form.status === 'SIGNED' && form.pdfUrl`, line 87);
    - on the lost-race branch.
  - **Never fails the response:** if `ensurePreopenCheck` rejects, the response is still the normal 200 and `console.error('[preopen] …')` is called.
  - **Not called** for a rental voucher type, and not called when `PREOPEN_QC_ENABLED` is off. Check the voucher type in the route before calling, so no extra import side effects run on other vouchers.
  - **Flag off:** the response body is byte-identical to today.
- [ ] **Step 2: Run** `npx vitest run "src/app/api/mobile/voucher-forms/[id]/generate/route.test.ts"`. Expected: FAIL.
- [ ] **Step 3: Implement.**
```ts
const ensurePreopen = (form: { id: number; voucherType: string }) =>
  isPreopenTemplateId(form.voucherType) && preopenQcEnabled()
    ? ensurePreopenCheck(form.id).catch((e) => console.error('[preopen] ensurePreopenCheck failed', form.id, e))
    : Promise.resolve();
```
  `await` it on each path before returning; it is fast and keeps tests deterministic. The PDF finalisation itself is unchanged.
- [ ] **Step 4: Run** the test again, plus `npx vitest run src/app/api/mobile/voucher-forms`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/api/mobile/voucher-forms/[id]/generate/route.ts" "src/app/api/mobile/voucher-forms/[id]/generate/route.test.ts"
git commit -m "feat(preopen): create the pre-open check when the voucher is issued"
```

---

### Task 2.9: Offline replay coverage and queue labels

**Files:**
- Test: `src/lib/offline/preopenReplay.test.ts` (create)
- Modify, only if the test shows a need: `src/lib/offline/queueDescribe.ts`

- [ ] **Step 1: Write the test.** Model the queued chain for a pre-open with the existing queue test helpers (see `src/lib/offline/*.test.ts`):
  - draft PATCH → condition PUT → 8 walk-around shots → signature PNG → sign (`waitsFor` the newest walk-around) → generate (`waitsFor` the sign).
  - Assert that `flushQueue` replays them in order.
  - A 409 `WALKAROUND_INCOMPLETE` on sign is set aside with the existing message.
  - A replayed generate after success is idempotent: the server returns the existing pdfUrl and `ensurePreopenCheck` is a no-op `EXISTS`.
  - The queue labels for `voucher-generate` read sensibly for a pre-open ("Issue Pre-Open Check"). If they don't, add a template-aware label.
- [ ] **Step 2: Run.** If the test passes without changes, commit the test only.
- [ ] **Step 3: Commit**
```bash
git add src/lib/offline/preopenReplay.test.ts [src/lib/offline/queueDescribe.ts]
git commit -m "test(preopen): offline replay chain for the pre-open voucher"
```

---

**M2 exit:**
- `npm run lint`, `npx tsc --noEmit`, `npm test`, `npx react-doctor` (100).
- **Manual (no DB):** with the dev server unavailable, it is enough that the unit tests cover the chain. Do **not** start a dev server against a database to "try it".
