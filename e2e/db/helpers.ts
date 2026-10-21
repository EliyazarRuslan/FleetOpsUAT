// Small helpers for the real-DB concurrency suite: vendor actors, quote lines,
// outcome classification (expected 4xx vs. "would be a 500"), DB probes.
import { getPool, sql } from '../../src/lib/db';
import * as engine from '../../src/server/workflow/engine';
import type { FxVendor } from './fixtures';

export type Line = { itemType: 'material' | 'labor' | 'service' | 'other'; description: string; quantity: number; unitPrice: number };

export const actorOf = (v: FxVendor) => ({
  vendorId: v.vendorId, vendorUserId: v.vendorUserId, username: v.username, displayName: `${v.name} User`,
});

export const lines = (...prices: number[]): Line[] =>
  prices.map((unitPrice, i) => ({
    itemType: i % 2 === 0 ? 'labor' : 'material', description: `E2E line ${i + 1}`, quantity: 1, unitPrice,
  }));

export type Outcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'expected'; status: number; message: string }
  | { kind: 'unexpected'; error: unknown };

/** A rejection that a route would answer as 4xx (VendorQuoteError / MarkupError / ReleaseError), else "unexpected" (a 500). */
export async function settle<T>(p: Promise<T>): Promise<Outcome<T>> {
  try {
    return { kind: 'ok', value: await p };
  } catch (error) {
    const status = Number((error as { status?: unknown })?.status);
    if (Number.isInteger(status) && status >= 400 && status < 500) {
      return { kind: 'expected', status, message: String((error as Error).message) };
    }
    return { kind: 'unexpected', error };
  }
}

export const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const after = <T>(ms: number, fn: () => Promise<T>): Promise<T> => (ms > 0 ? delay(ms).then(fn) : fn());

export async function openInstanceId(quotationId: number): Promise<number | null> {
  const inst = await engine.getInstanceForObject('QUOTATION', String(quotationId));
  return inst?.id ?? null;
}

/** Approve a specific instance — the one the approver had open (My Approvals is instance-bound). */
export function approveInstance(instanceId: number, staffUserId: number) {
  return engine.approve({ instanceId, userId: staffUserId, roles: ['super_admin'], comment: 'E2E approve' });
}

/** Approve whatever instance is open right now (no race: callers decide sequentially). */
export async function approveQuote(quotationId: number, staffUserId: number) {
  const id = await openInstanceId(quotationId);
  if (id == null) throw new Error(`no open instance for quotation ${quotationId}`);
  return approveInstance(id, staffUserId);
}

type Row = Record<string, unknown>;
async function q(text: string, bind: (r: sql.Request) => sql.Request): Promise<Row[]> {
  const r = await bind((await getPool()).request()).query(text);
  return (r.recordset ?? []) as Row[];
}

export async function quoteRow(id: number): Promise<{ status: string; revision: number; subtotal: number }> {
  const [r] = await q('SELECT status, revision, subtotal FROM quotations WHERE id = @id', (x) => x.input('id', sql.Int, id));
  return { status: String(r.status), revision: Number(r.revision), subtotal: Number(r.subtotal) };
}

export async function items(id: number) {
  const rs = await q(`SELECT id, description, quantity, unit_price, markup_factor, customer_unit_price, customer_total
                      FROM quotation_items WHERE quotation_id = @id ORDER BY sort_order, id`, (x) => x.input('id', sql.Int, id));
  return rs.map((r) => ({
    id: Number(r.id), description: String(r.description), quantity: Number(r.quantity), unitPrice: Number(r.unit_price),
    markup: r.markup_factor == null ? null : Number(r.markup_factor),
    customerUnitPrice: r.customer_unit_price == null ? null : Number(r.customer_unit_price),
    customerTotal: r.customer_total == null ? null : Number(r.customer_total),
  }));
}

export async function instanceCounts(id: number): Promise<{ pending: number; total: number }> {
  const [r] = await q(`SELECT SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending, COUNT(*) AS total
                       FROM fc_workflow_instances WHERE object_type = 'QUOTATION' AND object_id = @id`,
  (x) => x.input('id', sql.NVarChar(50), String(id)));
  return { pending: Number(r.pending ?? 0), total: Number(r.total ?? 0) };
}

export async function revisionRows(id: number): Promise<string[]> {
  const rs = await q('SELECT action FROM quotation_revisions WHERE quotation_id = @id ORDER BY id', (x) => x.input('id', sql.Int, id));
  return rs.map((r) => String(r.action));
}

export async function jobQuotes(workshopJobId: string): Promise<{ id: number; kind: string; status: string }[]> {
  const rs = await q('SELECT id, kind, status FROM quotations WHERE workshop_job_id = @j ORDER BY id',
    (x) => x.input('j', sql.NVarChar(100), workshopJobId));
  return rs.map((r) => ({ id: Number(r.id), kind: String(r.kind), status: String(r.status) }));
}

export async function processExists(key: string): Promise<boolean> {
  const rs = await q('SELECT COUNT(*) AS n FROM fc_workflow_processes WHERE process_key = @k AND active = 1',
    (x) => x.input('k', sql.VarChar(50), key));
  return Number(rs[0]?.n) > 0;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
