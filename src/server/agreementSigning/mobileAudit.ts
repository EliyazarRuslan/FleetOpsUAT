/**
 * Audit trail for what a CCR does to an agreement from the phone. Fire and
 * forget: a failed audit write is logged, never surfaced to the phone. The
 * payload never carries the NRIC or the signature image location.
 */
import { logAudit } from '@/server/audit';
import type { SigningRow } from './types';

export type MobileAuditField = 'AGREEMENT_SIGNED' | 'AGREEMENT_UNABLE';

export function auditMobileSigning(
  row: Pick<SigningRow, 'id' | 'jobId'>,
  field: MobileAuditField,
  actor: { mobileUserId: string; name: string },
  payload: Record<string, unknown>,
): void {
  void logAudit({
    userId: 0,
    userEmail: `mobile:${actor.mobileUserId}`,
    userName: actor.name,
    action: 'UPDATE',
    module: 'detailing',
    recordTable: 'fc_job_agreement_signings',
    recordId: row.id,
    fieldName: field,
    newValue: JSON.stringify(payload),
    summary: `${field} ${row.jobId}`,
  }).catch(error => console.error(`[agreement-signing] audit ${field} failed`, error));
}
