# AI "create job" in the assistant chat — design

Date: 2026-12-08 · Branch: `feat/ai-create-job` (off uat main 51808cc7)

## Intent

CCE and Traffic office staff want to type "create job …" in the dashboard
assistant chat and have FleetOps set up Command Center jobs for them — one job
or many in one message — instead of filling the ~20-field New Job form per job.

## Who and where (decided by user)

- **Users:** CCE and Traffic office staff, logged in to the web dashboard.
  PROD check 2026-12-08: roles `cce` and `traffic_controller` both have
  `detailing::__create__` = true in `fc_field_permissions`.
- **Surface:** the existing assistant chat bubble (`src/components/assistant/*`,
  `POST /api/chat`, provider from Settings → AI Providers, purpose `ops_assistant`).
- **Input style:** free-text commands, single or batch, e.g.

  ```
  create job SNR995T servicing tomorrow 9am, replacement needed
  create jobs for tomorrow:
   SBA1234X return of vehicle, no replacement
   SKP5566Z open rental afternoon, customer Tan
   GBN3713J wait list, bring back to HQ
  ```

## Confirmation (decided by user: "A — preview first")

Nothing is saved until the user presses **Create** on a preview card in the chat:

```
AI: 4 jobs ready for Tue 9 Dec:
    ☑ 1 SNR995T  09:30 (Job Time 09:00 · Early Job $25)  Servicing             repl: Yes  ✓
    ☑ 2 SBA1234X 09:30                                   Returning of Vehicle  repl: No   ✓
    ☐ 3 SKP5566Z 13:30                                   Open Rental           repl: ?    needs: Replacement vehicle
    ☑ 4 GBN3713J Wait List                               Bring Back To HQ      repl: No   ⚠ already has an open job on 9 Dec
    [Create 3 jobs]   (each row: [Edit])
```

## Approaches

1. **AI drafts, Create button posts through the form's own endpoint — PICKED by user.**
   AI gets a read-only `draft_jobs` tool that resolves and pre-checks rows;
   the chat renders a preview card; Create sends each selected row to the
   existing `POST /api/detailing` from the browser as the logged-in user.
   Picked because the AI never writes, every guard and side effect is the
   form's own, and there is no second copy of the create logic to drift.
2. Extract the POST body into a shared server `createJob()` and let an AI tool
   call it after a confirm token. Rejected: rewrites a ~250-line PROD hot path
   and gives the model a write path, for the same outcome.
3. AI only opens the New Job form pre-filled. Rejected: a batch of ten is ten
   forms; misses "many at once".

## Goals

- Free-text → one or many draft jobs on the Command Center board.
- **Same autofill as the form** (`useFleetAutofill` / `/api/detailing/vehicle-lookup`):
  plate → vehicle model, company, Job PIC (Fleet CCE, else the logged-in user).
  **Workshop is NOT filled from the fleet record** (the form deliberately shows
  it as info only since 2026-11-29; filling it would trigger
  `syncDetailingToWorkshop`). Workshop is only set when the user names one.
- **Same required fields as the form** (`createJobChecks` + `hasAnyScope`):
  plate, replacement Yes/No, date, time slot, and a workshop OR a job scope
  (either alone is enough, as in the form). Missing → row is `needs` and the AI
  asks in chat; it never guesses.
- **Time (decided by user: time + matching slot):** a stated time fills Job
  Time and picks the slot: before 11:30 → `0930`, 11:30–13:29 → `1130`,
  13:30 or later → `1330` (builder's call on the bands; "morning" → `0930`,
  "afternoon" → `1330`). Job Time ≤ 09:15 shows an "Early Job $25" tag on the
  row (the server's `autoTagAfterSave` tags it on create). No time stated →
  slot `0930` like the form's default, Job Time blank.
- **Job scope (decided by user: match scope list, else ask):** scope comes
  from the configured DETAILING job types (`fc_job_types`, today 13 labels:
  Servicing, Open Rental, Close Rental, Returning of Vehicle, Bring Back To HQ,
  Collection of Vehicle, Send/Transfer Workshop, Inspection, Pump Petrol,
  Pickup Staff, Breakdown, Cancellation of Detail, Ad-Hoc Job). Open Rental /
  Close Rental are scopes inside a timed slot (that is how PROD uses them), not
  the OPEN_RENTAL/CLOSE_RENTAL lanes. Untimed lanes (Wait List, Safekeeping,
  Test Drive / Self Drive, Breakdown) only when the user says so; Breakdown
  lane takes RECOVERY job types. No clear match → row `needs: Job scope`.
  The legacy RETURNS lane is never offered (the form hides it too).
- **Pre-checks on the card** (read-only, before Create):
  - unknown plate (not in fleet master) → `blocked`;
  - open job for the same plate + date in a non-Wait-List lane → `blocked`
    (the server always refuses it with 409; not overridable);
  - **Wait List row whose plate already has an open job (decided by user:
    warn but allow)** → ⚠ warning, still tickable (the server allows it);
  - accident hold / pre-open QC needing an override → `override`, not
    tickable, goes through Edit;
  - slot full or past cut-off → ⚠ "may go to Wait List" (server decides).
- Create = one `POST /api/detailing` per ticked row, same payload the form
  builds. Per-row result after Create: ✓ plate + the lane it actually landed in
  (from `effectiveSlot`; `movedToWaitlist` → "moved to Wait List (slot full /
  past cut-off)"), or ✗ with the server's error text. The POST returns no job
  ref (only `id`, `movedToWaitlist`, `effectiveSlot`), so no ref is shown.
- **Edit** on a row opens the normal `CreateJobModal` pre-filled with that row;
  a successful save there marks the row created on the card.
- Board updates live as today (POST already emits the job event).

## Non-goals

- No other actions by AI (reschedule, cancel, assign CCR, edit existing jobs).
- No phone (/m) or WhatsApp/email channel.
- No new DB tables, columns or migration.
- No change to `POST /api/detailing` behaviour.

## Anti-goals (failure even if it "works")

- A job created that the user did not see on the card and confirm.
- A job created that the form would have refused, or that skips a side effect
  the form triggers (history row, Early Job tag, breakdown replication,
  workshop sync, Open Rental handoff, event emit).
- AI inventing a plate, workshop or scope not in FleetOps data.
- A user without Command Center create permission getting jobs created.
- An Early Job $25 tag the user could not see before Create.

## Constraints

- Permission: `canCreateInModule(roles, 'detailing')`. The chat tools today
  receive no user, so `runChatTool` (or the draft tool's call path) must get the
  logged-in user passed in; the draft tool refuses users without create
  permission. POST enforces it again.
- Overrides: accident-hold / pre-open rows cannot be overridden from the card;
  they go through **Edit** (form's existing reason dialogs, audited as today).
- Chat text stays plain text (`AssistantConversationView` renders text children
  only). The card is a separate structured part of the assistant message,
  rendered by React, never from model HTML.
- Card data comes from the draft tool's server result, not from model prose —
  the model cannot alter what the card shows.
- Both providers (Anthropic and OpenAI-style) already supported by
  `chatLlm.ts`; the new tool must work on both.
- Existing read-only tools, SQL kill switch, rate limit and size caps unchanged.
- SGT dates ("tomorrow" resolves from the Singapore date already in the system prompt).
- Design tokens only, no inline styles, react-doctor stays 100, tests for new code.

## Shape of the build

**Server**
- `draft_jobs` tool in the chat tool set. Input: list of rows the model
  extracted (plate, date, lane or time, workshop, scope, replacement Yes/No,
  replacement model/location, customer name, user email, remarks). Server per
  row: normalise plate, fleet lookup + autofill, map time → slot + Job Time,
  match scope/workshop to the configured lists, run the pre-checks read-only,
  list missing required fields. Returns rows with status `ready` / `needs`
  (+ missing list) / `warn` (+ reason, tickable) / `blocked` (+ reason) /
  `override` (+ reason).
- `/api/chat` response gains an optional `drafts` payload (the last
  `draft_jobs` result of the turn) next to `reply`. Model is told: when the
  user wants jobs created, call `draft_jobs`, ask for anything missing, and
  never claim a job was created.
- System prompt "you cannot execute actions" line updated to describe the
  preview-and-Create flow; other actions still point to the page.

**Client**
- Assistant message type gains optional `drafts`; conversation view renders a
  `JobDraftCard` under the text.
- Card: per-row tick box (`ready` and `warn` rows ticked by default; `needs`,
  `blocked`, `override` not tickable), Create N jobs button, per-row Edit,
  per-row result after Create.
- Create posts rows one by one through the same payload builder the form uses
  (extract `buildPayload`/`postJob` from `CreateJobModal.tsx` to a shared
  module rather than copy).
- `CreateJobModal` gains optional initial values (form fields + scope pairs)
  for Edit, and its `onCreated` reports success so the card can mark the row.
- Chat history keeps text only, so the card's created/frozen state lives in the
  client message state (no double create); after Create, a short text summary
  goes into the conversation so the model knows what was created.

## Left to the builder

- Exact tool JSON schema and system-prompt wording.
- Card layout details within the design system; batch size cap (suggest 20
  rows per draft).
- Fuzzy matching for scope/workshop names (exact list match first, then
  case/space-insensitive; no match → `needs`).
- Whether Edit opens over the current page or navigates to Command Center.
- Test split: unit (draft resolver, time→slot, payload builder, card states),
  route test for `/api/chat` drafts, component tests for card + modal prefill.

## Calls made by Claude (check these)

- Time bands → slot (before 11:30 → 09:30; 11:30–13:29 → 11:30; 13:30+ → 13:30).
- Batch cap 20 rows.
- `warn` rows ticked by default.
- Unknown plate blocks the row (the form allows typing an unknown plate; the AI
  path is stricter so a misheard plate can't become a job).
