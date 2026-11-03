# M2 — Quotation lifecycle (server)

Read first: spec §4, §5, §6, §8, §15; `src/server/workshopQuotations.ts`; `src/server/workflow/engine.ts` (`startInstance`, `cancel`); `src/server/workflow/projections/quotation.ts`; `src/server/sync/detailingToWorkshop.ts`; `src/app/api/mobile/detailing-reports/route.ts` (`parkJobAtWorkshop`, ~l.822); `src/app/api/quotations/portal/[token]/submit/route.ts`.

Status vocabulary (quotations.status): `AWAITING_VENDOR` → `PENDING` (submitted, in approval) → `APPROVED` | `REJECTED`; `WITHDRAWN`. "Authorised" = APPROVED with `authorised_at`. `kind` = `ORIGINAL` | `SUPPLEMENTARY`.

---

### Task 2.1: State machine (pure)

**Files:** Create `src/lib/vendorPortal/quotationState.ts`, Test `quotationState.test.ts`

```ts
// Which vendor actions a quotation allows (spec §6.2). Pure — the repository
// re-checks the same rule in SQL (status + revision guard) under a row lock.
export type QuotationStatus = 'AWAITING_VENDOR' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
export type VendorAction = 'SAVE_DRAFT' | 'SUBMIT' | 'AMEND' | 'WITHDRAW' | 'READY_RETURN' | 'ADD_SUPPLEMENTARY';

const ALLOWED: Record<VendorAction, readonly QuotationStatus[]> = {
  SAVE_DRAFT: ['AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN'],
  SUBMIT: ['AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN'],
  AMEND: ['PENDING'],
  WITHDRAW: ['PENDING'],
  READY_RETURN: ['APPROVED'],
  ADD_SUPPLEMENTARY: ['APPROVED'],
};

export function canVendor(action: VendorAction, status: string): boolean {
  return (ALLOWED[action] as readonly string[]).includes(status);
}

export function vendorStatusLabel(status: string, authorisedAt: string | null): string {
  switch (status) {
    case 'AWAITING_VENDOR': return 'Quote needed';
    case 'PENDING': return 'Waiting for approval';
    case 'APPROVED': return authorisedAt ? 'Authorised — proceed' : 'Approved';
    case 'REJECTED': return 'Rejected — please revise';
    case 'WITHDRAWN': return 'Withdrawn';
    default: return status;
  }
}
```

Tests: a table over every (action × status) pair asserting exactly the ALLOWED set; labels. Commit `feat(vendor-portal): quotation state machine`.

---

### Task 2.2: Totals (pure, server authority)

**Files:** Create `src/lib/vendorPortal/totals.ts`, Test `totals.test.ts`

```ts
// Server-side quotation maths (spec §15 "price tampering"): every figure is
// recomputed from quantity × unit price; client totals are ignored.
import { z } from 'zod';

export const LINE_TYPES = ['material', 'labor', 'service', 'other'] as const; // DB item_type vocabulary; LINE_TYPE_LABELS for display
export const MAX_LINES = 50;

const money = z.number().finite().min(0).max(9_999_999.99)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'At most 2 decimal places');

export const vendorLineSchema = z.object({
  itemType: z.enum(LINE_TYPES),
  description: z.string().trim().min(1).max(500),
  quantity: z.number().finite().positive().max(99_999),
  unitPrice: money,
});
export const vendorLinesSchema = z.array(vendorLineSchema).min(1).max(MAX_LINES);
export type VendorLine = z.infer<typeof vendorLineSchema>;

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
export const GST_RATE = 0.09;

export interface PricedLine extends VendorLine { totalPrice: number; sortOrder: number }
export interface QuoteTotals { lines: PricedLine[]; subtotal: number; taxAmount: number; totalAmount: number }

export function priceLines(lines: readonly VendorLine[]): QuoteTotals {
  const priced = lines.map((l, i) => ({ ...l, totalPrice: round2(l.quantity * l.unitPrice), sortOrder: i + 1 }));
  const subtotal = round2(priced.reduce((s, l) => s + l.totalPrice, 0));
  const taxAmount = round2(subtotal * GST_RATE);
  return { lines: priced, subtotal, taxAmount, totalAmount: round2(subtotal + taxAmount) };
}
```

Before implementing, check `src/server/money.ts`: if `GST_RATE`/`computeTotals` already give identical rounding, import them instead of redefining (DRY) and keep only `priceLines`. Tests: 1.005 × 3 rounding, 3 dp rejected, 51 lines rejected, negative rejected, subtotal/GST/total exact for a 3-line quote. Commit `feat(vendor-portal): server-side quotation totals`.

---

### Task 2.3: Routing (pure)

**Files:** Create `src/lib/vendorPortal/routing.ts`, Test `routing.test.ts`

```ts
// Which approval process a quotation enters (spec §6.1, §6.3, D2): the
// vendor's cost before GST. ORIGINAL: its own subtotal. SUPPLEMENTARY: the
// job's already-approved subtotal + this one (cumulative, Q3).
export const DEFAULT_MANAGER_THRESHOLD_SGD = 1000;
export type ApprovalProcessKey = 'GB_QUOTA' | 'GB_QUOTA_MGR';

export function approvalProcessFor(args: {
  subtotal: number;
  approvedSubtotalOnJob: number;
  kind: 'ORIGINAL' | 'SUPPLEMENTARY';
  threshold?: number;
}): ApprovalProcessKey {
  const limit = args.threshold ?? DEFAULT_MANAGER_THRESHOLD_SGD;
  const basis = args.kind === 'SUPPLEMENTARY' ? args.approvedSubtotalOnJob + args.subtotal : args.subtotal;
  return Math.round(basis * 100) > Math.round(limit * 100) ? 'GB_QUOTA_MGR' : 'GB_QUOTA';
}
```

Tests: 999.99 / 1000.00 → GB_QUOTA; 1000.01 → GB_QUOTA_MGR; supplementary 900 + 100 → GB_QUOTA, 900 + 100.01 → MGR; custom threshold. Commit.

---

### Task 2.4: Vendor DTO allow-list mappers (pure)

**Files:** Create `src/lib/vendorPortal/dto.ts`, Test `dto.test.ts`

```ts
// Allow-list mappers for everything the vendor API returns (spec §15:
// markup and customer prices never leave the server for a vendor).
export interface VendorLineDto { itemType: string; description: string; quantity: number; unitPrice: number; totalPrice: number }
export interface VendorQuotationDto {
  id: number; ref: string; kind: string; status: string; statusLabel: string; revision: number;
  subtotal: number; taxAmount: number; totalAmount: number;
  rejectionReason: string | null; submittedAt: string | null; authorisedAt: string | null;
  estimatedReadyAt: string | null; lines: VendorLineDto[];
}
export function toVendorLineDto(row: Record<string, unknown>): VendorLineDto { /* pick the 5 fields, Number() coercion */ }
export function toVendorQuotationDto(row: Record<string, unknown>, lines: Record<string, unknown>[]): VendorQuotationDto { /* pick fields; statusLabel via vendorStatusLabel */ }
export const FORBIDDEN_VENDOR_KEYS = /markup|customer_?(unit|total|price)|margin|approved_by|rejected_by|assigned_approver/i;
```

Test: build a row object containing `markup_factor`, `customer_total`, `approved_by`, then `JSON.stringify(toVendorQuotationDto(row, [lineWithMarkup]))` must not match `FORBIDDEN_VENDOR_KEYS`. Commit.

---

### Task 2.5: Engine — additive `cancelForObject` ⚠️ PROTECTED AREA — get user approval before merging

**Files:** Modify `src/server/workflow/engine.ts`, `src/server/workflow/index.ts`; Test `engine.test.ts` (extend)

Why: a vendor is not a workflow actor, so `cancel()` (which requires `canActOnInstance`) refuses. Add a system cancel that records a NULL actor (same as ESCALATE rows, D-02) with the reason in the comment.

```ts
/**
 * System cancel of the open instance on an object (vendor withdraw/amend,
 * spec 2026-10-19 §6.2). No actor permission check — callers are trusted
 * server code that has already authorised the requester. Records a CANCEL
 * action with a NULL actor and the reason. Returns ok(null) when nothing is
 * open; fails when the instance was already decided (caller maps to 409).
 */
export async function cancelForObject(input: {
  objectType: WorkflowObjectType;
  objectId: string;
  reason: string;
}): Promise<ApiResponse<WorkflowInstance | null>> {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const open = await repo.getOpenInstanceForObject(input.objectType, input.objectId, new sql.Request(tx), true);
    if (!open) { await tx.commit(); return ok(null); }
    await repo.updateInstanceStatus(open.id, 'cancelled', new sql.Request(tx));
    await repo.insertAction({
      instanceId: open.id, fromStepKey: open.currentStepKey, toStepKey: null,
      action: 'CANCEL', actorUserId: null, comment: input.reason.slice(0, 500),
    }, new sql.Request(tx));
    await tx.commit();
    return ok({ ...open, status: 'cancelled' });
  } catch (err) {
    await tx.rollback().catch(() => {});
    console.error('cancelForObject failed:', err);
    return fail('Could not cancel the approval');
  }
}
```

Check `repo.getOpenInstanceForObject` accepts `(type, id, request?, lock?)`; if it doesn't, add an optional `request` + `lock` (UPDLOCK, HOLDLOCK) parameter the same way `getInstanceById` does — additive, default behaviour unchanged. Confirm `insertAction` accepts `actorUserId: null` (ESCALATE does).

Tests: open pending → cancelled + CANCEL action with null actor; none open → ok(null), no writes; DB error → rollback + fail. Existing engine tests must stay green.

- [ ] **Before committing:** show the diff to the user and get an explicit OK (AGENTS.md "Protected"). Commit `feat(workflow): system cancelForObject for vendor withdraw`.

---

### Task 2.6: Manager approval process seed

**Files:** Create `scripts/seed-quotation-manager-workflow.ts`

Mirror `scripts/seed-workflow-processes.ts` `APPROVAL_FLOW('ROLE', 'manager')`: process `GB_QUOTA_MGR`, name "Quotation Approval — Manager (> threshold)", object type `QUOTATION`, **enabled=1, active=0**, idempotent existence checks, prints the users holding role `manager` (warn loudly if none — Ben's login must hold `manager`). `--apply` flag required to write. No test file (script); dry-run output pasted into the PR notes. Commit.

---

### Task 2.7: Vendor-scoped repository

**Files:** Create `src/server/vendorPortal/repository.ts`, Test `repository.test.ts`

Rule: **every exported function's first argument is `vendorId: string`** and every query has `vendor_id = @vendorId` (or joins through `workshop_jobs.vendor_id`). Reads on `getReadPool()`.

```ts
export interface VendorJobSummary {
  workshopJobId: string; vehicleNumber: string; vehicleModel: string | null; jobRef: string | null;
  status: string; quotationId: number | null; quotationStatus: string | null; statusLabel: string;
  releasedAt: string | null; updatedAt: string;
}
export async function listVendorJobs(vendorId: string, opts: { bucket: 'ACTION' | 'PENDING' | 'AUTHORISED' | 'HISTORY'; page: number }): Promise<{ rows: VendorJobSummary[]; total: number }>;
export async function getVendorJob(vendorId: string, workshopJobId: string): Promise<VendorJobDetail | null>; // vehicle, CCR scope/remarks, CCR photo URLs (read-only), quotations[] via toVendorQuotationDto, timeline[]
export async function getVendorKpis(vendorId: string): Promise<{ awaitingQuote: number; pendingApproval: number; authorised: number; avgApprovalHours: number | null }>;
export async function lockQuotationForVendor(tx: sql.Transaction, vendorId: string, quotationId: number): Promise<LockedQuotation | null>; // SELECT … WITH (UPDLOCK, HOLDLOCK) WHERE id=@id AND vendor_id=@vendorId
export async function recentLineDescriptions(vendorId: string): Promise<string[]>; // last 20 distinct, for templates
```

Pagination: `ORDER BY updated_at DESC OFFSET @off ROWS FETCH NEXT 50 ROWS ONLY` + `COUNT(*) OVER()`. Timeline built from `quotation_revisions` + workflow actions (`fc_workflow_actions` joined via instance object_id) + `workshop_jobs.completed_at`; actor display for staff = name, for vendor = display_name; never expose staff emails.

Tests: every SQL string issued contains `@vendorId` (spy on `request().input`), `getVendorJob` returns null for another vendor's job, DTOs pass the FORBIDDEN_VENDOR_KEYS check. Commit.

---

### Task 2.8: Release job to vendor (auto-create)

**Files:** Create `src/server/vendorPortal/release.ts`, Test `release.test.ts`; Modify `src/app/api/mobile/detailing-reports/route.ts` (after the report transaction commits, when `parkJobAtWorkshop` ran) and `src/app/api/detailing/route.ts` (where status becomes WORKSHOP, after `syncDetailingToWorkshop`).

```ts
export type ReleaseResult =
  | { kind: 'RELEASED'; quotationId: number; vendorId: string }
  | { kind: 'VENDOR_NOT_SET'; workshopJobId: string }
  | { kind: 'ALREADY_RELEASED'; quotationId: number }
  | { kind: 'SKIPPED'; reason: string };

/** Idempotent. Ensures the workshop job, resolves the vendor, creates an AWAITING_VENDOR quotation, notifies vendor users. */
export async function releaseToVendor(args: { detailingJobId: string; workshopName: string | null; releasedBy: number | null }): Promise<ReleaseResult>;

/** Normalised exact-name match among active WORKSHOP vendors; ambiguous or none → null. */
export function resolveVendorByName(name: string | null, vendors: ReadonlyArray<{ id: string; name: string }>): string | null;
// normalise: lower, trim, collapse spaces, strip "pte ltd"/"pte. ltd."/"ltd"/punctuation.

/** CCE picks/changes the vendor (Workshop page) while AWAITING_VENDOR. */
export async function assignVendor(args: { workshopJobId: string; vendorId: string; actorUserId: number }): Promise<ReleaseResult>;
```

Flow inside one transaction: `syncDetailingToWorkshop(detailingJobId)` (call before the tx — it uses its own connection) → lock workshop job row → if a non-WITHDRAWN ORIGINAL quotation exists → ALREADY_RELEASED → resolve vendor (if `workshop_jobs.vendor_id` already set keep it) → if none: set nothing, return VENDOR_NOT_SET → else update `workshop_jobs.vendor_id`, insert quotation (`status='AWAITING_VENDOR'`, `kind='ORIGINAL'`, `revision=1`, `vendor_id`, `released_by`, `released_at=GETDATE()`, ref via the existing `Q-yyMMdd-XXXX` generator moved to `src/lib/vendorPortal/ref.ts`, totals 0) → commit → `notifyVendorReleased` (Task 2.11) fire-and-forget.
`releasedBy`: web path = acting user id; mobile path = the CCR's linked web account id (`getLinkedWebAccount`) else null — a null releaser still releases (initiator falls back at submit, Task 2.9). Callers wrap in `.catch(console.error)` — release never fails the report/save.
No-op (`SKIPPED`) until `hasVendorPortalSchema`.

Tests: name normalisation table (`"ABC Motor Pte Ltd"` ↔ `"abc motor"`; two vendors normalising equal → null); idempotency (second call → ALREADY_RELEASED, single insert); VENDOR_NOT_SET path; schema-missing → SKIPPED; the mobile route test asserts `releaseToVendor` is called after commit only for the WORKSHOP outcome and a rejection is swallowed + logged. Commit.

---

### Task 2.9: Lifecycle service — draft, submit, amend, withdraw, supplementary

**Files:** Create `src/server/vendorPortal/lifecycle.ts`, Test `lifecycle.test.ts`

```ts
export class VendorQuoteError extends Error {
  constructor(message: string, public readonly status: 400 | 404 | 409 | 503) { super(message); }
}
interface Actor { vendorId: string; vendorUserId: string; displayName: string }

export async function saveDraft(actor: Actor, quotationId: number, lines: unknown, expectedRevision: number): Promise<{ revision: number }>;
export async function submitQuote(actor: Actor, quotationId: number, input: { lines: unknown; expectedRevision: number; idempotencyKey: string; notes?: string }): Promise<VendorQuotationDto>;
export async function amendQuote(actor: Actor, quotationId: number, input: { lines: unknown; expectedRevision: number; idempotencyKey: string; notes?: string }): Promise<VendorQuotationDto>;
export async function withdrawQuote(actor: Actor, quotationId: number, input: { expectedRevision: number; idempotencyKey: string; reason?: string }): Promise<VendorQuotationDto>;
export async function addSupplementary(actor: Actor, workshopJobId: string, input: { lines: unknown; idempotencyKey: string; notes?: string }): Promise<VendorQuotationDto>;
```

Algorithm — **submit / amend** (ordering is the race defence, spec §15):
1. `vendorLinesSchema.parse(lines)` → 400 on failure; `priceLines`.
2. Idempotency: `SELECT … FROM quotation_revisions WHERE quotation_id=@q AND idempotency_key=@k` → if found, return the current DTO (no-op replay).
3. **Amend only:** `engine.cancelForObject({ objectType: 'QUOTATION', objectId: String(q), reason: 'Amended by vendor <name>' })`. If the result says the instance was already decided → re-read; if status is now APPROVED/REJECTED → 409 "This quote was just decided — reload".
4. Transaction: `lockQuotationForVendor` (404 if not this vendor's) → check `canVendor(action, status)` and `revision === expectedRevision` (else 409 "Quotation changed — reload") → delete + reinsert `quotation_items` (parameterised loop) → update quotation (`status='PENDING'`, totals, `revision = revision + 1`, `submitted_at = GETDATE()`, `draft_json = NULL`) `WHERE id=@id AND vendor_id=@v AND revision=@rev` (rowsAffected must be 1) → insert `quotation_revisions` (action SUBMIT|AMEND, snapshot JSON of priced lines + totals, vendor_user_id, idempotency_key) → commit.
5. Routing: approved subtotal on job (sum of APPROVED quotations' subtotal on the workshop job) → `approvalProcessFor` → `engine.startInstance({ objectType: 'QUOTATION', objectId, processKey, initiatedBy })`; `initiatedBy = released_by ?? workshop_jobs.created_by_user_id`; if both null → leave PENDING without instance and log `[vendor-portal] no initiator` (reconciler Task 2.12 retries + Settings warning).
6. If `startInstance` fails → keep PENDING, log; reconciler retries. Return DTO.
7. After commit: audit `VENDOR_QUOTE_SUBMIT|AMEND`, `notifyApprovers` (socket `workflow:pending` already emitted by the engine — do not duplicate).

**withdraw:** steps 2, 3 (reason 'Withdrawn by vendor'), then tx: guard `canVendor('WITHDRAW')` + revision → `status='WITHDRAWN', withdrawn_at, revision+1` + revision row. **saveDraft:** tx with revision guard, writes `draft_json` (validated with `vendorLinesSchema.partial` per line, max 50) — no status change. **addSupplementary:** requires an APPROVED ORIGINAL on that vendor's job; inserts a new quotation `kind='SUPPLEMENTARY'` directly as PENDING (steps 1–6 with cumulative routing); sets `workshop_jobs.status='ADDITIONAL_QUOTE'`.

Tests (mock repository, engine, db): every 409/404/400 path; amend calls `cancelForObject` **before** opening the transaction (assert call order); approved-during-amend → 409 and no line writes; idempotent replay → single write; routing chooses MGR above threshold and cumulative for supplementary; a failed `startInstance` leaves PENDING and does not throw. Commit.

---

### Task 2.10: Approval projector — authorise + job status

**Files:** Modify `src/server/workflow/projections/quotation.ts`; Test `projections/quotation.test.ts` (extend)

On APPROVED additionally (same `ctx.request`, same transaction): `authorised_at = SYSDATETIME()` when `vendor_id IS NOT NULL`, and `workshop_jobs.status = 'ONGOING'` when it was `CHECK_IN`/`PENDING`/`ADDITIONAL_QUOTE`. Keep the existing `WHERE status='PENDING'` guard. `quotation_amount` on the job becomes the **sum of approved totals** for the job (supplementary-aware) instead of the single quote total. Tests: authorised only for vendor quotes; legacy quote unchanged; supplementary sums. This file is part of the workflow area — include in the same user-approval note as Task 2.5. Commit.

---

### Task 2.11: Ready to Return + notifications

**Files:** Create `src/server/vendorPortal/readyReturn.ts`, `src/server/vendorPortal/notify.ts` (+ tests); Modify `src/lib/mailer.ts` only if `sendMail` cannot already be called here (attachments come in M4).

`markReadyToReturn(actor, workshopJobId, { idempotencyKey, note?, expectedRevision })`:
- tx: lock job via vendor scope; require an APPROVED ORIGINAL quotation and no PENDING supplementary (409 "A supplementary quote is still waiting for approval"); set `workshop_jobs.status='COMPLETED', completed_at=GETDATE()`; set linked `fc_detailing_jobs` → `status='READY_RETURN', ready_return_at=GETDATE()` with the same guard the web PATCH uses (`src/app/api/detailing/route.ts` ~l.878: only from WORKSHOP) and lane-rank move (`laneRankMoveSetIfKnown`); revision row `READY_RETURN`.
- After commit: `emitEvent('job:updated', …)` + new `emitEvent('workshop:ready-return', { vehicleNumber, vendorName, detailingJobId })`; vehicle status change goes through `changeVehicleStatus()` **only if** the existing web Ready-To-Return path does so (mirror it exactly; do not invent a new cascade — check `docs/fleet-cascade-map.md`).

`notify.ts`: `notifyVendorReleased`, `notifyVendorDecision(approved|rejected, reason)` — email to active vendor users with an email (fallback to `fc_vendors.email`), subject `FleetOps: <plate> — <event>`, body with a link `${PORTAL_PUBLIC_URL ?? resolveBaseUrl()}/v/jobs/<id>`; no prices in emails. Called from projector post-commit hook? — No: projector is in-tx; call from the engine's post-commit path is not available, so the vendor portal API polls and the email is sent by a tiny `afterQuotationDecided(qid)` invoked from the approve/reject routes after the engine call returns success (`src/app/api/workshop/quotations/[qid]/approve|reject` and `/api/workflow/...` decide route — find every caller of `engine.approve/reject` for QUOTATION).

Tests: ready-return guards, both rows updated in one tx, events emitted after commit only, notify swallows mailer errors with console.error. Commit.

---

### Task 2.12: Vendor API routes + reconciler

**Files:** Create under `src/app/api/vendor/`:
- `jobs/route.ts` GET `?bucket=&page=` → `listVendorJobs`
- `kpis/route.ts` GET
- `jobs/[id]/route.ts` GET → `getVendorJob` (404 when null)
- `jobs/[id]/ready-return/route.ts` POST
- `jobs/[id]/supplementary/route.ts` POST
- `quotations/[qid]/route.ts` PATCH `{ action: 'draft'|'submit'|'amend'|'withdraw', … }`
- `templates/route.ts` GET → recent descriptions
- `jobs/[id]/photos/[index]/route.ts` GET → vendor-scoped photo proxy: `getVendorJob(vendorId, id)` must succeed, `index` picks from its `photoUrls` (never a client-supplied URL), then stream the file through the existing storage reader (same code path `/api/uploads/*` uses, incl. SharePoint fallback) with `Cache-Control: private, max-age=300` and `X-Content-Type-Options: nosniff`. CCR photos are stored as `/api/uploads/...` (staff-auth), so vendors can only see them through this route. The vendor DTO returns photo **indexes/URLs of this route**, never the raw storage URL.
- `uploads/route.ts` POST (vendor PDF/photos: magic-byte sniff via the first bytes — `%PDF`, `FF D8 FF`, `89 50 4E 47`, `RIFF....WEBP`, `ftypheic|ftypheif`; 15 MB; stored `/uploads/vendor/<vendorId>/<uuid>.<ext>` through the existing storage helper; returns URL matching `^/uploads/`)
- Create `src/server/vendorPortal/reconcile.ts` + register a cron in `src/server/cron/registry.ts` (every 10 min): PENDING vendor quotations with no open workflow instance → `startInstance` with routing; logs count.

Every route: `const g = await requireVendor(req); if ('response' in g) return g.response;` then zod-parse params/body; `Idempotency-Key` header required (uuid) on POST/PATCH mutations → 400 if missing; map `VendorQuoteError.status`; never echo internal errors (log, return generic 500).

Tests per route: 401 without cookie, 503 when disabled, 403 cross-origin POST, 400 bad body/missing idempotency key, happy path delegates with the principal's vendorId (never a client value). Commit.

---

### M2 gate
- [ ] Full suite, lint, tsc green; react-doctor ≥ 100.
- [ ] `everything-claude-code:security-reviewer` + `everything-claude-code:code-reviewer` on the M2 diff; fix CRITICAL/HIGH.
- [ ] User approval recorded for Tasks 2.5 and 2.10 (workflow area).
