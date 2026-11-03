// Condition audit rows (mirrors vendorPortal/audit.ts). fc_audit_log.user_id
// is an INT for staff users, so mobile actors log user_id 0 and carry their
// mobile user id in user_email as `mobile:<id>`; the event name goes in
// field_name because `action` is limited to CREATE/UPDATE/DELETE.
// Fire-and-forget: never blocks or fails the caller, failures are logged.
import { logAudit } from '@/server/audit';

export type ConditionAuditEvent = 'CONDITION_CREATE' | 'CONDITION_LOCK';

export interface ConditionAuditRef {
  conditionId: string;
  voucherId: number;
  sectionKey: string;
}

/** null actor = system (e.g. lock triggered by the final signature). */
export function auditCondition(
  event: ConditionAuditEvent,
  actor: { mobileUserId: string; name: string } | null,
  ref: ConditionAuditRef,
  summary?: string,
): void {
  void logAudit({
    userId: 0,
    userEmail: actor ? `mobile:${actor.mobileUserId}` : 'system',
    userName: actor?.name ?? 'System',
    action: event === 'CONDITION_CREATE' ? 'CREATE' : 'UPDATE',
    module: 'vehicle-condition',
    recordTable: 'fc_vehicle_conditions',
    recordId: ref.conditionId,
    fieldName: event,
    summary: summary ?? `${event} voucher ${ref.voucherId} section ${ref.sectionKey}`,
  }).catch((e) => console.error(`[vehicle-condition] audit ${event} failed:`, e));
}
