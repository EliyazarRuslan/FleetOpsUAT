// Staff markup on a vendor quotation (spec §7, plan Task 4.2).
//
// One write transaction in the global lock order (lifecycle.lock.ts): the
// target quotation row first (UPDLOCK) — the same row every vendor amend /
// withdraw locks before replacing lines, so a markup can never land on lines
// that are being swapped out — then its quotation_items in one UPDATE.
// Customer prices are computed here from the STORED quantity × unit price;
// the client only chooses a factor. Audit runs after commit. Line reads and
// the UPDATE seek (FORCESEEK, see lifecycle.sql.ts readVendorQuotation) so they
// never wait on other quotations' uncommitted lines.
import { sql } from '@/lib/db';
import { customerLine, type MarkupFactor } from '@/lib/vendorPortal/markup';
import { buildStaffPricing, toStaffItemDto, toVendorTotals, type StaffPricingDto } from '@/lib/vendorPortal/staffDto';
import { LINE_TOTAL_TOO_LARGE, MAX_MONEY, QUOTE_TOTAL_TOO_LARGE } from '@/lib/vendorPortal/totals';
import { logActionAudit } from '@/server/audit';
import type { AuthUser } from '@/types/auth';
import { inWriteTransaction } from './txn';
import { rows } from './sqlRows';

export class MarkupError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'MarkupError';
  }
}

export const MARKUP_MSG = {
  notFound: 'Quotation not found',
  notVendor: 'Markup applies to vendor quotations only',
  status: 'Markup can only be set while the quotation is pending or approved',
  foreignItem: 'One or more lines do not belong to this quotation',
} as const;

const MARKUP_STATUSES: ReadonlySet<string> = new Set(['PENDING', 'APPROVED']);

export interface MarkupInput {
  itemId: number;
  factor: MarkupFactor;
}

const LOCK_SQL = `
  SELECT id, quotation_ref, vendor_id, status, subtotal, tax_amount, total_amount
  FROM quotations WITH (UPDLOCK, ROWLOCK)
  WHERE id = @id
`;

const ITEMS_SQL = `
  SELECT id, item_type, description, quantity, unit_price, total_price,
         markup_factor, customer_unit_price, customer_total, sort_order
  FROM quotation_items WITH (FORCESEEK)
  WHERE quotation_id = @id
  ORDER BY sort_order ASC, id ASC
`;

type Row = Record<string, unknown>;

interface Applied {
  quotationRef: string;
  pricing: StaffPricingDto;
  changes: { itemId: number; from: MarkupFactor | null; to: MarkupFactor }[];
}

function assertMarkable(q: Row | undefined): asserts q is Row {
  if (!q) throw new MarkupError(MARKUP_MSG.notFound, 404);
  if (q.vendor_id == null || String(q.vendor_id).trim() === '') throw new MarkupError(MARKUP_MSG.notVendor, 409);
  if (!MARKUP_STATUSES.has(String(q.status ?? '').toUpperCase())) throw new MarkupError(MARKUP_MSG.status, 409);
}

/** One parameterised UPDATE for every line (≤ 50); parameter names are index-derived, never user text. */
async function writeLines(
  tx: sql.Transaction,
  quotationId: number,
  updates: readonly { itemId: number; factor: MarkupFactor; customerUnitPrice: number; customerTotal: number }[],
): Promise<void> {
  const req = new sql.Request(tx).input('id', sql.Int, quotationId);
  const values = updates.map((u, i) => {
    req
      .input(`i${i}`, sql.Int, u.itemId)
      .input(`f${i}`, sql.Decimal(4, 2), u.factor)
      .input(`u${i}`, sql.Decimal(12, 2), u.customerUnitPrice)
      .input(`t${i}`, sql.Decimal(12, 2), u.customerTotal);
    return `(@i${i}, @f${i}, @u${i}, @t${i})`;
  });
  await req.query(`
    UPDATE qi
    SET markup_factor = v.factor, customer_unit_price = v.unit_price, customer_total = v.total
    FROM quotation_items qi WITH (FORCESEEK)
    INNER JOIN (VALUES ${values.join(', ')}) AS v(item_id, factor, unit_price, total) ON v.item_id = qi.id
    WHERE qi.quotation_id = @id
  `);
}

async function applyMarkup(tx: sql.Transaction, quotationId: number, input: readonly MarkupInput[]): Promise<Applied> {
  const quote = rows(await new sql.Request(tx).input('id', sql.Int, quotationId).query(LOCK_SQL))[0];
  assertMarkable(quote);
  const items = rows(await new sql.Request(tx).input('id', sql.Int, quotationId).query(ITEMS_SQL)).map(toStaffItemDto);
  const byId = new Map(items.map((it) => [it.id, it]));
  if (input.some((l) => !byId.has(l.itemId))) throw new MarkupError(MARKUP_MSG.foreignItem, 400);

  const updates = input.map((l) => {
    const item = byId.get(l.itemId)!;
    return { itemId: l.itemId, factor: l.factor, ...customerLine(item.unitPrice, item.quantity, l.factor) };
  });
  if (updates.some((u) => u.customerUnitPrice > MAX_MONEY || u.customerTotal > MAX_MONEY)) {
    throw new MarkupError(LINE_TOTAL_TOO_LARGE, 400);
  }
  const updated = new Map(updates.map((u) => [u.itemId, u]));
  const next = items.map((it) => {
    const u = updated.get(it.id);
    return u
      ? { ...it, markupFactor: u.factor, customerUnitPrice: u.customerUnitPrice, customerTotal: u.customerTotal }
      : it;
  });
  const pricing = buildStaffPricing(next, toVendorTotals(quote));
  // DECIMAL(12,2): checked before any write, so a refusal changes nothing.
  if ((pricing.customerTotals?.totalAmount ?? 0) > MAX_MONEY) throw new MarkupError(QUOTE_TOTAL_TOO_LARGE, 400);
  await writeLines(tx, quotationId, updates);

  return {
    quotationRef: String(quote.quotation_ref ?? quotationId),
    pricing,
    changes: updates.map((u) => ({ itemId: u.itemId, from: byId.get(u.itemId)!.markupFactor, to: u.factor })),
  };
}

const factorMap = (pairs: readonly { itemId: number; value: MarkupFactor | null }[]): string =>
  JSON.stringify(Object.fromEntries(pairs.map((p) => [String(p.itemId), p.value])));

export async function setQuotationMarkup(
  actor: AuthUser,
  quotationId: number,
  input: readonly MarkupInput[],
): Promise<StaffPricingDto> {
  const applied = await inWriteTransaction((tx) => applyMarkup(tx, quotationId, input), 'markup');
  const changed = applied.changes.filter((c) => c.from !== c.to);
  await logActionAudit(actor, {
    action: 'UPDATE',
    module: 'workshop',
    recordTable: 'quotations',
    recordId: String(quotationId),
    fieldName: 'markup_factor',
    oldValue: factorMap(applied.changes.map((c) => ({ itemId: c.itemId, value: c.from }))),
    newValue: factorMap(applied.changes.map((c) => ({ itemId: c.itemId, value: c.to }))),
    summary: `Set customer markup on ${applied.changes.length} line(s) of ${applied.quotationRef} (${changed.length} changed)`,
  }).catch((e) => console.error('[vendor-portal] markup audit failed:', e));
  return applied.pricing;
}
