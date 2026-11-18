// Who may open and continue a voucher from mobile (spec 2026-11-16 §11):
//   - the CCR who started it, always;
//   - any mobile user on the voucher's job (the Jobs-feed rule,
//     callerJobAccess) — so a second CCR can finish an exchange or a Close.
// A manual voucher (no job) stays with the CCR who started it.
//
// One rule for the routes and for the condition store's in-transaction
// re-checks. A caller given as a bare id carries no identity to match a job
// against, so it can only ever pass as the owner.
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import type { Exec } from './txn';

export interface VoucherCaller {
  mobileUserId: string;
  name?: string | null;
  email?: string | null;
  role?: string | null;
}

/** A full caller, or just their id (owner check only). */
export type VoucherCallerRef = string | VoucherCaller;

export interface VoucherAccessRow {
  created_by_mobile_user: unknown;
  job_id: unknown;
}

export const callerIdOf = (caller: VoucherCallerRef): string =>
  typeof caller === 'string' ? caller : caller.mobileUserId;

/** Columns a query must select for {@link callerMayUseVoucher}. */
export const VOUCHER_ACCESS_COLUMNS = 'created_by_mobile_user, job_id';

export async function callerMayUseVoucher(exec: Exec, row: VoucherAccessRow, caller: VoucherCallerRef): Promise<boolean> {
  const id = callerIdOf(caller);
  if (!id) return false;
  if (String(row.created_by_mobile_user ?? '') === id) return true;
  const jobId = typeof row.job_id === 'string' ? row.job_id.trim() : '';
  if (typeof caller === 'string' || !jobId) return false;
  const access = await callerJobAccess({ request: exec }, jobId, {
    id, email: caller.email ?? '', fullName: caller.name ?? null, role: caller.role ?? null,
  });
  return access === 'OK';
}
