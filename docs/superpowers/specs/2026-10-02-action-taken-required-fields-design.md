# "Action Taken" field + admin-configurable required fields

**Date:** 2026-10-02
**Status:** Approved in chat (both forms; admin decides mandatory fields)
**Surfaces:** mobile Breakdown report form, mobile Detailing / Recovery job
form, their submit APIs, Command Center job details, Recovery / Job
Completed pages, Recoveries case detail, Settings → Required Fields.

## 1. Action Taken

Free text (max 2000) describing what the SRT / CCR did on site.

| Form | Storage | Shown on web |
|---|---|---|
| Breakdown report (`/m/assignments/breakdown`) | `breakdown_reports.action_taken` (Prisma `actionTaken`) | Recoveries case detail (mobile report block) |
| Detailing / Recovery job (`/m/assignments/detailing`) | `fc_detailing_jobs.action_taken` | Command Center job details (Notes card, read-only), Job Completed detail, Recovery Completed detail |

Default **required** on both forms (see §2). Rides in the existing report
payloads (`notes` JSON for breakdown; `actionTaken` on the detailing report
body) so offline-queued submissions carry it unchanged. Saved into the mobile
draft like Remarks.

## 2. Required-field rules

**Catalog (code):** `src/lib/formRules/catalog.ts` lists, per form, the
fields an admin may toggle, with label and default. Core identity fields
(vehicle number, job type) are listed as *locked* — always required, shown
greyed. Everything not in the catalog keeps its hard-coded behaviour.

Forms in scope now: `mobile-breakdown-report` (11 fields) and
`mobile-detailing-job` (Vehicle Number · locked, Job PIC, Action Taken,
Remarks — only fields whose inputs show the marker and error).
Adding a form later = add its entry to the catalog and read the rules in
that form.

**Overrides (DB):** `fc_form_field_rules (form_key, field_key, required BIT,
updated_by, updated_at, PK(form_key, field_key))`. Effective rule = override
if present, else catalog default. Missing table → defaults (same tolerance
as `fc_cron_settings`).

**APIs**
- `GET /api/settings/form-rules` → every form with fields
  `{ key, label, required, defaultRequired, locked }` (super_admin).
- `PUT /api/settings/form-rules` `{ formKey, fieldKey, required }` → upsert,
  audit-logged; locked fields rejected (400).
- `GET /api/mobile/form-rules` → `{ [formKey]: { [fieldKey]: boolean } }`
  for any signed-in mobile user. Cached offline (query key
  `mobile-form-rules`, persisted; stale 5 min).

**Settings UI:** new section "Required Fields" (System group, super_admin):
one card per form, a toggle per field, locked fields disabled with a lock
hint, "default" marker when the value equals the catalog default. Saves on
toggle; shows who/when last changed.

**Enforcement**
- Mobile forms read the rules: `*` marker and "Required" error come from the
  effective rule; submit is blocked while a required field is blank.
- Web shows Action Taken read-only (Command Center Notes card, Completed
  pages); editing stays on the phone, so no `*` marker on web.
- Server stays lenient for configurable fields: schemas accept blank, the
  route logs a warning when a required field arrives blank. A queued
  offline submission must never be stranded by a rule that changed after
  it was captured (same stance as the mileage / reading gates). Field
  length limits and non-configurable schema rules still reject.

## 3. Migration

`scripts/add-action-taken-and-form-rules.ts` (idempotent): two
`action_taken NVARCHAR(2000) NULL` columns + `fc_form_field_rules`. Prisma
schema gains `actionTaken`. Run on UAT (this session) and PROD (T-SQL for the
user) **before** deploying this code: the new column is in explicit SELECTs
(mobile card, Job Completed, Recovery Completed) and in the Prisma model, so
an un-migrated DB fails those reads. Card gained `actionTaken` → query-cache
buster v5; the rules query is persisted on its own key.

## 4. Tests

Catalog/effective-rules helpers; `validateBreakdown` with rules; detailing
`missingRequired`; settings API GET/PUT (locked rejected, upsert); mobile
rules route; breakdown + detailing report routes accept `actionTaken` and log
on blank-required; Settings section renders toggles; web display of the new
field.
