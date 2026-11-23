# Mid-visit dashboard checks — Collected and Delivered

**Date:** 2026-10-01
**Status:** Approved (walked through with the user)
**Extends:** `2026-10-01-start-vehicle-choice-design.md`, `2026-09-30-dashboard-readings-design.md`
**Surfaces:** mobile detailing form (Collected, Delivered, Completed Job, Submit),
mobile vehicle-reading route, job card, Command Center job details.

## Gap

Start now reads whichever vehicle the CCR drove out with. The *other*
vehicle changes hands mid-visit, but the mid-visit milestones had no check:

- Start = replacement → Delivered → done. Customer vehicle never read.
- Start = customer → Delivered hands the replacement over with no reading
  until Completed Job.

## Change

| Moment | Button | Check due |
|---|---|---|
| CCR takes the customer vehicle | **Collected** | Customer vehicle (`USER / COLLECTED`), when this visit has no customer reading yet |
| CCR hands the replacement over | **Delivered** | Replacement `HANDOVER`, unless this visit's Start already read the replacement |
| Fallback | **Completed Job / Submit** | Whichever is still missing — customer first, then replacement (today only the replacement) |

The gate pattern is the existing one (`guard(action)`): the action runs at
once when nothing is due, else the dashboard check sheet opens and the
action runs once the reading is filed. "Not now" cancels the action.

Exempt as before: recovery lane, Open / Close Rental legs. Option A stands:
a replacement read at Start is a `START` row; Completed Job still files its
`HANDOVER`.

## Data

- New `stage` value `COLLECTED` for role `USER`. No migration — the column
  has no CHECK constraint.
- `POST …/vehicle-reading` accepts `{ role: 'USER', checkpoint: 'COLLECTED', visitSeq }`:
  floor = the customer vehicle's last servicing mileage; also sets
  `fc_detailing_jobs.current_mileage` (not on a replayed duplicate).
  `visitSeq` is captured on the device so a reading queued offline lands on
  the visit it was taken for even if that pair completed before replay; it
  must be one of the caller's pairs, else the caller's open pair is used
  (null on a legacy job without pairs).
- Job card gains `customerReadVisitSeqs` and `replacementStartVisitSeqs`
  (STRING_AGG of visit seqs per role/stage; a legacy NULL seq is 0). The
  app matches them to the current pair's seq, so advancing to the next visit
  in-page starts it unread. Card shape changed → `QUERY_CACHE_BUSTER` v4.
- Offline: queue id `…:reading:USER:COLLECTED:<visitSeq>`; replacement ids
  unchanged so older queued items still replace rather than duplicate.

## Command Center

Readings panel: *Customer vehicle · Collected · visit NN*. Visit number shown
on every per-visit row (Start for either vehicle, Collected).

## Tests

Route: customer COLLECTED saves on the captured visit (also after that pair
completed; foreign seq falls back; legacy null) and sets the job mileage, floors at the customer's service km, no mileage write on duplicate,
works without a replacement plate, rejects USER + HANDOVER. Card flags per
visit. Offline wrapper id/body. `useCustomerCheck` guard/exemptions/error.
`guardDelivery` asks unless the replacement was read at Start. Panel label.

## Amendment 2026-11-23 — read with the customer only

Field feedback: the readings that matter are the two taken with the customer.

| Visit | Customer vehicle is read |
| --- | --- |
| Collection (takes the vehicle from the customer) | at Start, or at Collected when Start read the replacement — unchanged |
| Movement in between (workshop to workshop, workshop to HQ) | never — Start no longer asks |
| Return ("Returning of Vehicle" on a Ready To Return job) | at the **Return** press; Collected there is the pick-up from the workshop and asks nothing |

- `customerReadingPoint` (`_lib/detailingFormFlags.ts`) decides: a visit is in
  between when another visit on the job has Collected the vehicle and none has
  Returned it since; on a Ready To Return job, every visit other than
  "Returning of Vehicle" is in between. Rental legs and the recovery lane keep
  their own rules.
- The Return reading is stored as `USER / RETURN` on the visit (no schema
  change: `stage` is free text) and becomes the job's current mileage. Queue id
  `…:reading:USER:RETURN:<visitSeq>`. A marked Customer car · Out files it with
  no sheet, as for the other checks.
- Completed Job / Submit still fall back to the check on the collection and
  return visits. Replacement checks (handover / return) are unchanged.
- The voucher's Customer car · Out prefill takes the `USER / RETURN` reading
  first.
