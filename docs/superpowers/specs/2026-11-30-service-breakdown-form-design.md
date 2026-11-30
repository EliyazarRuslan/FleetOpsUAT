# Service Breakdown Form — design

Date: 2026-11-30 · Status: approved by Eliyazar 2026-11-30 · Branch `feat/service-breakdown-form`

## Why

SRTs attending a breakdown that ends **Fixed on site** or **Outsourced** still use the
Vehicle Exchange Form, which is built around damage markings and vehicle hand-overs that
do not happen on those jobs. Goldbell's paper/Jotform practice for these jobs is a
**Service Breakdown Form**: what broke, when the SRT was activated / arrived / finished,
what was done, signed by the staff member and acknowledged by the customer. The reference
layout is the Goldbell "Service Breakdown" page Eliyazar shared (claude.ai artifact
2EQAZ18CfwP2kbtju2Wsdq).

Outsourced jobs come in three kinds — **Tyre, Battery, Towing** — and the office needs to
tell them apart.

## Goals

- A signed Service Breakdown Form PDF for every recovery job whose vehicle outcome is
  Fixed on site or Outsourced, made on the phone, emailed like vouchers.
- Outsourced carries a required type: Tyre / Battery / Towing, visible in Command Center
  and Recovery Completed (and its export).
- Fields the job already knows are filled for the SRT.

## Non-goals

- No damage drawing / walk-around photos on this form.
- Sent to workshop does not change: it keeps the Vehicle Exchange Form.
- No change to detailing (non-recovery) jobs, rentals or the pre-open check.
- No new claim/incentive rules.

## Anti-goals

- The SRT must never sign two forms for one job by accident, or lose a signed form when
  changing the outcome.
- No migration on a live DB without sign-off (prefer none at all).

## Approaches considered

1. **New template in the existing voucher system (chosen).** Add a `service-breakdown`
   voucher type to the template registry; signing, PDF, email, offline queue, locks and
   the voucher list carry over. Cost: the voucher engine must accept a template with no
   stages / condition sections.
2. Separate standalone form with its own table, PDF and email — duplicates everything the
   voucher engine already does; rejected.
3. Extra section on the job form, printed with the job report — Eliyazar chose a signed
   PDF instead.

## Design (as decided)

### Vehicle outcome

- Outcomes stay: Fixed on site (RETURNED), Sent to workshop (WORKSHOP), Outsourced
  (OUTSOURCED).
- Picking **Outsourced** reveals **Tyre / Battery / Towing**; one is required before the
  job can be filed.
- Stored the way outcomes are stored today (the action kind encodes the outcome in
  `fc_detailing_job_actions`), so no schema change; the vendor stays in `detail`.
- Shown wherever the outcome shows: Command Center history, Recovery Completed and its
  export ("Outsourced · Towing · <vendor>").

### Which form "Open voucher" opens (recovery jobs only)

| Outcome on the form | Form |
|---|---|
| Fixed on site | Service Breakdown Form |
| Outsourced (any type) | Service Breakdown Form |
| Sent to workshop | Vehicle Exchange Form (unchanged) |
| not picked yet | Vehicle Exchange Form (today's behaviour) — *builder may instead ask for the outcome first; see open items* |

Switching outcome after a form was started: an **unsigned** form of the other type is
replaced; a **signed** one stays and the outcome switch that would need the other form is
blocked with a message. (My call — Eliyazar approved.)

### Form content (follows the reference page)

1. **Breakdown** — activation date, activation time, nature of breakdown (multi-pick:
   Tyre punctured, Tyre damaged, Accident, AdBlue, Wiper, Towing *(outsource)*,
   Tyre / battery *(outsource)*, Others → "please state"), breakdown details, breakdown
   location.
2. **Customer & vehicle** — vehicle no. (user), model, mileage (km), customer name,
   contact number.
3. **Response** — Activated / Arrived on site / Completed times (with response, on-site
   and total durations), action taken (Fixed on site / Swap vehicle / Towed to workshop /
   Others), action details, replacement vehicle no. and make & model.
4. **Signatures** — Done by (staff name + signature), Acknowledged by (customer name +
   signature).
- No condition drawing, no walk-around photos. Job photos print as on vouchers.
- Header/footer: Goldbell Car Rental Pte Ltd, 743 Lor. 5 Toa Payoh #08-02, Singapore
  319457, +65 6838 6300; work order no. = the job card no.

### Filled from the job

Plate, model, customer name, contact, location (job address), mileage (latest customer
reading), replacement plate/model when one went out, activation = dispatch time, arrived
= Start pressed, completed = when the SRT presses "Now" (or files). Action taken follows
the outcome: Fixed on site → "Fixed on site"; Outsourced → "Others" with details
"Outsourced · <type> · <vendor>". Every filled field stays editable until signed.

### PDF and sending

Rendered by the voucher PDF engine in this layout; sent with the existing voucher email
flow; listed in the voucher list as "Service Breakdown Form".

## Constraints

- Templates are data in `src/lib/vehicleVouchers/registry.ts`; mobile renderer, API
  validation and PDF all read the same entry.
- Pre-open check (Phase 2E) is UAT-only and must not reach PROD; this work must not
  depend on it or its gating.
- react-doctor stays 100; tokens only, no hard-coded hex in components.
- Ships to UAT first, then PROD on Eliyazar's word.

## Left to the builder

- Exact field keys, section keys and slot keys (follow registry conventions).
- Whether the "not picked yet" case opens the exchange form or prompts for the outcome
  first (prefer the prompt if it is a small change; otherwise keep today's behaviour).
- Passenger/Commercial split: one template for both unless the engine requires a class.
- How the outcome type is encoded (new action kinds per type, or a typed detail) as long
  as old rows still read as "Outsourced".

## Decisions made while building (2026-11-30)

- Keys: template `service-breakdown`, sections `breakdown` / `vehicle` / `response` /
  `signoff`, slots `breakdown-staff` (Done by) and `breakdown-customer` (Acknowledged by).
- No outcome picked yet → today's exchange form (no prompt added).
- One class-less template (`vehicleClass: null`), listed in `JOB_ONLY_VOUCHER_TYPES`; the
  manual voucher picker and `POST /api/mobile/voucher-forms` never create it.
- Outsourced type rides in the outcome `detail` as `"Towing · <vendor>"`; old vendor-only
  rows read as untyped. The report API accepts a missing type (older offline phones).
- Nature of breakdown is one pick with "Please state" on Others (no multi-select kind in
  the engine); response/on-site/total durations are not printed.
- Mileage is a field on this form (prefilled from the job reading) — the "no reading
  fields" invariant now applies only to templates with a damage drawing.
- Switching forms happens under the job's voucher lock: unsigned drafts of the other form
  are voided; a signed one (or one signed mid-void) returns 409 `OTHER_FORM_SIGNED`, shown
  on the job and blocking Submit on that outcome.
- A signature now issues the PDF only when it completes its stage (two signers here).
