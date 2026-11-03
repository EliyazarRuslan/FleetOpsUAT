# M4 — Staff side: review, markup, PDFs, notifications

Read first: spec §7, §8, §16; `src/app/(dashboard)/workshop/_components/QuotationPanel.tsx`; `src/app/(dashboard)/my-approvals/**`; `src/server/vehicleVoucherForms/pdf.ts` (house PDF style); `src/lib/mailer.ts`; `src/server/events.ts`.

---

### Task 4.1: Markup maths (pure)
**Files:** `src/lib/vendorPortal/markup.ts` (+ test)
```ts
export const MARKUP_FACTORS = [1.3, 1.5] as const;
export type MarkupFactor = (typeof MARKUP_FACTORS)[number];
export const isMarkupFactor = (n: unknown): n is MarkupFactor => MARKUP_FACTORS.some((f) => f === n);
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export function customerLine(unitPrice: number, quantity: number, factor: MarkupFactor) {
  const customerUnitPrice = round2(unitPrice * factor);
  return { customerUnitPrice, customerTotal: round2(customerUnitPrice * quantity) };
}
export function customerTotals(lines: ReadonlyArray<{ customerTotal: number | null }>) { /* null if any line unset; else subtotal/GST/total */ }
export function marginOf(vendorSubtotal: number, customerSubtotal: number) { /* amount + % for staff only */ }
```
Tests: factor whitelist (1.4 rejected, '1.3' string rejected), rounding, incomplete → null. Commit.

### Task 4.2: Markup API
**Files:** `src/app/api/workshop/quotations/[qid]/markup/route.ts` (+ test); catalog action `workshop` → `quotation:set-markup`
- PATCH `{ lines: [{ itemId, factor }] }`, `requireModuleAction(req, 'workshop', 'quotation:set-markup')`; quotation must be PENDING or APPROVED; tx updates `markup_factor`, `customer_unit_price`, `customer_total` per item (`WHERE quotation_id=@q AND id=@item`); audit with old/new factors. Commit.

### Task 4.3: Revision diff (pure) + approver context API
**Files:** `src/lib/vendorPortal/revisionDiff.ts` (+ test), `src/app/api/workshop/quotations/[qid]/context/route.ts` (+ test)
- `diffRevisions(prev, next)` → `{ added[], removed[], changed[{ description, field, from, to }], subtotalDelta }` matched by (itemType, normalised description), fallback position.
- Context API (staff, `workshop` view): vehicle + customer, vendor stats (90-day: quotes, approval rate, median hours to submit, median to ready-return), job cumulative approved subtotal vs threshold, CCR photos, latest diff vs previous revision. Single round-trip, read pool. Commit.

### Task 4.4: Review UI — context card, diff, markup editor
**Files:** `src/app/(dashboard)/workshop/_components/quotation-review/{ReviewDrawer,ContextCard,RevisionDiff,MarkupTable,DecisionBar}.tsx` (+ tests); wire into `QuotationPanel.tsx` and `/my-approvals` item click.
- ContextCard: plate, customer, vendor KPIs, threshold meter ("$1,240 of $1,000 → Manager"), photos.
- RevisionDiff: added (green), removed (struck), changed (from → to with ↑↓), shown only when revision > 1.
- MarkupTable: per line ×1.3 / ×1.5 segmented toggle, live customer price and totals, margin (staff only), shortcuts "×1.5 all parts" / "×1.3 all labour" that set per-line values.
- DecisionBar: Approve / Reject (reason required, min 5 chars) calling the existing engine routes; disabled with a tooltip when the user is not the step's assignee.
- Socket refresh on `workflow:*` and `job:updated`.
- Commit.

### Task 4.5: Three PDFs
**Files:** `src/server/vendorPortal/pdf.ts` (+ test), `src/app/api/workshop/quotations/[qid]/pdf/route.ts`
- `renderQuotationPdf(q, variant: 'VENDOR_COST' | 'CUSTOMER' | 'NO_PRICES')` with pdf-lib, house header (logo, GBCR address), plate, job ref, lines, totals per variant; CUSTOMER requires every line priced (409 otherwise); NO_PRICES prints descriptions + quantities only.
- Route: staff only (`workshop` view; CUSTOMER/VENDOR_COST also need `quotation:set-markup`), streams `application/pdf` with `Content-Disposition: attachment; filename="<ref>-<variant>.pdf"`, `Cache-Control: no-store`.
- Tests: text extraction (pdf-lib parse) proves NO_PRICES contains no `$`/digits-with-decimals in price columns; CUSTOMER shows marked-up totals; VENDOR_COST never reachable from `/api/vendor/*`. Commit.

### Task 4.6: Mailer attachments + send customer quote
**Files:** Modify `src/lib/mailer.ts` (`attachments?: { filename; content: Buffer; contentType }[]`, max 10 MB total) (+ test); Create `src/app/api/workshop/quotations/[qid]/send/route.ts` (+ test); catalog action `quotation:send-customer`
- Send: body `{ to: email[], cc?, message? }` (zod emails, max 5); renders CUSTOMER or NO_PRICES PDF; logs `QUOTATION_SENT` audit with recipients; returns mailer result; mailer disabled → 503 "Email not configured".
- Commit.

### Task 4.7: Traffic toast + Vendor-not-set queue
**Files:** Modify the Command Center socket listener (find the `job:updated` subscriber) to toast `workshop:ready-return` for users with role `traffic_controller` ("SGP1234A ready for collection at ABC Motor"); Workshop page filter chip "Vendor not set" listing jobs with `vendor_id IS NULL` and an AWAITING release, with an inline vendor picker calling `assignVendor` via `src/app/api/workshop/[id]/vendor/route.ts` (staff `workshop` edit).
- Commit.

### Task 4.8: Legacy `/q` link toggle
- Settings switch `quotation.legacy_link_enabled` (default true) stored with the existing settings store; `src/app/api/quotations/portal/route.ts` (mint) returns 410 "Use the vendor portal" when off; existing tokens keep working until expiry. Test both states. Commit.

### M4 gate
- [ ] Lint, tsc, tests, react-doctor ≥ 100.
- [ ] Code + security review of M4 diff (PDF/route auth, mailer injection: header fields from zod-validated emails only).
