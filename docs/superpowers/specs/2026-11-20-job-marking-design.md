# Damage marking inside the detailing job — design

Date: 2026-11-20 · Status: **awaiting approval** · Branch `feat/job-marking` (from uat main `b4c1bb94`)

## 1. Problem

A CCR finishes a detailing job in the job form, then has to open Voucher Forms, pick the
job again, and redo the vehicle's readings and damage marking there before the customer
can sign. Two screens, the same facts twice, and the job can be picked wrongly (VF-000017
on 20 Nov was linked to the wrong job, so nothing was filled in).

## 2. What Eliyazar decided (2026-11-20)

1. Marking is offered on **every detailing job**, never mandatory.
2. A job can be **completed without it**.
3. **One signature per moment**: what happens at the same time is signed once.
4. The vehicle's **last recorded damage is shown as "already there"** by default.

Goal in his words: as user friendly as possible, and impressive to use.

## 3. The idea: one record, two doors

Marks are not copied from the job to the voucher. The job form and the voucher form open
**the same record**.

- The first time a CCR records condition from the job, the server finds the job's draft
  voucher or creates it, already linked to that job. The CCR never picks a job or a form.
- The marking sheet and readings in the job form read and write that voucher's condition.
- Opening the voucher later shows the same marks, odometer and fuel. The customer signs.

Nothing to keep in step, no new table, no change to how marks are stored.

A voucher is created only when the CCR first records something (a mark, "No new damage",
or confirmed readings). A job where marking is skipped leaves no empty voucher behind.

## 4. Which voucher, which stage

| Job | Voucher form |
|---|---|
| Has a replacement vehicle | Exchange (Passenger / Commercial from the vehicle type) |
| No replacement | Exchange, customer vehicle only — the Replacement tab is not shown and its two stages are not needed to finish the voucher (new rule, see §7) |
| Open / Close rental lane | Rental — short- or long-term is asked once, as today |

The stage on screen follows where the job is:

| Job step already in the form | Voucher stage it fills |
|---|---|
| Customer car collected | Customer vehicle · Check-in |
| Replacement handed over | Replacement · Check-out |
| Customer car returned | Customer vehicle · Check-out |
| Replacement returned | Replacement · Check-in |

The dashboard reading the CCR already takes at each of these steps (odometer, fuel / EV,
photo) becomes the stage's reading. It is not typed again.

## 5. What the CCR sees

### In the job form — Vehicle section

A new **Vehicle condition** block under the mileage fields:

- A small drawing of the vehicle (the one-sheet layout) with its pins, the stage name,
  and one line of state: "Not recorded", "3 marks · 1 new", "No new damage", "Signed".
- **Mark damage** opens the marking sheet full screen: the same drawing, pins, damage
  type, severity and photos as in the voucher today.
- **No new damage** — one tap. Confirms the readings and that every carried mark is
  still there.
- Damage from the last visit is already on the drawing in grey (§8).
- The block never blocks Save, Submit or completing the job, and never turns the
  section amber.
- The block stays usable after the job form itself goes read-only, until the stage is
  signed. A viewer who is not on the job sees it read-only.

### Hand to customer

One button, from the job or the voucher: **Customer sign**.

The phone turns into a clean customer screen: vehicle plate and model, the drawing with
its pins, odometer and fuel, the short acknowledgement, a name box and a large signature
box. No form fields, no navigation. After signing, the PDF is issued and the send sheet
(Email / WhatsApp) opens as it does today.

Before that screen opens, the CCR answers the few things only they know (cashcard,
belongings, remarks) on a short "Before handing over" step. Date, time and staff name
fill themselves.

### One signature per moment

| Moment | Covers | Signatures today → new |
|---|---|---|
| Collection | Customer vehicle Check-in + Replacement Check-out | 2 → 1 |
| Return | Customer vehicle Check-out + Replacement Check-in | 2 → 1 |

With no replacement each moment already has one stage. The customer screen shows both
vehicles of the moment. The PDF keeps a signature under each stage; both carry the same
signature, name and time.

## 6. Build phases

**Phase 1 — marking in the job (the request).**
Job-linked voucher found or created on first use; Vehicle condition block and marking
sheet in the job form; readings taken from the job's dashboard checks; "No new damage";
works offline. The voucher shows it all; signing there is unchanged.

**Phase 2 — hand to customer.**
Customer sign screen; one signature per moment; "Before handing over" step; the
customer-vehicle-only exchange for jobs without a replacement.

**Phase 3 — the car remembers.**
Wider carry-over (§8); photo-first marking (take the photo, tap the spot, details after).

Each phase is usable on its own and ships separately.

## 7. How it works

**Find or create the job's voucher (server).**
New `POST /api/mobile/assignments/[id]/voucher`. Caller must be on the job
(`callerJobAccess`). Inside one transaction under an application lock on the job id:
return the job's newest DRAFT voucher of the expected form, else create it through the
existing create path (`withJobFacts`, same validation). The lock is what makes it safe to
call twice — voucher creation has no dedupe today. A voucher the CCR started by hand for
that job and form is reused. No schema change.

**Write condition from the job (server).**
New `PUT /api/mobile/assignments/[id]/condition/[sectionKey]`. Finds or creates the
voucher as above, then calls the existing `upsertCondition` with the existing payload
(`conditionPayloadSchema`). All existing rules apply unchanged: section lock after
signature, carry of baseline marks, plate and diagram taken from server context.
`GET /api/mobile/assignments/[id]/condition` returns the voucher id (or none), each
stage's condition, lock state, baseline and reading prefill.

One job-scoped write means an offline save is a single queued item — the phone does not
need a voucher id that does not exist yet.

**Phone.**
The block reuses `ConditionMarksEditor`, `DiagramCanvas`, `MarkSheet`, the photo
upload and `useConditionAutosave`; a job-side data hook replaces `useVoucherConditions`.
New offline kind `job-condition` (one per job and stage, latest wins) with a label in
`queueDescribe.ts`. `QUERY_CACHE_BUSTER` is bumped only if the job card's shape changes.

**One signature per moment (Phase 2, server).**
New `POST /api/mobile/voucher-forms/[id]/sign-moment` taking several slot keys and one
signature image. One transaction runs every stage's existing checks; all stages sign or
none do. Calling the existing sign twice is not used — a failed second stage would leave
the first signed. The PDF and the integrity check already accept two slots that point at
one image.

**Voucher without a replacement (Phase 2).**
A voucher whose job has no replacement records that on creation; its Replacement stages
are hidden and are not required for the voucher to be complete. Server rule, enforced
where the last signature finalises the voucher. If a replacement is added to the job
later, the stages come back.

**Flag.** `JOB_MARKING_ENABLED` (needs `VEHICLE_CONDITION_ENABLED`). Off = today's
behaviour. Lets PROD take the code before the feature is switched on.

## 8. The car remembers

Already there: a Check-in starts from the vehicle's latest signed Check-out on any
voucher within 400 days, each old mark shown as "already there" with Still there /
Repaired.

Phase 3 widens it: any stage starts from the vehicle's latest signed condition of either
kind, so a replacement car handed out shows what was recorded when it last came back.
Until a vehicle has one signed voucher there is nothing to carry — its first visit
starts clean.

## 9. Rules kept

- Marks stay as (view, x, y) on `fc_vehicle_conditions`; no migration in Phase 1.
- A signed stage cannot be edited — from the job or the voucher.
- A customer never receives a PDF missing a stage they signed.
- Access: on the job, or the voucher's creator. Unchanged.
- Offline: every new write queues and replays; signing waits for its saves.
- Money, vehicle masters and the workflow engine are not touched.

## 10. Not in this work

- The office web screens (Vehicle checks still uses view tabs).
- Damage billing rules.
- Making marking mandatory, or blocking any job step on it.
- Linking a reading on one job to a voucher on another job.

## 11. Risks

| Risk | Handling |
|---|---|
| Marking opened from a job whose vehicle type gives no Passenger / Commercial answer | Ask once in the block, as the voucher does today |
| Two CCRs on one job mark at the same time | Existing rule: last save wins, both see the same record |
| Job-side save while offline, voucher never created | The queued item creates it on replay; the block shows "Saved on this phone" |
| One signature covering a stage the customer did not look at | Customer screen shows every vehicle of the moment before the signature box |
| Rental jobs: wrong term picked | Short / long term asked once; can be changed until the first signature |

## 12. Questions still open

1. Rental jobs — is asking short- or long-term once acceptable, or should it come from
   the agreement?
2. Hand to customer — the customer's name: typed each time, or pre-filled from the job's
   user name and editable?
3. After "Customer sign" — send the PDF automatically to the job's email when there is
   one, or always show the send sheet first?
