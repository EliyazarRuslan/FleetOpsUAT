# Mobile voucher forms v2 — design

Date: 2026-11-16. Status: approved 2026-11-16; revised same day — total replacement (old forms removed from code).
Worktree: `../FleetOps/fleetops-voucher-forms-v2`, branch `feat/voucher-forms-v2`, cut from `uat main` faa2f28a (has Phase 2B vehicle condition + damage billing).

## Intent

Eliyazar redesigned the paper vouchers the CCRs fill on their phones (`/m/voucher-forms`) and
supplied the new designs as six interactive mock-ups. The mobile forms must become those
designs: fewer, clearer stages; every checklist row answered with its own real choices instead of
generic YES/NO; a damage map on every stage; the close/return stage shown against what was
recorded at open. The look stays FleetOps (gold / charcoal / cream, the current voucher editor),
not the mock-ups' own colours and fonts.

Source mock-ups (HTML saved under the session's `tool-results/`, treat as reference data):

| Form | Artifact | Read |
|------|----------|------|
| Vehicle Exchange · Passenger | `BXLCRYvHyy54y1YVWXj1Aj` | yes |
| Vehicle Exchange · Commercial | `Ato5W6UUVdzZVQHuHmejyy` | yes — identical to Passenger except the van drawing |
| Short-Term Rental · Passenger | `MHmAB6GwWZyduRhTxts3Dv` | yes |
| Short-Term Rental · Commercial | none supplied | built as ST Passenger (Eliyazar: "the difference is the diagram") |
| Long-Term Rental · Passenger | `Gp27tK6YwFpMRNTbuNfQkG` | yes |
| Long-Term Rental · Commercial | `8DVZMENKSSpGPV4iNmYVpv` | yes — identical rows to Passenger, van drawings |

## Goals

- The six new forms are the **only** voucher forms on mobile. All nine old templates (four rental, two
  SWOP, Request for Vehicle Additional Key, two CCE Final Checklists) are removed from the code
  (decided by Eliyazar 2026-11-16: "replace the existing ones totally", option A).
- Each form's stages, fields, row choices, wording and automatic checks match its mock-up (lists below).
- Damage marking, readings, open-vs-close comparison, per-stage lock and signing use the existing
  Phase 2B vehicle-condition engine (decided: approach A).
- Vouchers already saved on an old form are not deleted: a signed one keeps its stored PDF; a draft is
  shown as an old form that cannot be continued.

## Non-goals

- No change to the Phase 2B engine's data model, diagrams, mark types, photo capture or `/vehicle-checks`.
  (Two narrow rule changes are in scope: walk-around photos required only on rental `close`, and the
  plate lookup reading `details`.)
- No WhatsApp Business API, no public download links.
- No replacement for the Additional Key undertaking or the CCE Final Checklist — they are dropped.
- No deletion or migration of rows in `fc_vehicle_voucher_forms`.
- No web (dashboard) voucher editor.
- The mock-ups' "New form / Clear form" buttons, device-only saving, Front/Back tab bar, sage-green
  palette, Manrope font and print stylesheet are not carried over; FleetOps already has drafts,
  server sync, staged legs and a PDF.

## Anti-goals

- A signed voucher whose stored PDF can no longer be opened, or any voucher row deleted.
- Two sets of form rules living side by side.
- Asking the CCR for the same reading twice (once as a form field, once in the condition card).
- A second damage-marking system beside Phase 2B.
- Generic template-looking UI: it must read as the existing voucher editor.

## Constraints

- Templates are data in `src/lib/vehicleVouchers/registry.ts`; the mobile renderer, API validation
  (`src/server/vehicleVoucherForms/schemas.ts`) and PDF (`src/server/vehicleVoucherForms/pdf.ts`) all read it.
  Form values are keyed `${sectionKey}.${fieldKey}`; issued PDFs are stored files, never re-rendered.
- Phase 2B is behind `conditionEnabled()` (`src/lib/vehicleCondition/flag.ts`) and needs its migration.
  It is live on UAT only. PROD migration and flags are still awaiting Eliyazar's sign-off.
- Design tokens only (`src/app/globals.css`), no hard-coded hex; `StatusBadge`, `.card`, `.interactive`.
- Offline: drafts and signing already work offline; nothing here may break replay idempotency.
- Money convention, dual vehicle master and workflow engine are untouched.
- Legal wording on the printed voucher is currently marked "keep verbatim" in the registry.

## Approaches

1. **New forms on the Phase 2B engine — chosen by Eliyazar (A).** New stages, rows, wording and checks
   from the mock-ups; damage map, readings, comparison, lock and signing from the engine. Keeps photo per
   mark, damage billing, admin review. Ships to PROD only with Phase 2B.
2. **Rebuild the mock-ups as-is, apart from Phase 2B.** Could ship without 2B; loses those features and
   creates a second damage system.
3. **A plus the mock-ups' exact drawings and MS / MD / DS / D / PC / × code buttons inside the engine.**
   Closest look; most work; touches diagram code shared with the accidents module.

## Design

### 1. Templates

The registry holds exactly six templates. The old nine are deleted from the code.

| Id | Title (PDF) | Picker label |
|----|-------------|--------------|
| `rental-st-passenger` | Short-Term Rental Voucher — Passenger Vehicle | ST Rental · Passenger |
| `rental-st-commercial` | Short-Term Rental Voucher — Commercial Vehicle | ST Rental · Commercial |
| `rental-lt-passenger` | Long-Term Rental Voucher — Passenger Vehicle | LT Rental · Passenger |
| `rental-lt-commercial` | Long-Term Rental Voucher — Commercial Vehicle | LT Rental · Commercial |
| `exchange-passenger` | Vehicle Exchange Form — Passenger Vehicle | Exchange · Passenger |
| `exchange-commercial` | Vehicle Exchange Form — Commercial Vehicle | Exchange · Commercial |

- Passenger and Commercial variants share one definition per kind (rows identical). Six ids are kept
  because the printed title differs; the diagram is chosen by the engine from the vehicle
  (`CAR`, `SUV_MPV`, `VAN`, `TRUCK_PICKUP`), not by the template.
- Categories are `RENTAL` and `EXCHANGE` only. Rental section keys stay `open` / `close` so damage
  billing's close-leg logic and warning-lights question keep applying.
- `voucher_type` is `NVARCHAR(40)` with no CHECK and zod validates against the registry, so no migration.

**Old vouchers** (rows whose `voucher_type` is one of the nine removed ids — on PROD today: 11 drafts,
2 signed; UAT has test data):
- They stay in the voucher list, labelled "Old form".
- Signed: the stored PDF still opens (it is a file, never re-rendered). No on-screen form view.
- Draft: opens to a notice — "This voucher was started on an old form and can't be continued. Start a
  new one." No editing, signing or issuing; the server refuses those calls (`FORM_RETIRED`).
- Nothing is deleted. Damage billing treats an old-form voucher as not assessable.

**Vehicle condition is now mandatory for vouchers.** The new forms take readings and damage from the
engine, so there is no fallback: where `conditionEnabled()` is off or its schema is missing, the picker
shows "Voucher forms need vehicle condition to be switched on" and the server refuses to create one.
PROD therefore gets this release only together with the Phase 2B migration and flags.

### 2. Rental forms (ST and LT)

Sections, in order:

1. **`details`** (new shared strip, no signature): Hirer*, Agreement no., Make / model*, Vehicle reg no.*
   — prefilled from the job as today. Shown once, above both stages; printed at the head of each PDF page.
2. **`open`** — "Open rental · Car handed to hirer". Condition: `CHECK_OUT`, `PRIMARY`.
3. **`close`** — "Close rental · Car returned by hirer". Condition: `CHECK_IN`, `PRIMARY`, baseline `open`.

Each stage, top to bottom:

- **When**: Date, Time (with a "Now" button that fills both).
- **Readings**: the engine's readings card (odometer, fuel in eighths or EV %), prefilled from the job's
  dashboard reading as it is today. The template has **no** mileage / fuel / EV fields of its own.
- **Exterior** rows, then **Interior** rows (lists below), each a row of choice chips.
- **Vehicle condition**: the engine's diagram + marks + walk-around photos, as today.
- **Exterior remarks**, **Interior remarks**.
- **Acknowledgement** tick, **Hirer name (or on behalf)**, **Hirer signature**, **Checked out by / Checked in by** (staff name, prefilled with the CCR's name).

Rows — key, label, choices (first choice is the good one unless noted; **bold** = flagged as a problem;
"→" = detail box shown only when a flagged choice is picked):

**Short-term exterior (6)**
`keys` Remote / key set — Qty 1, Qty 2, **Missing** ·
`dcard` Digital card — Yes, **No** ·
`spare` Spare tyre / doughnut — Yes, **No** ·
`tools` Jack, wrench & tools — Yes, **No** → Missing pieces ·
`bsign` Breakdown sign / patch kit — Yes, **No** ·
`mirror` Side mirror folding — OK, **Damaged** → Damage cover

**Short-term interior (6)**
`mats` Floor mats — All, **Missing** → Missing pieces ·
`clean` Clean — Yes, **No** ·
`cam` In-car camera — Front, Front & rear, **None** ·
`sd` SD card — OK, **Missing** ·
`aircon` Aircon ducts — OK, **Broken** ·
`seat` Leather seats — OK, **Torn**, **Stain** → Which seat / side

**Long-term exterior (16)**
`keys` Remote / key set — Qty 1, Qty 2, **Missing** ·
`lamps` Headlamp / fog lamp — OK, **Damaged** ·
`wiper` Front / rear wiper — OK, **Faulty** ·
`spare` Spare tyre / doughnut — Yes, **No** ·
`tools` Jack, wrench & tools — Yes, **No** → Missing pieces ·
`bsign` Breakdown sign / patch kit — Yes, **No** ·
`door` Door lock / handle — OK, **Faulty** ·
`smell` Bad / cigarette / chemical smell — None, **Yes** ·
`clean` Clean — Yes, **No** ·
`media` Multimedia / radio & player — OK, **Faulty** ·
`cam` In-car camera — Front, Front & rear, **None** ·
`mirror` Side mirror condition — OK, **Damaged** → Damage cover ·
`wcap` Wheel caps — Yes, **No** → Missing / damaged pieces ·
`mud` Mudguards — Yes, **No** → Missing / damaged pieces ·
`fsens` Forward sensor — Yes, No, **Faulty** ·
`rsens` Reverse sensor — Yes, No, **Faulty**

**Long-term interior (18)**
`mats` Floor mats — All, **Missing** → Missing pieces ·
`dash` Dashboard — OK, **Crack**, **Scratch**, **Stain** ·
`gear` Gear knob — OK, **Missing**, **Damage** ·
`trim` Door trim board — OK, **Crack**, **Scratch**, **Stain** ·
`visor` Sun visor & mirror — OK, **Damage**, **Dirty**, **Missing** ·
`rvm` Rear-view mirror — OK, **Damage**, **Drooping** ·
`belt` Seat belt / buckle — OK, **Broken**, **Missing** ·
`rcam` Reverse camera — OK, **Broken**, **Missing**, N/A ·
`board` Rear cargo board — OK, **Damage**, **Stain** ·
`aircon` Aircon ducts — OK, **Broken** ·
`lever` Seat lever — OK, **Broken** ·
`glove` Glove compartment — OK, **Broken** ·
`sd` SD card — OK, **Missing** ·
`seat` Leather seats — OK, **Torn**, **Stain** → Which seat / side ·
`steer` Steering leather — OK, **Torn**, **Stain** ·
`corr` Corrosive parts — OK, **Damaged** ·
`lpanel` Left cargo side panel — OK, **Damaged** ·
`rpanel` Right cargo side panel — OK, **Damaged**

Notes:
- LT Passenger keeps the cargo rows, as in its mock-up.
- ST Commercial uses the ST Passenger rows. The old ST Commercial form's wheel-cap row and three cargo
  rows are gone (confirmed by Eliyazar 2026-11-16).
- Rental `close` keeps the damage-billing **Warning Lights on Dashboard** question (appended by
  `withDamageBillingFields`, with its sign gate) although the mock-up does not show it.
- `details` locks when the first stage is signed, so hirer / agreement / plate cannot change under a
  signed stage (extends the server lock rule in `sectionLocks.ts`, which today never locks a section
  without a required signature). The engine's plate lookup (`vehicleCondition/prefill.ts`) must also
  read the plate from `details`.
- Every row is required to complete a stage (mock-up counts each unanswered row in "N to go").
  `rcam` "N/A" and sensors "No" are valid, unflagged answers.

### 3. Exchange forms

Sections, in order:

1. **`details`** (no signature): Company*, Agreement no., Job card, Driver / contact, Address.
2. **`cust-in`** — "Customer vehicle · Check-in · Customer's car arrives for service". `CHECK_IN`, `PRIMARY`.
3. **`cust-out`** — "Customer vehicle · Check-out · Car returned to customer". `CHECK_OUT`, `PRIMARY`, no baseline.
4. **`repl-out`** — "Replacement vehicle · Check-out · Replacement handed to customer". `CHECK_OUT`, `REPLACEMENT`.
5. **`repl-in`** — "Replacement vehicle · Check-in · Replacement returned". `CHECK_IN`, `REPLACEMENT`, baseline `repl-out`.

Shown grouped under two headings, "Form 1 · Customer vehicle" and "Form 2 · Replacement vehicle". The
four stages are independent legs: each locks when signed, and they may be completed in the real-world
order (cust-in and repl-out at the first visit, repl-in and cust-out at the second), not top-to-bottom.

Each stage: Model + Reg no. (first stage of each vehicle only), Date, Time, "Now", readings card,
Cashcard Y / N + Other belongings (first stage) or Belongings (second stage), vehicle condition,
Remarks, acknowledgement tick, Customer signature, Checked in by / Checked out by.

This is a structural change from today, where each vehicle is one section with one signature.

- `cust-out` shows no "earlier marks" (the engine resolves baselines for `CHECK_IN` only, and the mock-up
  shows none on the exchange form). "Driven during service: N km" is computed from the two stages'
  odometer readings in the voucher, without an engine change.
- `repl-in` is compared with `repl-out` (fuel / EV / km, grey earlier marks). The eight walk-around
  photos are offered but not required there: `walkaroundRequired` is narrowed to rental `close`, the
  only leg damage billing assesses.

### 4. Behaviour carried from the mock-ups

| Behaviour | Where it comes from |
|-----------|---------------------|
| Row chips; flagged choice tinted as a problem; detail box appears only on a flagged choice | new: `VoucherField.flagged?: string[]`, `detailOn: 'flagged'` on `selectDetail` |
| "At open: X" under a close row whose answer differs from open; tinted when the new answer is flagged | new, pure helper comparing `close.<key>` with `open.<key>`; rental only |
| Grey "recorded at open" marks on the close diagram | engine (baseline / carried marks) |
| "Driven during rental: N km" / "Driven during service" / "Driven by customer"; warning if lower than the earlier stage | engine readings comparison; wording added if missing |
| Fuel lower than at open, or EV under 80 %, on rental close and replacement check-in → "$25 + GST surcharge plus top-up applies." | engine readings comparison; wording added if missing; a notice, never a block |
| "N to go" / "Complete" per stage | existing `sectionProgress` extended to count rows, readings, tick, name, signature |
| "Now" button | new, small |
| "All OK" (existing editor feature) | kept; fills each blank row with its first (good) choice |

Sign gate: a stage can be signed only when every required field and row is answered, a readings value
is present (fuel **or** EV), the acknowledgement is ticked and the name is typed — same gate the
engine and editor already enforce, with the new required set.

### 5. Wording

On screen, the short acknowledgement from the mock-ups:
- Open / handover: **"Vehicle examined and in good condition"** — "Accessories as listed above. Used with the rental agreement terms and conditions."
- Close / return: **"Vehicle returned as recorded"** — "A final inspection is done at our Service Centre. We will inform the hirer of any additional damage."
- Exchange stages: **"Condition checked, belongings removed"** — "Fuel/EV used during maintenance is at the hirer's expense. Goldbell is not liable for items left in the vehicle."

Footnotes on screen: "$25 + GST surcharge, plus top-up cost, if fuel is lower than at open or EV is under
80%. Top up with premium fuel." · "Hirer pays any parking charges incurred." · exchange adds "No charge
for fair wear and tear."

On the **PDF**, the existing full legal paragraphs (`OPEN_ACK`, `CLOSE_ACK`, `SWOP_ACK`, full footnotes)
are kept verbatim (builder's call — the customer signs the printed terms; shortening them is a legal
change nobody asked for).

### 6. Look and feel

The current voucher editor: `VoucherMasthead` (charcoal, gold rule, Fraunces title), header rail, staged
legs (active / upcoming / done), `VoucherSectionCard`, gold answered-dots, mono readouts, existing chip
style (`voucherFieldKinds.tsx`). New visual pieces — flagged chip state, "At open" hint, stage counter,
exchange vehicle headings — use status tokens (`--color-warning`, `--color-danger`, `--status-*`).
Phone-first; checked at 320 / 375 / 768. No new fonts or colours.

### 7. PDF

Template-driven as today, so the new sections print in order with their condition blocks. Additions:
the `details` strip printed at the top of each page; flagged answers in bold; the row detail printed
beside its answer; exchange stages grouped under Form 1 / Form 2. Golden PDF tests for one rental and one exchange template replace the old-template goldens.

### 8. Testing

- Unit: registry (ids, section keys, row lists exactly as above, the nine removed ids recognised as old forms),
  flagged / detail visibility, open-vs-close diff helper, stage progress, sign gate, schema validation.
- Component: row chips, "Now", exchange stage order and independent locking.
- Tests and fixtures written for the old templates are ported to the new ones or deleted with them;
  e2e condition spec moves to a new rental form. Old-voucher handling (list label, notice, `FORM_RETIRED`) is tested.
- Visual check on a phone-width screenshot of each form kind, light theme.

### 9. Damage billing

Damage billing (UAT) prices missing items by field key and by comparing answers, so the rental rows that
it reads keep the **legacy field keys**: `remoteKeySet` (shown as "Remote / key set"), `digitalCard`,
`spareTyre`, `carJackTools`, `breakdownSign`, `floorMats`, `cleanliness`. All other rows use the short
keys listed in §2. (In §2 read `keys`, `dcard`, `spare`, `tools`, `bsign`, `mats`, `clean` as these legacy keys.)

Changes in `src/server/damageBilling/inputs.ts` and `src/lib/damageBilling/*`:
- "Present / fine" is no longer "equals the first option, upper-cased". An answer is a problem when it
  is in the field's `flagged` list (case-insensitive), present when it is one of the other choices.
- **Key count**: `Qty 2` at open and `Qty 1` at close is a billable missing key (confirmed by Eliyazar);
  `Missing` at close is billable as today. Same count or more is not.
- Hirer / agreement no. / make-model are read from `details.*`.
- Cleanliness reads `Yes` / `No` as well as `YES` / `NO`.

### 10. Customer copy after every signed stage

Decided by Eliyazar: the CCR can send the customer a copy after **each** customer signature, by email
or WhatsApp.

- Today the PDF is generated only when every required signature on the voucher is in, and the send
  route answers 409 until then. Now a PDF is issued each time a stage is signed and locked:
  signed stages printed in full, unsigned stages printed as a one-line "Pending" block. Each issue is a
  new immutable file; the voucher keeps the latest as `pdfUrl`. The voucher stays `DRAFT` until the last
  required stage is signed, then becomes `SIGNED` as today.
- The existing **Customer copy** step (`_components/customerCopy/`) appears after each signed stage, with
  two actions: **Email** (existing server send, existing recipient rules, rate limit and audit) and
  **WhatsApp**. Skipping with a reason stays.
- **WhatsApp** (decided: option a) = the existing phone share sheet with the PDF attached
  (`sharePdf.ts`), under a button labelled "WhatsApp"; the CCR picks WhatsApp and the contact. Nothing
  is sent by the server, no public link, no WhatsApp Business API. Where the browser cannot share files
  the PDF is downloaded, as today. The record line reads "Shared from this phone at HH:mm" — FleetOps
  cannot know which app or contact was chosen, and must not claim it was sent.
- Offline: signing a stage offline queues the issue as today; the Customer copy step says a connection
  is needed and becomes available after sync.
- **Preview before signing** (added by Eliyazar 2026-11-16): on any stage that is not yet signed the CCR
  can tap "Preview PDF" to see the voucher as it would print, so the customer can read it before
  signing. The preview is rendered on request from the saved draft, carries a "DRAFT — NOT SIGNED"
  watermark on every page, is **not** stored as an issued file, does not change the voucher's status or
  `pdfUrl`, and cannot be emailed from FleetOps (the Customer copy step appears only after a signature).
  Needs a connection; unsaved edits are saved first.

### 11. A second CCR finishing a voucher

Decided by Eliyazar: the second exchange visit may be done by a different CCR. Vouchers are owner-only
today (another CCR gets 404).

- A voucher that is **linked to a job** can be opened and continued by any mobile user who has access
  to that job (the existing `callerJobAccess` check used by the condition baseline rules). Manual
  vouchers (no job) stay owner-only.
- Signed stages stay locked for everyone. Each stage records its own staff name (prefilled with the
  CCR completing it), and the audit log records which mobile user saved and signed each stage.
- The voucher appears in the second CCR's list when they have the job; the list shows who started it.
- This applies to rental vouchers too (Close by a different CCR than Open).

(Builder's call on mechanism: job access instead of an explicit hand-over step — no extra tap for the
first CCR, and it follows who is actually assigned. Cost if wrong: a CCR with job access but not meant
to touch the voucher can continue it; every action is audited.)

**Design as built (approved by Eliyazar 2026-11-17).**

Approaches considered: (1) job access — any mobile user on the voucher's job; (2) an explicit hand-over
step by the first CCR; (3) open to every CCR. Picked (1): no extra tap, follows who is assigned, and
every action is audited. (2) blocks the second visit when the first CCR forgets or is off shift; (3)
opens customer documents to people with no reason to see them.

- **One rule, two places.** `src/server/vehicleCondition/voucherAccess.ts` (`callerMayUseVoucher`):
  the CCR who started the voucher, or — for a job-linked voucher — a caller for whom `callerJobAccess`
  answers `OK`. The mobile routes use it through `getVoucherFormForCaller`
  (`src/server/vehicleVoucherForms/access.ts`); the condition store re-checks it under its own locks
  (readings save, photo upload / link, conditions read, PDF conditions). Anything else reads as 404.
- **The first CCR keeps access** after someone else continues the voucher. Both can edit an unsigned
  stage; the last save wins. A CCR taken off the job loses access; the CCR who started it never does.
- **List.** A CCR's list is their own vouchers plus, from the last 60 days, vouchers another CCR
  started on a job they are on (`sharedList.ts`), newest first. Those rows read "Started by <name>".
  The admin / branch-manager "every job" bypass applies when opening a voucher, not to the list.
- **Staff name.** Every stage is prefilled with the CCR who started the voucher. When a different CCR
  edits an unsigned stage, its staff name — still blank or still the starter's — becomes theirs
  (`withStageStaff`). A typed name is kept. Signatures are stored under the signer's own upload folder.
- **Not built:** a hand-over button, a notification to either CCR, a database change.

### 12. Simplifications (2026-11-17)

Approved by Eliyazar after testing the six forms on a phone (items A B C D E G). Not approved, so not
done: dropping long-term rows that duplicate the damage diagram, and dropping the exchange Address.

- **A — three forms in the picker.** The phone offers **Short-Term Rental**, **Long-Term Rental**,
  **Vehicle Exchange** (`src/lib/vehicleVouchers/families.ts`). Passenger / Commercial comes from the
  job's vehicle by the rule the condition engine uses for its diagram (`diagramTypeFor` over the fleet
  `vehicle_type` on the job card: car / SUV-MPV → Passenger, van / truck-pickup → Commercial). With no
  job, or a type that rule cannot place (bus, motorcycle, blank, unknown), the CCR is asked once, after
  picking the job: **Passenger** / **Commercial**. The six template ids, titles, stored `voucher_type`,
  API validation and old-form handling are unchanged.
- **B — Close starts from Open (rentals).** When Close becomes the active stage (Open signed), every
  blank Close checklist row takes Open's answer for the same key, flagged answers and their detail
  included. Not copied: date, time, acknowledgement, staff, remarks, readings / condition,
  `warningLights`. An answer already on Close is kept. The copy is saved like a typed answer (draft
  autosave → offline queue → sign gate) and never written to a signed leg. Whenever Close is the
  active, unsigned stage of a rental whose Open is signed (every visit, not only the one that made the
  copy), Close shows "Copied from Open rental — change anything that is different." Exchanges copy
  nothing.
- **C — date and time filled in.** A rental's Open date/time are set (Singapore wall clock) when the
  voucher is created. Close's are never set when it becomes active (Open signed): they are stamped,
  if still blank, on the CCR's first edit of the Close stage (ticking the acknowledgement counts), so
  a return is dated when the car comes back, not at handover. The automatic copy of Open's answers
  (B) is not an edit and stamps nothing. An exchange stage is stamped the same way, on the first edit
  in it. Only blanks are filled; both stay editable; a later stage is never stamped at creation.
- **D — one Remarks box per rental stage.** `exteriorRemarks` + `interiorRemarks` → one optional
  `remarks` (**Remarks**), on screen and on the PDF. An older draft with the two boxes shows / prints
  them joined ("Exterior: … / Interior: …") until a Remarks is saved (`src/lib/vehicleVouchers/normalize.ts`,
  read-time only; stored data and issued PDFs are not rewritten).
- **E — long-term Passenger hides cargo rows.** `rental-lt-passenger` has 31 rows (no `board`, `lpanel`,
  `rpanel`); `rental-lt-commercial` keeps 34. Sign gate and PDF follow the template.
- **G — wording.** Exchange Cashcard is **Yes / No** (stored Y / N read as Yes / No); exchange `items` is
  **Belongings** on every stage; sensors `fsens` / `rsens` are **OK / Faulty / Not fitted** (stored Yes →
  OK, No → Not fitted), Faulty flagged, still no All-OK default.

## Decisions log (2026-11-16)

| Point | Decision | By |
|-------|----------|----|
| Build approach | A — on the Phase 2B engine | Eliyazar |
| ST Commercial drops wheel-cap + 3 cargo rows | OK | Eliyazar |
| Damage wording | engine's type + Minor / Major, not MS / MD / DS / D / PC / × | Eliyazar |
| EV level | exact %, under-80 % notice applied to it | Eliyazar |
| PDF legal text | existing full paragraphs kept; short wording on screen only | Eliyazar |
| Customer copy timing | after each signed stage | Eliyazar |
| PDF preview before signing | yes — watermarked draft, not stored, not sendable | Eliyazar |
| Second CCR on exchange | allowed | Eliyazar |
| WhatsApp | share sheet with PDF (option a) | Eliyazar |
| Key count drop Qty 2 → Qty 1 | billable | Eliyazar |
| Old forms | all nine removed from code (option A); old rows kept, drafts not continuable | Eliyazar |
| Additional Key + CCE checklist forms | dropped, no replacement | Eliyazar |
| Warning-lights question stays on rental Close | yes | builder |
| `details` locks at first signature | yes | builder |
| Second-CCR mechanism | job access, audited | builder |
| Six ids (not three) for Passenger / Commercial | yes — printed title differs; ids carry no `-v2` suffix | builder |
| Rollout | forms exist only where Phase 2B is on; PROD release must ship with its migration + flags | constraint |

## Build order

One design, four parts that each leave working software:
1. Six templates replacing the nine, old-voucher handling, editor behaviour, details lock, PDF (§1–§8) + damage billing mapping (§9).
2. Draft PDF preview before signing + per-stage PDF issue + Customer copy with Email / WhatsApp (§10).
3. Second CCR via job access (§11).
4. UAT verification on phone widths; rollout notes for PROD alongside the Phase 2B runbook.

## Left to the builder

File layout, exact chip / hint styling within the tokens, how `details` is injected into the PDF page
header, wording of the "Pending" block, naming of helpers, whether "Now" sets device time or
server-corrected time (use what the editor's `timeNow` prefill uses).
