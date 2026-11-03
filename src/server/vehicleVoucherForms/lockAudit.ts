// Post-commit audit rows for per-leg locks (Task 1.7) — fire-and-forget.
import { logAudit } from '@/server/audit';
import { auditCondition } from '@/server/vehicleCondition/audit';

export interface SignatureActor {
  mobileUserId: string;
  name: string;
}

export interface LockedCondition {
  sectionKey: string;
  conditionId: string;
}

/** After commit: one CONDITION_LOCK per locked condition row + one voucher-level row per locked leg. */
export function auditLocks(
  voucherId: number,
  sections: readonly string[],
  conditions: readonly LockedCondition[],
  actor: SignatureActor | null,
): void {
  for (const c of conditions) {
    auditCondition('CONDITION_LOCK', actor, { conditionId: c.conditionId, voucherId, sectionKey: c.sectionKey });
  }
  for (const sectionKey of sections) {
    void logAudit({
      userId: 0,
      userEmail: actor ? `mobile:${actor.mobileUserId}` : 'system',
      userName: actor?.name ?? 'System',
      action: 'UPDATE',
      module: 'vehicle-vouchers',
      recordTable: 'fc_vehicle_voucher_forms',
      recordId: String(voucherId),
      fieldName: 'VOUCHER_SECTION_LOCKED',
      summary: `VOUCHER_SECTION_LOCKED voucher ${voucherId} section ${sectionKey}`,
    }).catch((e) => console.error('[voucher-forms] audit VOUCHER_SECTION_LOCKED failed:', e));
  }
}
