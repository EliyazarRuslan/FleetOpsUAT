// Shared steps of the vendor quotation lifecycle: schema gate, transaction
// wrapper, engine cancel/start, audit. Routing never throws — the reconciler
// (Task 2.12) retries anything left PENDING without an approval.
import { getPool, sql } from '@/lib/db';
import type { VendorQuotationDto } from '@/lib/vendorPortal/dto';
import { approvalProcessFor } from '@/lib/vendorPortal/routing';
import { vendorPortalSystemUserId } from '@/lib/vendorPortal/systemUser';
import type { QuoteTotals } from '@/lib/vendorPortal/totals';
import * as engine from '@/server/workflow/engine';
import { auditVendor, type VendorAuditEvent } from './audit';
import { approvedSubtotalOnJob } from './repository';
import { hasVendorPortalSchema } from './schema';
import { isLockContention, readExec, readQuoteState, readVendorQuotation } from './lifecycle.sql';
import { MSG, VendorQuoteError, type VendorActor } from './lifecycle.input';

export async function ensureSchema(): Promise<void> {
  if (!(await hasVendorPortalSchema(await getPool()))) {
    throw new VendorQuoteError('Vendor portal is not available', 503);
  }
}

export async function withTx<T>(work: (tx: sql.Transaction) => Promise<T>): Promise<T> {
  const tx = new sql.Transaction(await getPool());
  await tx.begin();
  try {
    const out = await work(tx);
    await tx.commit();
    return out;
  } catch (error) {
    await tx.rollback().catch((e) => console.error('[vendor-portal] lifecycle rollback failed:', e));
    if (isLockContention(error)) {
      console.error('[vendor-portal] lifecycle lock contention:', error);
      throw new VendorQuoteError(MSG.busy, 409);
    }
    throw error;
  }
}

export async function currentDto(vendorId: string, quotationId: number): Promise<VendorQuotationDto> {
  const dto = await readVendorQuotation(await readExec(), vendorId, quotationId);
  if (!dto) throw new VendorQuoteError(MSG.notFound, 404);
  return dto;
}

/** A key replays only the action it was first used for. */
export function assertSameAction(prior: string, action: string): void {
  if (prior !== action) throw new VendorQuoteError(MSG.keyReused, 409);
}

/** Spec §15: cancel the open approval before any line write. */
export async function cancelOpenApproval(actor: VendorActor, quotationId: number, reason: string): Promise<void> {
  const res = await engine.cancelForObject({ objectType: 'QUOTATION', objectId: String(quotationId), reason });
  if (!res.success) throw new VendorQuoteError(MSG.approval, 503);
  if (res.data != null) return;
  // Nothing open: decided just now, or PENDING without an instance (reconciler case).
  const state = await readQuoteState(await readExec(), actor.vendorId, quotationId);
  if (state?.status === 'APPROVED' || state?.status === 'REJECTED') throw new VendorQuoteError(MSG.decided, 409);
}

/** Approval initiator: released_by → job created_by_user_id (both in `known`) → VENDOR_PORTAL_SYSTEM_USER_ID. */
export function resolveInitiator(known: number | null): number | null {
  return known ?? vendorPortalSystemUserId();
}

/** Post-commit: start the approval. Never throws. */
export async function routeForApproval(args: {
  vendorId: string; quotationId: number; workshopJobId: string;
  kind: 'ORIGINAL' | 'SUPPLEMENTARY'; subtotal: number; initiator: number | null;
}): Promise<void> {
  const initiatedBy = resolveInitiator(args.initiator);
  if (initiatedBy == null) {
    console.error('[vendor-portal] no initiator for quotation', args.quotationId);
    return;
  }
  try {
    const approved = await approvedSubtotalOnJob(args.vendorId, args.workshopJobId);
    const processKey = approvalProcessFor({ subtotal: args.subtotal, approvedSubtotalOnJob: approved, kind: args.kind });
    const res = await engine.startInstance({
      objectType: 'QUOTATION', objectId: String(args.quotationId), processKey, initiatedBy,
    });
    if (!res.success) console.error('[vendor-portal] approval start failed for quotation', args.quotationId, res.error);
  } catch (error) {
    console.error('[vendor-portal] approval start failed for quotation', args.quotationId, error);
  }
}

/**
 * After we cancelled the approval but the change did not commit: if the quote
 * is still PENDING, put it back in front of an approver. Best-effort — never
 * masks the caller's original error.
 */
export async function restartIfPending(vendorId: string, quotationId: number): Promise<void> {
  try {
    const state = await readQuoteState(await readExec(), vendorId, quotationId);
    if (state?.status !== 'PENDING') return;
    await routeForApproval({
      vendorId, quotationId, workshopJobId: state.workshopJobId,
      kind: state.kind, subtotal: state.subtotal, initiator: state.initiator,
    });
  } catch (error) {
    console.error('[vendor-portal] approval restart failed for quotation', quotationId, error);
  }
}

export function audit(event: VendorAuditEvent, actor: VendorActor, summary: string): void {
  auditVendor(event, { id: actor.vendorUserId, username: actor.username, displayName: actor.displayName }, summary)
    .catch((e) => console.error('[vendor-portal] audit failed:', e));
}

export const snapshotOf = (priced: QuoteTotals, notes: string | null) => ({
  lines: priced.lines.map(({ itemType, description, quantity, unitPrice, totalPrice }) => ({
    itemType, description, quantity, unitPrice, totalPrice,
  })),
  subtotal: priced.subtotal,
  taxAmount: priced.taxAmount,
  totalAmount: priced.totalAmount,
  notes,
});
