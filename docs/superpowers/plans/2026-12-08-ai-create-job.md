# AI "create job" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CCE/Traffic type "create job(s) …" in the dashboard assistant; the AI returns a preview card of draft Command Center jobs; Create posts each ticked row through the existing `POST /api/detailing`.

**Architecture:** A read-only `draft_jobs` chat tool resolves model-extracted rows on the server (fleet autofill, list matching, time→slot, pre-checks) and returns structured rows. `/api/chat` passes the last draft result back as `drafts` next to `reply`. The client renders `JobDraftCard` under the assistant text; Create uses the same payload builder and POST the New Job form uses. The AI never writes.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, mssql, zod, vitest + Testing Library, Anthropic + OpenAI SDKs (both paths in `src/server/chatLlm.ts`).

**Spec:** `docs/superpowers/specs/2026-12-08-ai-create-job-design.md` (read it first).

Worktree: `/Users/eliyazar/Documents/MX Project/FleetOps/fleetops-ai-jobs`, branch `feat/ai-create-job` off uat main 51808cc7. `node_modules` is a symlink to `../fleetops-ui-flat/node_modules` — never stage it.

## Global Constraints

- No change to `POST /api/detailing` behaviour (moving `SLOT_CUTOFFS_MIN`/`isPastCutoff` to a module and importing them back is allowed; values unchanged: `'0930': 11*60`, `'1130': 14*60`, 1330 none).
- No new tables, columns, migration or env var.
- Draft tool is read-only: `getReadPool()` only; never `getPool()`.
- Permission: `canCreateInModule(user roles, 'detailing')`; refuse draft otherwise.
- Required fields = form's `createJobChecks` + `hasAnyScope` (workshop OR scope is enough).
- Workshop is never filled from `fc_fleet_listing.workshop`; only when the user names one.
- Autofill = form's: `vehicleModel` ← `model`, `company` ← `customer_name` unless `IDLE`, `jobPic` ← `cce_customer` (else left blank: POST defaults Job PIC to the creator).
- Time: Job Time must be one of `JOB_TIME_OPTIONS` (07:00–20:00 every 30 min) else row `needs: Job time`; slot from Job Time: `< 11:30 → '0930'`, `11:30–13:29 → '1130'`, `≥ 13:30 → '1330'`; "morning" → `0930`, "afternoon" → `1330`; no time → `0930`, Job Time blank.
- Early Job tag shown when `earlyJobIneligibleReason({ jobTime, timeSlot, status: 'PENDING' }) === null` (src/lib/claims/earlyJobMachine.ts — 06:00–09:15, never BREAKDOWN).
- Scope from `fc_job_types` (`DETAILING` category; `RECOVERY` when lane is `BREAKDOWN`); workshop from `fc_workshops WHERE status='ACTIVE'`. Match exact label, then case/space-insensitive; else `needs`.
- Lanes offered: `0930`, `1130`, `1330`, `OPEN_RENTAL`, `CLOSE_RENTAL`, `SAFEKEEPING`, `TEST_DRIVE`, `WAITLIST`, `BREAKDOWN`. Never `RETURNS`.
- Max 20 rows per draft; extra rows → tool error text "Up to 20 jobs per message".
- Unknown plate (not in `fc_fleet_listing`) → `blocked`.
- Duplicate (same plate, same date, open, non-WAITLIST lane) → `blocked`; WAITLIST row with plate already open that date → `warn` (tickable).
- Accident hold BLOCK / pre-open not clear in enforce mode → `override` (not tickable; Edit only).
- Slot full or past cut-off → `warn` "may go to Wait List".
- Card renders from server data only; chat text stays plain text; no `dangerouslySetInnerHTML`.
- Design tokens only, no hex, no inline styles (CSP); react-doctor full scan stays 100.
- Commits: only when the user says so (standing rule). Messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never put `git commit` in the same Bash call as `sed -n`/`grep -n`.

## Review Focus

1. **Model sends junk input** (missing `rows`, non-array, numbers as strings, 50 rows, plate with spaces/lowercase) → tool returns a clear error or normalised rows, never throws. Test in Task 2.
2. **Double Create** (double click, or reopening the panel after Create) → no second POST for a created row; card state persists in stored history. Test in Task 5.
3. **Partial failure in a batch** (row 2 returns 409/500) → rows 1 and 3 still created, row 2 shows the server error, button does not retry created rows. Test in Task 5.
4. **Stale draft** (card created yesterday, Create pressed today, or a job created in between) → server POST still enforces duplicate/cut-off; card shows the server's error text, not a success. Test in Task 5.
5. **Model claims success in prose without a card** → system prompt forbids it, and `drafts` only comes from a real tool result; a reply with no `draft_jobs` call carries no `drafts`. Test in Task 3.

---

### Task 1: Pure draft rules

**Files:**
- Create: `src/lib/aiJobs/draftRules.ts`
- Test: `src/lib/aiJobs/draftRules.test.ts`

**Interfaces:**
- Produces:
  - `type DraftLane = '0930' | '1130' | '1330' | 'OPEN_RENTAL' | 'CLOSE_RENTAL' | 'SAFEKEEPING' | 'TEST_DRIVE' | 'WAITLIST' | 'BREAKDOWN'`
  - `type DraftStatus = 'ready' | 'needs' | 'warn' | 'blocked' | 'override'`
  - `interface JobDraftRow { key: string; vehicleNumber: string; date: string; timeSlot: DraftLane | ''; jobTime: string; workshop: string; scope: string; replacementDecision: 'NEEDED' | 'NONE' | ''; replacementVehicleModel: string; rplVehLocation: string; username: string; userEmail: string; remarks: string; vehicleModel: string; company: string; jobPic: string; earlyJob: boolean; status: DraftStatus; missing: string[]; notes: string[] }`
  - `interface JobDraftResult { rows: JobDraftRow[] }`
  - `slotForTime(jobTime: string): '0930' | '1130' | '1330'`
  - `laneFromWords(raw: string): DraftLane | null` (accepts lane keys, labels from `SLOT_LABELS`, "morning", "afternoon", "wait list", "safekeeping", "test drive", "self drive", "breakdown"; never `RETURNS`)
  - `matchListItem(raw: string, list: readonly string[]): string | null`
  - `missingRequired(row: Pick<JobDraftRow,'vehicleNumber'|'replacementDecision'|'date'|'timeSlot'|'workshop'|'scope'>): string[]` — labels exactly as `createJobChecks`: `'Vehicle plate'`, `'Replacement vehicle'`, `'Date'`, `'Time slot'`, `'Workshop and job scope'`
  - `isTickable(status: DraftStatus): boolean` (`ready`, `warn` → true)
  - `MAX_DRAFT_ROWS = 20`

- [ ] **Step 1: Write failing tests**

```ts
expect(slotForTime('09:00')).toBe('0930');
expect(slotForTime('11:00')).toBe('0930');
expect(slotForTime('11:30')).toBe('1130');
expect(slotForTime('13:00')).toBe('1130');
expect(slotForTime('13:30')).toBe('1330');
expect(slotForTime('17:00')).toBe('1330');
expect(laneFromWords('wait list')).toBe('WAITLIST');
expect(laneFromWords('Afternoon')).toBe('1330');
expect(laneFromWords('Open / Close Rental')).toBeNull(); // RETURNS never offered
expect(matchListItem('returning of vehicle', ['Returning of Vehicle'])).toBe('Returning of Vehicle');
expect(matchListItem('  servicing ', ['Servicing'])).toBe('Servicing');
expect(matchListItem('oil change', ['Servicing'])).toBeNull();
expect(missingRequired({ vehicleNumber: 'SNR995T', replacementDecision: '', date: '2026-12-09', timeSlot: '0930', workshop: '', scope: 'Servicing' })).toEqual(['Replacement vehicle']);
expect(missingRequired({ vehicleNumber: 'X', replacementDecision: 'NONE', date: 'd', timeSlot: '0930', workshop: 'AMK', scope: '' })).toEqual([]);
expect(isTickable('warn')).toBe(true);
expect(isTickable('override')).toBe(false);
```

- [ ] **Step 2: Run** `npx vitest run src/lib/aiJobs/draftRules.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** the exports above. `matchListItem`: exact, then compare with `toLowerCase().replace(/\s+/g,' ').trim()`.
- [ ] **Step 4: Run** same command → PASS.

---

### Task 2: Server draft resolver

**Files:**
- Create: `src/server/detailing/slotCutoff.ts` (move `SLOT_CUTOFFS_MIN` + `isPastCutoff(slot, jobDate)` out of `src/app/api/detailing/route.ts:1176-1195`; route imports them; PATCH use at line ~706 keeps working)
- Create: `src/server/aiJobs/draftJobs.ts`
- Create: `src/server/aiJobs/draftInput.ts` (zod schema for tool input)
- Test: `src/server/aiJobs/draftJobs.test.ts`, `src/server/aiJobs/draftInput.test.ts`

**Interfaces:**
- Consumes: Task 1 exports.
- Produces:
  - `draftInputSchema` (zod): `{ rows: Array<{ plate: string; date: string /*YYYY-MM-DD*/; lane?: string; time?: string; workshop?: string; scope?: string; replacement?: 'yes'|'no'; replacementModel?: string; replacementLocation?: string; customerName?: string; userEmail?: string; remarks?: string }> }`, strings trimmed and capped (plate 20, remarks 500, others 200), `rows` 1..20.
  - `parseDraftInput(raw: unknown): { ok: true; rows: DraftInputRow[] } | { ok: false; error: string }` — >20 rows → error `'Up to 20 jobs per message'`.
  - `draftJobs(user: AuthUser, raw: unknown): Promise<JobDraftResult | { error: string }>` — no create permission → `{ error: 'You do not have permission to create Command Center jobs.' }`.

Per row, in order: normalise plate (`toUpperCase`, strip spaces); fleet lookup (same SELECT columns `vehicle_no, model, customer_name, cce_customer` as `src/app/api/detailing/vehicle-lookup/route.ts`, one batched `IN` query for all plates); lane = `laneFromWords(lane)` ?? (time ? `slotForTime` : `'0930'`); Job Time only if in `JOB_TIME_OPTIONS`, else `missing` gets `'Job time'`; scope/workshop via `matchListItem` against lists loaded once per call (`fc_job_types` by category, `fc_workshops` ACTIVE); unmatched non-empty → `missing` gets `'Job scope'` / `'Workshop'`; `earlyJob` per Global Constraints; then status precedence `blocked` (unknown plate, duplicate) > `override` (hold/pre-open) > `needs` (missing non-empty) > `warn` (WAITLIST duplicate, slot full, past cut-off) > `ready`. Notes carry the human reason text.
  - Duplicate query mirrors POST (`route.ts` ~1270): same date, `time_slot <> 'WAITLIST'`, status not COMPLETED/CANCELLED.
  - Hold: if `accidentSasEnabled()`, `vehicleAccidentHold(plate)` for `dispatchedJobPlates(lane, fields)`; `level === 'BLOCK'` → `override`, `'WARN'` → note only.
  - Pre-open: `preOpenStatus(openRentalDeliveryPlate(lane, fields))`; not clear and `mode !== 'warn'` → `override`.
  - Slot: `isPastCutoff` or count ≥ `getEffectiveSlotLimits()[lane]` → `warn` "Slot full or past cut-off — may go to Wait List".

- [ ] **Step 1: Write failing tests** (mock `@/lib/db` `getReadPool`, `@/server/fieldPermissions`, `@/server/accidents/bookingHold`, `@/server/preopen/guard`, `@/server/detailing/slotCapacity`, `@/lib/accidents/flag`):
  - `refuses a user without create permission` → `{ error: 'You do not have permission to create Command Center jobs.' }`
  - `rejects 21 rows` → error `'Up to 20 jobs per message'`; `rejects missing rows` → error; `normalises ' snr 995t '` → `'SNR995T'`
  - `autofills model, company, Job PIC and never workshop` (fleet row workshop `'AMK'` → row.workshop `''`)
  - `IDLE customer leaves company blank`
  - `9am → jobTime '09:00', timeSlot '0930', earlyJob true`; `'09:15' → needs Job time` (not an option); `'13:30' → '1330', earlyJob false`; no time → `'0930'`, jobTime `''`
  - `unknown plate → blocked`; `open job same date → blocked`; `WAITLIST + open job → warn, tickable`
  - `accident BLOCK → override`; `pre-open enforce + not clear → override`; `pre-open warn mode → not override`
  - `slot full → warn`; `missing replacement → needs ['Replacement vehicle']`
  - `unmatched scope 'oil change' → needs, missing includes 'Job scope'`
  - `uses getReadPool only` (assert `getPool` mock never called)
- [ ] **Step 2: Run** `npx vitest run src/server/aiJobs` → FAIL.
- [ ] **Step 3: Implement** `slotCutoff.ts` (move, re-import in route), `draftInput.ts`, `draftJobs.ts`.
- [ ] **Step 4: Run** `npx vitest run src/server/aiJobs src/app/api/detailing` → PASS (route tests prove the cut-off move changed nothing).

---

### Task 3: Chat wiring (tool, user context, `drafts` in response, prompt)

**Files:**
- Modify: `src/server/chatTools.ts` (add `draft_jobs` to `CHAT_TOOLS`; `runChatTool(name, input, ctx?: ChatToolContext)`)
- Modify: `src/server/chatLlm.ts` (`runAssistantChat(args, target, ctx?)` returns `{ reply, usage, drafts? }`)
- Modify: `src/app/api/chat/route.ts` (pass `{ user }`, return `data: { reply, usage, drafts }`, prompt text)
- Test: `src/server/chatTools.test.ts`, `src/server/chatLlm.test.ts`, `src/app/api/chat/route.test.ts`

**Interfaces:**
- Consumes: `draftJobs(user, raw)` (Task 2), `JobDraftResult` (Task 1).
- Produces: `interface ChatToolContext { user: AuthUser; onDrafts?: (r: JobDraftResult) => void }`; `/api/chat` success body `data.drafts?: JobDraftResult` (only when a `draft_jobs` call in this turn returned rows; last one wins).

Tool description (exact intent): "Prepare draft Command Center jobs from the user's request for them to review. Does NOT create jobs — the user presses Create on the card. Call once with every job in the request (max 20). Pass only what the user said; leave fields out rather than guess." Tool result string to the model = the JSON rows (status, missing, notes) so it can ask for missing fields.

Prompt changes in `buildSystemPrompt()`: replace the "You cannot execute actions…" bullet with: jobs can be prepared with `draft_jobs`; a card appears for the user to tick and press Create; never say a job was created or booked; ask for missing fields listed in the tool result; other actions (reschedule, cancel, assign) → name the page. Mention `"tomorrow"` resolves from today's SGT date (already present).

`draft_jobs` is not a SQL tool: unaffected by `ASSISTANT_SQL_TOOL` kill switch. Without `ctx` (e.g. other callers) → `{ error: 'Job drafting is not available here.' }`.

- [ ] **Step 1: Write failing tests**
  - chatTools: `draft_jobs is offered`; `runChatTool('draft_jobs', input, { user, onDrafts })` calls `draftJobs(user, input)` and `onDrafts` with the result; `without ctx returns error`.
  - chatLlm (Anthropic and OpenAI mocks): `returns drafts from the last draft_jobs call`; `no draft_jobs call → drafts undefined` (Review Focus 5).
  - route: `passes the user into the run`; `response includes data.drafts when present`; prompt contains `draft_jobs` and no longer contains `"You cannot execute actions"`.
- [ ] **Step 2: Run** `npx vitest run src/server/chatTools.test.ts src/server/chatLlm.test.ts src/app/api/chat` → FAIL.
- [ ] **Step 3: Implement.** Thread `ctx` from `runAssistantChat` into both tool loops; collect via `onDrafts`. Keep the 15,000-char truncation (20 rows fit).
- [ ] **Step 4: Run** same → PASS; then `npx vitest run src/server src/app/api/chat src/app/api/ai` → PASS.

---

### Task 4: Shared create payload + modal prefill

**Files:**
- Create: `src/app/(dashboard)/command-center/_lib/postJob.ts` (move `buildPayload` + `postJob` out of `CreateJobModal.tsx`, unchanged behaviour)
- Create: `src/app/(dashboard)/command-center/_lib/draftPayload.ts`
- Modify: `src/app/(dashboard)/command-center/_components/CreateJobModal.tsx`
- Test: `src/app/(dashboard)/command-center/_lib/draftPayload.test.ts`, existing `createJob.*.test.tsx` stay green, add prefill test to `createJob.layout.test.tsx` (or new `createJob.prefill.test.tsx`)

**Interfaces:**
- Consumes: `JobDraftRow` (Task 1).
- Produces:
  - `buildPayload(form, pairs, jobPic, date)` and `postJob(payload): Promise<PostJobResult>` where `PostJobResult = { id: string; effectiveSlot: string; movedToWaitlist: boolean; preOpenWarning: PreopenState | null }` (read the success body always; keep the toast behaviour in the modal identical).
  - `draftFormValues(row: JobDraftRow): { form: Record<string,string>; pairs: ScopePairDraft[] }` — keys exactly the form's: `vehicleNumber, vehicleModel, company, jobPic, date, timeSlot, jobTime, replacementDecision, replacementVehicleModel, rplVehLocation, username, userEmail, remarks, status:'PENDING'`; pairs `[{ workshop, scope }]`.
  - `draftPayload(row: JobDraftRow): Record<string, unknown>` = `buildPayload(form, pairs, row.jobPic, row.date)` from `draftFormValues`.
  - `CreateJobModal` new optional props `initialForm?: Record<string,string>`, `initialPairs?: ScopePairDraft[]`; `onCreated(result?: PostJobResult)`.

- [ ] **Step 1: Write failing tests**
  - `draftPayload` for a row with workshop `''`, scope `'Servicing'` → `workshopScopes: '[{"workshop":"","scope":"Servicing"}]'`-equivalent (compare parsed), `jobScope: 'Servicing'`, `sendToWorkshop: ''`, `replacementDecision: 'NEEDED'`, `date`, `timeSlot`, no `jobPic` key when blank.
  - Modal prefill: render with `initialForm={{ vehicleNumber: 'SNR995T', timeSlot: '1330', … }}` → plate input shows `SNR995T`, slot `1330`.
- [ ] **Step 2: Run** `npx vitest run "src/app/(dashboard)/command-center"` → new tests FAIL.
- [ ] **Step 3: Implement** the move + new module + props. Check `src/app/(dashboard)/command-center/commandCenterFlatFiles.ts` / flat test lists if new files must be registered.
- [ ] **Step 4: Run** same → PASS.

---

### Task 5: Draft card in the assistant

**Files:**
- Modify: `src/components/assistant/useAssistantConversation.ts` (`AssistantMessage.drafts?: JobDraftResult`, `AssistantMessage.draftState?: Record<string, DraftRowState>`; `requestReply` returns `{ reply, drafts }`; new action `draftUpdated`; stored history keeps both; `loadMessages` validates them loosely, drops malformed)
- Modify: `src/components/assistant/requestTurns.ts` (only `role`/`content` go to the server — confirm unchanged)
- Modify: `src/components/assistant/AssistantConversationView.tsx` (render card under assistant text)
- Create: `src/components/assistant/jobDrafts/JobDraftCard.tsx`, `jobDrafts/useDraftCreate.ts`, `jobDrafts/draftRowState.ts`
- Test: `src/components/assistant/jobDrafts/JobDraftCard.test.tsx`, `useDraftCreate.test.tsx`, extend `useAssistantConversation.test.tsx`

**Interfaces:**
- Consumes: `JobDraftRow`, `isTickable` (Task 1); `draftPayload`, `draftFormValues`, `postJob`, `CreateJobModal` props (Task 4).
- Produces: `type DraftRowState = { phase: 'idle' } | { phase: 'creating' } | { phase: 'created'; lane: string; movedToWaitlist: boolean } | { phase: 'failed'; error: string }`; `useDraftCreate(rows, state, onState): { ticked: Set<string>; toggle(key): void; createTicked(): Promise<void>; busy: boolean }`.

Behaviour:
- Header "N jobs ready for <date(s)>" (use `fmtDate`); rows: plate, slot label (`SLOT_LABELS`), Job Time + "Early Job $25" tag when `earlyJob`, scope, workshop, repl Yes/No, status badge via `StatusBadge` tone (ready → success, warn → warning, needs/blocked/override → danger), `missing`/`notes` text.
- Tick boxes: tickable rows ticked by default; others disabled with reason. Button "Create N jobs" (N = ticked, not yet created); disabled while busy or N = 0.
- `createTicked`: sequential `postJob(draftPayload(row))` per ticked idle/failed row; per-row state saved into the message (persists across panel close/reload) → created rows never re-posted (Review Focus 2); one failure does not stop the rest (Review Focus 3); server error text shown as-is (Review Focus 4). Hold/pre-open 409s show the server text.
- Created row text: `✓ <plate> · <SLOT_LABELS[effectiveSlot]>`, plus "moved to Wait List (slot full / past cut-off)" when `movedToWaitlist`.
- Edit: opens `CreateJobModal` with `draftFormValues(row)`; `onCreated(result)` marks the row created. Modal portals over the current page (needs `pics`, `date` props — pass `[]` and `row.date`).
- After a Create run, append a local assistant message (not sent to the model as a request, but stored like any message so the next turn's history carries it): `Created <n> job(s): <plate lane, …>. Failed: <plate: reason, …>.`
- Plain-text rule kept: card is React elements from `drafts`, nothing from model prose.

- [ ] **Step 1: Write failing tests**
  - Card: renders 4 rows from a fixture with one of each status; needs/blocked/override checkboxes disabled; button reads `Create 2 jobs` for 2 tickable rows; Early Job tag shown only on the `earlyJob` row.
  - useDraftCreate: two rows, fetch mock 201 then 409 `{error:'X already has a detailing job…'}` → states `created`, `failed` with that text; `createTicked` twice → fetch called 2 times total (no re-post of created row); concurrent double click → still 2 calls.
  - Conversation: reply with `data.drafts` stores `drafts` on the assistant message; reload via `loadMessages` keeps `drafts` + `draftState`; request body `messages` contain only `role`/`content`.
- [ ] **Step 2: Run** `npx vitest run src/components/assistant` → FAIL.
- [ ] **Step 3: Implement.** Tokens/classes only, `.card`-style shell consistent with the panel; no inline styles.
- [ ] **Step 4: Run** same → PASS.

---

### Task 6: Gates and hand-off

- [ ] **Step 1:** `npx tsc --noEmit` → 0 errors.
- [ ] **Step 2:** `npm run lint` → 0 errors (12 pre-existing warnings OK).
- [ ] **Step 3:** `npx vitest run` → all pass.
- [ ] **Step 4:** `npx -y react-doctor@latest . > /private/tmp/claude-1728365160/s/356787425792/scratchpad/aijobs/doctor.log 2>&1; grep -i "score" …/doctor.log` → `100`.
- [ ] **Step 5:** Manual check on dev (PM2 4010 pointed at this worktree only if the user agrees; otherwise skip and say so): "create job <real plate> servicing tomorrow 9am, replacement needed" → card with one ready row + Early Job tag; Create → job on the board.
- [ ] **Step 6:** Report to the user; commit/push only on their word (UAT first, then PROD cherry-pick, record merge — see memory push-remotes).
