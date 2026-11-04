# M3 — Web Stage 2 + 3: prep log, workshop, vehicle status, QC audit, QC Log PDF, `/pre-open`

Read first:
- the spec, §5–§6 and §9
- `00-index.md` (HARD RULES)
- the server patterns to copy: `src/server/damageBilling/http.ts`, `settle.ts` (`signAssessment`), `vehicleFollowUp.ts` (`claim` / `stamp`, `startWorkshopJob`, `confirmVehicleStatus`), `assessmentRows.ts` (`readHeader`, `sameVersion`), `settlementPdf.ts`, `pdf.ts` and `pdfLayout.ts`
- `src/server/pdf/houseStyle.ts`
- the web patterns: `src/app/(dashboard)/vehicle-checks/**` (page, `_lib/assessment/*`, `_components/assessment/*`, `CheckDetailBody.tsx`, `DetailSections.tsx`)
- `tests/design/dark-mode-guards.test.ts`
- `DESIGN_SYSTEM.md`

**Concurrency model** (every write, mirroring `signAssessment`):
1. Precheck outside the transaction: read the header, then `sameVersion` or `conflict()`.
2. Do the slow work (PDF) outside the transaction.
3. `inPreopenTransaction`: `readHeader(exec, id, lock=true)` with UPDLOCK / HOLDLOCK, re-check the version and status, then the UPDATEs, then `recordPreopenEvent`.
4. Return the fresh view read on `getPool()`.

Every action write also bumps the check row (`UPDATE fc_preopen_checks SET updated_at = GETDATE() …`), so the check's `row_version` is the single concurrency token for the drawer.

---

### Task 3.1: Route wrapper

**Files:**
- Create: `src/server/preopen/http.ts`
- Test: `src/server/preopen/http.test.ts`

- [ ] **Step 1: Write the failing test.** Copy the order of `damageRoute`:
  1. On writes, `assertSameOrigin ?? requireJson`, which can return 403 or 415.
  2. `getUserFromRequest` → 401.
  3. `preopenSurfaceOn()` = `preopenQcEnabled() && hasPreopenQcSchema(await getReadPool())` → 404 `Not found`. With the flag off, assert that no pool is touched.
  4. Permission:
     - `opts.actions` empty: `canViewModuleFor(user, 'pre-open', { legacyRoles: ['super_admin', ...PREOPEN_VIEW_ROLES] })` → 403.
     - Otherwise: any of `requirePrincipalAction(user, 'pre-open', action, { legacyRoles: legacyRolesFor(action) })` → 403.
  5. On writes, `checkRateLimit('preopen-write:' + userId, { max: 60, windowMs: 60_000 })` → 429 with `Retry-After`.
  6. The handler.

  `errorResponse` maps:
  - `PreopenError` → `{ status, code, issues?, ...extra }`
  - `AuthError` → passes through
  - anything else → a logged 500 that does not leak the message
- [ ] **Step 2: Run** `npx vitest run src/server/preopen/http.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Copy `src/server/damageBilling/http.ts`. Export `ok`, `fail`, `invalid`, `jsonBody`, `actorOf`, `preopenRoute`, `preopenSurfaceOn` and `errorResponse`.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/http.ts src/server/preopen/http.test.ts
git commit -m "feat(preopen): route wrapper (flag, schema, RBAC, rate limit)"
```

---

### Task 3.2: Read model (rows, list, detail)

**Files:**
- Create: `src/server/preopen/rows.ts`
- Create: `src/server/preopen/list.ts`
- Create: `src/server/preopen/detail.ts`
- Test: `src/server/preopen/readModel.test.ts`

- [ ] **Step 1: Write the failing test.**
  - **`rows.ts`:**
    - `readHeader(exec, id, lock)` adds `WITH (UPDLOCK, HOLDLOCK)` only when `lock` is true;
    - `row_version` travels as `CONVERT(VARCHAR(18), row_version, 1)`;
    - `sameVersion` is case-insensitive;
    - `readActions(exec, checkId)` orders by `sort, created_at`;
    - `mark_ids` are parsed defensively (bad JSON gives `[]`).
  - **`listChecks(pool, { tab: 'prep'|'qc'|'all', status?, q?, page })`** uses the read pool:
    - Tab filters:
      - prep = SUBMITTED, IN_PREP, QC_FAILED;
      - qc = READY_FOR_QC;
      - all = optional `status`.
    - `q` matches the plate (normalised) or the ref (parameterised `LIKE`).
    - It returns `{ rows, total, counts: { prep, qc } }`, page size 25.
    - It also returns `unlogged`: up to 20 SIGNED `pre-open-check` vouchers with no check row. This is a LEFT JOIN on `fc_vehicle_voucher_forms`, and it is the safety net for a failed generate hook.
  - **`getCheckDetail(pool, id)`** uses the write pool. It returns the header, the actions with `doneByName` / `verifiedByName` (joined to `users`), the events (`listPreopenEvents`), the Stage 1 form sections (`formData` rendered through `PREOPEN_TEMPLATE` fields: labels and values only), `conditionId`, the action-item photos (condition photos `kind='OTHER' AND angle LIKE 'ITEM-%'`), `qcSignState` and `suggestedStatus`.
  - **Stage 1 condition evidence comes through this detail, not the Vehicle Checks API.** `GET /api/vehicle-checks/[conditionId]` is gated by the `vehicle-checks` module (`VEHICLE_CHECKS_ROLES`), which `qc_lead`, `manager` and `admin_team` may not hold, so the QC Lead would get a 403 for the diagram. `getCheckDetail` therefore adds `stage1: VehicleCheckDetail | null`, built with the existing `getVehicleCheckDetail(conditionId)` from `src/server/vehicleCondition/staffDetail.ts` (no new query), behind the pre-open view gate. A null `conditionId` gives `stage1: null`. Mock `staffDetail` in the test.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by copying `src/server/damageBilling/assessmentRows.ts` and `assessmentList.ts`. Use pure mappers. All SQL is parameterised.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/rows.ts src/server/preopen/list.ts src/server/preopen/detail.ts src/server/preopen/readModel.test.ts
git commit -m "feat(preopen): read model for the prep and QC queues"
```

---

### Task 3.3: List, detail and create-from-voucher routes

**Files:**
- Create: `src/app/api/pre-open/route.ts` (GET list; POST `{ voucherId }`, which calls `ensurePreopenCheck` and returns 201 when created, 200 when it already exists)
- Create: `src/app/api/pre-open/[id]/route.ts` (GET detail)
- Test: `src/app/api/pre-open/routes.test.ts`

- [ ] **Step 1: Write the failing test.**
  - Flag off → 404 everywhere.
  - A non-viewer gets 403.
  - The query is zod-parsed: `tab` must be in the enum, `page` must be ≥ 1, `q` is at most 50 characters.
  - An `[id]` that is not a UUID gives 404.
  - POST needs `preopen:manage-actions`, and `voucherId` must be `z.number().int().positive()`. A non-pre-open voucher gives 400 `NOT_APPLICABLE`.
  - The responses use the `{ success, data }` no-store envelope.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** with `preopenRoute`. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/app/api/pre-open/route.ts "src/app/api/pre-open/[id]/route.ts" src/app/api/pre-open/routes.test.ts
git commit -m "feat(preopen): list, detail and create-from-voucher routes"
```

---

### Task 3.4: Action service

**Files:**
- Create: `src/server/preopen/actions.ts`
- Create: `src/lib/preopen/actionSchemas.ts` (zod)
- Test: `src/server/preopen/actions.test.ts`

- [ ] **Step 1: Write the failing test.**
  - **`addManualAction(pool, id, { rowVersion, category, label }, actor)`:**
    - source MANUAL, status OPEN, sort = max + 1;
    - the check status is recomputed through `statusAfterActions`;
    - events ACTION_ADDED and STATUS (when the status changed) are written in the same transaction.
  - **`moveAction(pool, id, actionId, { rowVersion, to, note? }, actor)`:**
    - `to = DONE` needs a note (1–1000 characters) and sets `done_by` / `done_at`;
    - `to = WAIVED` needs a reason (10–500 characters) **and** `preopen:waive-action`. The route checks the permission; the service takes a `canWaive` boolean;
    - `to = OPEN` from DONE or WAIVED clears done, waive and verified;
    - an illegal transition gives `BAD_STATUS`;
    - a terminal check gives `BAD_STATUS`.
  - **`verifyAction`:** only while READY_FOR_QC, and only on DONE or WAIVED; sets `verified_*`; event ACTION_VERIFIED.
  - **`reopenAction(…, { note })`:** a QC re-open → OPEN; clears verified and done; `assignee_note = note`; the check goes → IN_PREP; event ACTION_REOPENED.
  - **Concurrency:** a stale `rowVersion` gives `CONFLICT` with no write. The UPDLOCK read of the check precedes the action writes (lock order: check → actions).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Each exported function stays under 50 lines; share a `withLockedCheck(pool, id, rowVersion, label, work)` helper. The zod schemas are `z.strictObject`. Note lengths come from `types.ts`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/actions.ts src/server/preopen/actions.test.ts src/lib/preopen/actionSchemas.ts
git commit -m "feat(preopen): prep action service with row-version concurrency"
```

---

### Task 3.5: Action routes

**Files:**
- Create: `src/app/api/pre-open/[id]/actions/route.ts` (POST add: `preopen:manage-actions`)
- Create: `src/app/api/pre-open/[id]/actions/[actionId]/route.ts` (PATCH `{ rowVersion, op: 'start'|'done'|'reopen-own'|'waive'|'verify'|'qc-reopen', note? }`)
- Test: `src/app/api/pre-open/actions.routes.test.ts`

- [ ] **Step 1: Write the failing test.** Permissions per op:
  - start, done, reopen-own: `preopen:manage-actions`
  - waive: `preopen:waive-action`
  - verify, qc-reopen: `preopen:qc-sign`

  The test asserts the per-op permission: a cce cannot verify (403), and a qc_lead cannot waive (403) unless granted. It also asserts the version conflict (409 `CONFLICT`) and that every response returns the fresh detail view.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/api/pre-open/[id]/actions/route.ts" "src/app/api/pre-open/[id]/actions/[actionId]/route.ts" src/app/api/pre-open/actions.routes.test.ts
git commit -m "feat(preopen): prep action routes"
```

---

### Task 3.6: Send actions to workshop

**Files:**
- Create: `src/server/preopen/workshop.ts`
- Create: `src/app/api/pre-open/[id]/workshop/route.ts`
- Test: `src/server/preopen/workshop.test.ts`

- [ ] **Step 1: Write the failing test.** `sendToWorkshop(pool, id, { rowVersion, actionIds (1–20), workshopName, vendorId?, linkJobId? }, user)`. Mock `@/server/workshop/checkIn`, `@/server/vendorPortal/release` (with a local `ReleaseError`) and `@/server/audit`.
  - **Validation:** every action belongs to the check, is OPEN or IN_PROGRESS, and has no `workshop_job_id`. Otherwise `BAD_STATUS`.
  - **Order:** claim (locked check, version, then bump) **before** `checkInWorkshopJob`.
  - **Repair type:** `BODY_WORK` when every selected action is BODYWORK, otherwise `GENERAL_REPAIR`.
  - **Notes:** `Pre-open ${ref}: ${labels joined, ≤ 500}`.
  - **Results:**
    - `CREATED` → stamp `workshop_job_id` on the selected actions and set them to IN_PROGRESS (best-effort stamp, logged), then event WORKSHOP.
    - `ACTIVE` → `WORKSHOP_ACTIVE` with `extra { workshopJobId }`. The UI then offers "Link to job <id>", which resends with `linkJobId`. Linking only stamps; it never creates a job.
    - `VEHICLE_NOT_FOUND` → `NOT_FOUND`.
  - **Vendor:** `assignVendor` failure gives `vendor: { ok:false, error }` and never fails the call.
  - **Locks:** no pre-open row lock is held while `checkInWorkshopJob` or `assignVendor` runs.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Copy `startWorkshopJob` and `releaseVendor` from `src/server/damageBilling/vehicleFollowUp.ts`. The route does three things:
  - `preopenRoute(…, { actions:['preopen:workshop'], write:true })`;
  - `requirePrincipalAction(user,'workshop','check-in',{ legacyRoles: WORKSHOP_WRITE_ROLES })` from `src/app/api/workshop/access.ts`;
  - `status-change` as well when `vendorId` is set.

  It returns 201 with `{ check, workshopJobId, vendor }`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/workshop.ts src/server/preopen/workshop.test.ts "src/app/api/pre-open/[id]/workshop/route.ts"
git commit -m "feat(preopen): send prep actions to a workshop job"
```

---

### Task 3.7: Vehicle availability suggestion (Pending QC / Available)

**Files:**
- Create: `src/lib/preopen/vehicleStatus.ts` (`PREOPEN_STATUS_CHOICES = ['Pending QC','Available'] as const`, `suggestedPreopenStatus(status)`)
- Create: `src/server/preopen/vehicleStatus.ts`
- Create: `src/app/api/pre-open/[id]/vehicle-status/route.ts`
- Test: `src/server/preopen/vehicleStatus.test.ts`

- [ ] **Step 1: Write the failing test.**
  - **`suggestedPreopenStatus`:**
    - SUBMITTED, IN_PREP, READY_FOR_QC, QC_FAILED → `'Pending QC'`;
    - QC_PASSED → `'Available'`;
    - CONSUMED, LAPSED → null.

    `canonicalAvailabilityStatus('Pending QC') === 'Pending QC'` holds already.
  - **`confirmPreopenVehicleStatus(pool, id, { rowVersion, status }, user)`:**
    - `deniedAvailabilityFields(user, { status })` non-empty → `AuthError` 403;
    - `findAvailabilityRowId(plate)` null → `NOT_ON_REGISTER`;
    - claim → `patchVehicleAvailability(user, rowId, { status })`;
    - a result with `ok:false` maps to 403 / `NOT_ON_REGISTER` / `INVALID`;
    - stamp `confirmed_status`;
    - event VEHICLE_STATUS.
  - **Never** calls `changeVehicleStatus`. Assert the module is not imported (`vi.mock` it with a spy, then `expect(spy).not.toHaveBeenCalled()`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by copying `confirmVehicleStatus` in `src/server/damageBilling/vehicleFollowUp.ts`. The route uses `preopenRoute(…, { actions:['preopen:manage-actions'], write:true })`, and the body is `z.strictObject({ rowVersion, status: z.enum(PREOPEN_STATUS_CHOICES) })`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/preopen/vehicleStatus.ts src/server/preopen/vehicleStatus.ts src/server/preopen/vehicleStatus.test.ts "src/app/api/pre-open/[id]/vehicle-status/route.ts"
git commit -m "feat(preopen): suggest and confirm Pending QC / Available via the register"
```

---

### Task 3.8: Private bucket `preopen-qc`

**Files:**
- Modify: `src/lib/privateUploads.ts` (`PRIVATE_UPLOAD_BUCKETS` becomes `['accident-reports','damage-settlements','preopen-qc']`)
- Modify: `next.config.ts` (`beforeFiles` rule `'/uploads/:bucket([pP][rR][eE][oO][pP][eE][nN]-[qQ][cC])/:path*' → '/api/media/:bucket/:path*'`, next to the damage-settlements rule at about line 57)
- Test: extend `src/lib/privateUploads.test.ts`, `src/app/api/media/[...path]/route.test.ts` and `src/server/sharepoint/store.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - `isPrivateUploadKey` is true for `preopen-qc/x/y.pdf`, `uploads/Preopen-QC/x.pdf` and `%70reopen-qc/x.pdf`, and false for `preopen-qcx/a.pdf`.
  - `uploadDiskPath` lands under the private root.
  - The media route returns 404 with no read for each of `['preopen-qc', 'Preopen-QC', '%70reopen-qc', 'PREOPEN%2DQC']`.
  - `putUpload` with category `preopen-qc` never calls SharePoint, even when SharePoint is enabled.
- [ ] **Step 2: Run** `npx vitest run src/lib/privateUploads.test.ts "src/app/api/media/[...path]/route.test.ts" src/server/sharepoint/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the two edits.
- [ ] **Step 4: Run** the tests again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/privateUploads.ts next.config.ts src/lib/privateUploads.test.ts "src/app/api/media/[...path]/route.test.ts" src/server/sharepoint/store.test.ts
git commit -m "feat(preopen): private preopen-qc upload bucket"
```

---

### Task 3.9: QC Log Summary layout and renderer

**Files:**
- Create: `src/server/preopen/qcPdfLayout.ts` (pure)
- Create: `src/server/preopen/qcPdf.ts` (pdf-lib renderer)
- Test: `src/server/preopen/qcPdf.test.ts`

- [ ] **Step 1: Write the failing test.**
  - **`buildQcLayout(detail, signer)` (pure)** returns:
    - the ref, plate, submitted by and at;
    - the Stage 1 summary rows: answers that are not OK, plus tyre DOT and tread per wheel;
    - the actions table: label, category, status, done by and at with note, verified by and at, workshop job id;
    - the signer name and time;
    - up to 12 photos (walk-around first, then mark photos).
  - Emoji and control characters in labels are made safe through `safeLine`.
  - **`renderQcPdf(layout, photos)`** returns a `%PDF` buffer. It has the masthead, the typed signature block "Signed by <name>" / "QC Lead · <time>" / "SIGNED ELECTRONICALLY IN FLEETOPS", and page numbers with the ref. It skips un-embeddable images without throwing.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by copying `src/server/damageBilling/pdfLayout.ts` / `pdf.ts`:
  - `embedHouseFonts`, `embedBrandMark`, `renderPageNumbers`, `formatStamp`;
  - `wrapText` from `src/server/vendorPortal/pdf.ts`;
  - the signature block copied from the settlement renderer.

  Keep each file ≤ 400 lines.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/qcPdfLayout.ts src/server/preopen/qcPdf.ts src/server/preopen/qcPdf.test.ts
git commit -m "feat(preopen): QC Log Summary PDF (house style)"
```

---

### Task 3.10: QC PDF store and read-back

**Files:**
- Create: `src/server/preopen/qcPdfStore.ts`
- Test: `src/server/preopen/qcPdfStore.test.ts`

- [ ] **Step 1: Write the failing test.**
  - `QC_BUCKET = 'preopen-qc'`.
  - `isQcPdfUrl(url, checkId)` accepts only `/uploads/preopen-qc/<checkId>/<uuid>.pdf`.
  - `renderAndStoreQc(id, input, deps)` stores under key `preopen-qc/<id>/<uuid>.pdf` with mime `application/pdf`. It throws if the returned URL fails `isQcPdfUrl`.
  - `readQcPdf(id, url, deps)` returns null on a URL shape mismatch, without calling `read`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by copying `src/server/damageBilling/settlementPdf.ts`: the `printable` and `loadEvidencePhotos` reuse imports from there, and the deps use `putUpload` / `readUploadByAppUrl` / `loadUploadBytes`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/qcPdfStore.ts src/server/preopen/qcPdfStore.test.ts
git commit -m "feat(preopen): store and read QC PDFs in the private bucket"
```

---

### Task 3.11: QC sign-off and fail, plus the PDF route

**Files:**
- Create: `src/server/preopen/qc.ts`
- Create: `src/app/api/pre-open/[id]/qc/route.ts` (POST `{ rowVersion, outcome:'PASS' } | { rowVersion, outcome:'FAIL', note (10–1000), actions: [{ category, label }] (min 1, max 20) }`)
- Create: `src/app/api/pre-open/[id]/pdf/route.ts` (GET)
- Test: `src/server/preopen/qc.test.ts`
- Test: `src/app/api/pre-open/qc.routes.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - **PASS:**
    1. precheck the version and `qcSignState(...).ok` (else `BAD_STATUS` with the reason);
    2. render and store the PDF **outside** the transaction;
    3. in the transaction: locked header, version and status re-check (a conflict leaves an orphan PDF, which is acceptable);
    4. UPDATE `status='QC_PASSED'`, `qc_signed_by_user_id`, `qc_signed_at`, `qc_pdf_url`, `suggested_status='Available'`;
    5. event QC_PASS (`note = signerName`, where `signerName = user.fullName?.trim() || user.email`).
  - **FAIL:** in the transaction: status QC_FAILED, `qc_note`, insert the QC-source actions (OPEN), clear `verified_*` on every action, event QC_FAIL. The next action write moves the check to IN_PREP (lifecycle rule).
  - **Route:** `preopen:qc-sign` (sensitive); a cce without the grant gets 403.
  - **PDF route:**
    - view permission;
    - the header is read on `getPool()`;
    - 404 `NOT_SIGNED` / `PDF_MISSING`;
    - `fileResponse(bytes, 'application/pdf', `${ref}.pdf`)` from `src/server/accidents/mobile/routeParts.ts`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by copying `signAssessment` in `src/server/damageBilling/settle.ts` and the route in `src/app/api/damage-assessments/[id]/pdf/route.ts`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/qc.ts src/server/preopen/qc.test.ts "src/app/api/pre-open/[id]/qc/route.ts" "src/app/api/pre-open/[id]/pdf/route.ts" src/app/api/pre-open/qc.routes.test.ts
git commit -m "feat(preopen): QC sign-off (typed) and fail, private PDF route"
```

---

### Task 3.12: Web client data layer

**Files:**
- Create: `src/app/(dashboard)/pre-open/_lib/urlState.ts` (`PREOPEN_TABS = ['prep','qc','all'] as const`, `stateFromParams`, `pageHref`, `tabItemsOf(counts, can)`)
- Create: `src/app/(dashboard)/pre-open/_lib/api.ts` (`PreopenApiError`, `isConflict`, `LIST_KEY='pre-open-checks'`, `detailKey`, `useCheckList`, `useCheckDetail`, `useActionMutations`, `useQcMutations`, `useWorkshopSend`, `useVehicleStatusConfirm`, `pdfHref`)
- Create: `src/app/(dashboard)/pre-open/_lib/format.ts` (`STATUS_LABEL`, `STATUS_TONE: Record<CheckStatus, StatusTone>`, `ACTION_STATUS_TONE`, `CATEGORY_LABEL`)
- Test: `src/app/(dashboard)/pre-open/_lib/lib.test.ts`

- [ ] **Step 1: Write the failing test.**
  - **URL parsing:** an unknown tab falls back to `prep`; `page` must be an integer ≥ 1; `check` must be a UUID or null. `pageHref` drops defaults.
  - **Format:** every status has a label and a tone.
  - **Mutations:** each one calls `setQueryData(detailKey(id), view)` and `invalidateQueries({ queryKey: [LIST_KEY] })`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** by copying `src/app/(dashboard)/vehicle-checks/_lib/assessment/{urlState,api,settle,format}.ts`:
  - the detail query uses `refetchOnWindowFocus: false`;
  - lists use `keepPreviousData`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/pre-open/_lib/urlState.ts" "src/app/(dashboard)/pre-open/_lib/api.ts" "src/app/(dashboard)/pre-open/_lib/format.ts" "src/app/(dashboard)/pre-open/_lib/lib.test.ts"
git commit -m "feat(preopen): web data layer and URL state"
```

---

### Task 3.13: Page shell and nav item

**Files:**
- Create: `src/app/(dashboard)/pre-open/layout.tsx` (a server component: `if (!preopenQcEnabled()) notFound();`, then `<Suspense fallback={null}>{children}</Suspense>`; precedent `src/app/(dashboard)/accidents/incidents/[caseId]/statements/[reportId]/page.tsx`)
- Create: `src/app/(dashboard)/pre-open/page.tsx` (`'use client'`, `useModulePermissions('pre-open')`, no-access `EmptyState`, `PageHeader title="Pre-Open QC"`, the Tabs from `@/components/ui/tabs`)
- Modify: `src/components/layout/nav-config.ts` (flag-gated spread in `NAV_ITEMS`: `{ href:'/pre-open', label:'Pre-Open QC', icon:<heroicons outline clipboard-check path>, roles:['super_admin', ...PREOPEN_VIEW_ROLES], group:'fleet' }`. The roles come from `PREOPEN_VIEW_ROLES` so the legacy nav never shows a page whose API answers 403; `branch_manager` is not a spec view role, see open question 15.)
- Test: `src/app/(dashboard)/pre-open/page.test.tsx`
- Test: extend `src/components/layout/nav-config` tests (create `nav-config.preopen.test.ts` if no test exists)

- [ ] **Step 1: Write the failing tests.**
  - With the flag off, `NAV_ITEMS` has no `/pre-open` (use `vi.resetModules` + `vi.stubEnv`); with it on, the item is present.
  - The page:
    - shows "You can't view pre-open checks" when `canView` is false;
    - shows the tabs Prep / QC / All with badge counts;
    - hides QC when the user lacks both `preopen:qc-sign` and view-only access; keep the QC tab visible to viewers, read-only.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Copy the inline `react-doctor-disable-next-line … -- URLSearchParams.get needs this bound` comments from `src/app/(dashboard)/vehicle-checks/page.tsx`.
- [ ] **Step 4: Run** the tests again, plus `npx vitest run src/components/layout tests/design/dark-mode-guards.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/pre-open/layout.tsx" "src/app/(dashboard)/pre-open/page.tsx" "src/app/(dashboard)/pre-open/page.test.tsx" src/components/layout/nav-config.ts src/components/layout/nav-config.preopen.test.ts
git commit -m "feat(preopen): /pre-open page shell and flag-gated nav item"
```

---

### Task 3.14: Queue and list

**Files:**
- Create: `src/app/(dashboard)/pre-open/_components/PreopenQueue.tsx`
- Create: `src/app/(dashboard)/pre-open/_components/PreopenList.tsx`
- Create: `src/app/(dashboard)/pre-open/_components/UnloggedNotice.tsx` (signed vouchers without a check, with a "Log it" button → POST `/api/pre-open`)
- Test: `src/app/(dashboard)/pre-open/_components/queue.test.tsx`

- [ ] **Step 1: Write the failing test.** Use the harness of `src/app/(dashboard)/vehicle-checks/_components/assessment/assessment-ui.test.tsx`.
  - Table columns above `md`: Ref, Plate (`PlateCell`), Status (`StatusBadge` tone from `STATUS_TONE`), Open actions n/m, Submitted, Workshop.
  - Below `md`: cards.
  - Each tab has an empty state.
  - `ErrorState` with retry.
  - `Pagination`.
  - A row click sets `?check=<id>`.
  - The search input is debounced into the URL.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** by copying `AssessmentQueue.tsx` / `AssessmentList.tsx` and the `@/components/ui/table` helpers. Use dark-mode tokens only. **Step 4: Run.** Expected: PASS, including the dark-mode guard.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/pre-open/_components/PreopenQueue.tsx" "src/app/(dashboard)/pre-open/_components/PreopenList.tsx" "src/app/(dashboard)/pre-open/_components/UnloggedNotice.tsx" "src/app/(dashboard)/pre-open/_components/queue.test.tsx"
git commit -m "feat(preopen): prep and QC queues"
```

---

### Task 3.15: Drawer and Stage 1 evidence (read-only)

**Files:**
- Create: `src/app/(dashboard)/pre-open/_components/PreopenDrawer.tsx`
- Create: `src/app/(dashboard)/pre-open/_components/Stage1Evidence.tsx`
- Create: `src/app/(dashboard)/pre-open/_components/PreopenPanel.tsx`
- Test: `src/app/(dashboard)/pre-open/_components/drawer.test.tsx`

- [ ] **Step 1: Write the failing test.**
  - **Drawer:**
    - `Dialog variant="drawer-right" size="full" ariaLabelledBy`, header band with ref, plate and status badge;
    - the body grid is `lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`, with evidence on the left and actions on the right;
    - the stale guard is `data.id === id`;
    - `key={view.rowVersion}`.
  - **Stage1Evidence:**
    - renders the non-OK Stage 1 answers and a full tyre table;
    - embeds `CheckDetailBody` (from `src/app/(dashboard)/vehicle-checks/_components/CheckDetailBody.tsx`, which takes a `detail` prop) fed by **`view.stage1`** from the pre-open detail (Task 3.2) for the diagram, marks and walk-around photos. Do **not** call `useVehicleCheck`: its API is gated by the vehicle-checks module and would 403 for a QC Lead. `stage1: null` shows "No condition was captured on this check";
    - shows the action-item photos;
    - offers an "Open in Vehicle Checks" link `/vehicle-checks?id=<conditionId>` **only** when `useModulePermissions('vehicle-checks').canView`; `onOpenCheck` is a no-op otherwise;
    - **has no edit controls (E4).**
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** by copying `AssessmentDrawer.tsx` / `AssessmentPanel.tsx`. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/pre-open/_components/PreopenDrawer.tsx" "src/app/(dashboard)/pre-open/_components/Stage1Evidence.tsx" "src/app/(dashboard)/pre-open/_components/PreopenPanel.tsx" "src/app/(dashboard)/pre-open/_components/drawer.test.tsx"
git commit -m "feat(preopen): check drawer with read-only Stage 1 evidence"
```

---

### Task 3.16: Actions panel

**Files:**
- Create: `src/app/(dashboard)/pre-open/_components/ActionsPanel.tsx`
- Create: `src/app/(dashboard)/pre-open/_components/ActionRow.tsx`
- Create: `src/app/(dashboard)/pre-open/_components/AddActionForm.tsx`
- Test: `src/app/(dashboard)/pre-open/_components/actions.test.tsx`

- [ ] **Step 1: Write the failing test.**
  - **Rows** are grouped by category. Each shows the status badge and the source (Derived / Manual / QC). Derived bodywork rows show a "n marks" chip.
  - **Buttons follow `canDo`:**
    - Start / Done (note `ConfirmDialog` reason, min 1) and Re-open: `preopen:manage-actions`;
    - Waive (reason min 10): `preopen:waive-action`;
    - Verify / QC re-open (note): `preopen:qc-sign`, shown only while READY_FOR_QC.
  - **Errors:** a conflict raises the `ConflictBanner` and a toast, using the `AssessmentFooter.tsx` pattern.
  - **Add form:** a category `Select` and a label `Input` (max 300).
  - **Multi-select checkboxes** feed the workshop card (Task 3.17).
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS, including the dark-mode guard.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/pre-open/_components/ActionsPanel.tsx" "src/app/(dashboard)/pre-open/_components/ActionRow.tsx" "src/app/(dashboard)/pre-open/_components/AddActionForm.tsx" "src/app/(dashboard)/pre-open/_components/actions.test.tsx"
git commit -m "feat(preopen): prep actions panel"
```

---

### Task 3.17: Workshop card and vehicle status card

**Files:**
- Create: `src/app/(dashboard)/pre-open/_components/WorkshopSend.tsx`
- Create: `src/app/(dashboard)/pre-open/_components/PreopenVehicleStatusCard.tsx`
- Test: `src/app/(dashboard)/pre-open/_components/followUp.test.tsx`

- [ ] **Step 1: Write the failing test.**
  - **WorkshopSend** (copy `WorkshopStart.tsx`):
    - needs at least one selected action;
    - Workshop `Input` and optional Vendor `Select` (`useWorkshopVendors` / `WORKSHOP_VENDORS_KEY` from `src/app/(dashboard)/workshop/_components/vendor-not-set/vendorNotSet.ts`);
    - a `WORKSHOP_ACTIVE` response offers "Link to job <id>";
    - a vendor failure shows `toast.warning`.
  - **PreopenVehicleStatusCard** (copy `VehicleStatusCard.tsx`):
    - a radio between Pending QC and Available, with a "Suggested: …" badge;
    - disabled without `useModulePermissions('vehicle-availability').canEdit('status')`;
    - helper text when Available is chosen: "Setting Available clears any replacement cover on this vehicle."
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/pre-open/_components/WorkshopSend.tsx" "src/app/(dashboard)/pre-open/_components/PreopenVehicleStatusCard.tsx" "src/app/(dashboard)/pre-open/_components/followUp.test.tsx"
git commit -m "feat(preopen): workshop dispatch and vehicle status cards"
```

---

### Task 3.18: QC panel (sign-off, fail, PDF)

**Files:**
- Create: `src/app/(dashboard)/pre-open/_components/QcPanel.tsx`
- Create: `src/app/(dashboard)/pre-open/_components/QcFailForm.tsx`
- Test: `src/app/(dashboard)/pre-open/_components/qc.test.tsx`

- [ ] **Step 1: Write the failing test.**
  - **Gating:** `signStateOf(view)` disables "Ready for Delivery" with a reason `title` until every action is verified.
  - **Confirm:** the `ConfirmDialog variant="info"` reads: "Your name and the time are printed on the QC Log as the QC Lead signature. The PDF is generated now." On success, it toasts "Signed — ready for delivery".
  - **Fail:** a note (min 10) plus at least one new action (category + label rows) → POST FAIL.
  - **After signing:** a `<dl>` row "Signed · <name> · <fmtSgDateTime>" and a "View QC Log" link (`pdfHref`, `target="_blank" rel="noopener noreferrer"`).
  - **Permissions:** hidden without `preopen:qc-sign`; read-only summary for viewers.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** by copying `SettleActions.tsx` / `SettlementCard.tsx`. **Step 4: Run.** Expected: PASS, including the dark-mode guard.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/pre-open/_components/QcPanel.tsx" "src/app/(dashboard)/pre-open/_components/QcFailForm.tsx" "src/app/(dashboard)/pre-open/_components/qc.test.tsx"
git commit -m "feat(preopen): QC sign-off panel"
```

---

### Task 3.19: Compose the page and the drawer

Tasks 3.13 to 3.18 build the pieces in parallel; nothing in them wires the pieces together. This task does, and runs last.

**Files:**
- Modify: `src/app/(dashboard)/pre-open/page.tsx` (render `UnloggedNotice`, then `PreopenQueue` for the Prep and QC tabs and `PreopenList` for All; mount `PreopenDrawer` when `?check=` is set)
- Modify: `src/app/(dashboard)/pre-open/_components/PreopenPanel.tsx` (right column: `ActionsPanel` → `WorkshopSend` (fed by the panel's selected action ids) → `PreopenVehicleStatusCard` → `QcPanel`; left column: `Stage1Evidence`)
- Test: `src/app/(dashboard)/pre-open/_components/compose.test.tsx`

- [ ] **Step 1: Write the failing test.**
  - With mocked `useCheckList` / `useCheckDetail`, a row click opens the drawer with both columns.
  - Selecting two actions in `ActionsPanel` enables `WorkshopSend` with those two ids.
  - `QcPanel` renders only on a READY_FOR_QC or QC_PASSED view; `PreopenVehicleStatusCard` hides on CONSUMED / LAPSED (`suggestedStatus` null).
  - Each child component stays under ~100 lines (react-doctor); the panel only composes.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run "src/app/(dashboard)/pre-open" tests/design/dark-mode-guards.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/pre-open/page.tsx" "src/app/(dashboard)/pre-open/_components/PreopenPanel.tsx" "src/app/(dashboard)/pre-open/_components/compose.test.tsx"
git commit -m "feat(preopen): compose the pre-open page and drawer"
```

---

**M3 exit:** `npm run lint`, `npx tsc --noEmit`, `npm test`, `npx vitest run tests/design/dark-mode-guards.test.ts`, `npx react-doctor` (must be 100: no fetch in effects, mutations invalidate, components under ~100 lines, no index keys outside skeletons).
