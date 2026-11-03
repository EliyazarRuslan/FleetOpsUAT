// Vendor-actor audit rows. fc_audit_log.user_id is an INT for staff users, so
// vendor actors log user_id 0 and carry their vendor user id in record_id; the
// event name (VENDOR_LOGIN, …) goes in field_name because `action` is limited
// to CREATE/UPDATE/DELETE.
import { logAudit } from '@/server/audit';

export type VendorAuditEvent = 'VENDOR_LOGIN' | 'VENDOR_LOGIN_FAIL' | 'VENDOR_LOGOUT' | 'VENDOR_PASSWORD_CHANGE'
  | 'VENDOR_PASSWORD_CHANGE_FAIL' | 'VENDOR_QUOTE_SUBMIT' | 'VENDOR_QUOTE_AMEND' | 'VENDOR_QUOTE_WITHDRAW'
  | 'VENDOR_QUOTE_SUPPLEMENTARY' | 'VENDOR_READY_RETURN' | 'VENDOR_ESTIMATED_READY' | 'VENDOR_UPLOAD';

export function auditVendor(
  event: VendorAuditEvent,
  actor: { id: string; username: string; displayName: string },
  summary: string,
): Promise<void> {
  return logAudit({
    userId: 0,
    userEmail: actor.username,
    userName: actor.displayName,
    action: 'UPDATE',
    module: 'vendor-portal',
    recordTable: 'fc_vendor_users',
    recordId: actor.id,
    fieldName: event,
    summary,
  });
}
