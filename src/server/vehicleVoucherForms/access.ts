// The mobile voucher routes' one access check (spec 2026-11-16 §11): the CCR
// who started the voucher, or any mobile user on its job. Everything else —
// missing, someone else's manual voucher, a job the caller is not on — reads
// as "not found", so ids cannot be probed. The rule itself lives with the
// condition store (voucherAccess.ts), which re-checks it under its own locks.
import { getReadPool } from '@/lib/db';
import { callerMayUseVoucher, type VoucherCaller } from '@/server/vehicleCondition/voucherAccess';
import { getVoucherFormWithOwner, type VoucherFormWithOwner } from './store';

export interface MobileVoucherUser {
  id: string;
  email?: string | null;
  fullName?: string | null;
  role?: string | null;
}

/** The caller as the condition store and the audit trail name them. */
export function voucherCallerOf(user: MobileVoucherUser): VoucherCaller & { name: string } {
  return { mobileUserId: user.id, name: user.fullName || user.email || '', email: user.email ?? null, role: user.role ?? null };
}

export async function getVoucherFormForCaller(id: number, user: MobileVoucherUser): Promise<VoucherFormWithOwner | null> {
  const found = await getVoucherFormWithOwner(id);
  if (!found) return null;
  if (found.createdByMobileUser === user.id) return found;
  if (!found.form.jobId) return null;
  const pool = await getReadPool();
  const allowed = await callerMayUseVoucher(
    () => pool.request(),
    { created_by_mobile_user: found.createdByMobileUser, job_id: found.form.jobId },
    voucherCallerOf(user),
  );
  return allowed ? found : null;
}
