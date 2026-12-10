/**
 * Finalise an old two-section rental voucher whose car was closed on a new
 * Close leg voucher (rental voucher split, 2026-12-10, Call 7).
 *
 * The old voucher keeps its signed Open part; its Close part is not signed but
 * marked `close.closedOn = <VF-no>` and locked, and the final PDF is issued
 * through the normal issue path (which counts a closedOn close as satisfied and
 * prints `Closed on {VF-no}`), so the voucher ends SIGNED.
 */
import { getPool, sql } from '@/lib/db';
import { CLOSED_ON_FIELD_KEY } from '@/lib/vehicleVouchers/rentalLegs';
import { completedSignatureSections } from '@/lib/vehicleVouchers/sectionLocks';
import { logAudit } from '@/server/audit';
import { issueVoucher } from '@/server/vehicleVoucherForms/issue';
import { findTemplate, getVoucherFormWithOwner } from '@/server/vehicleVoucherForms/store';

export interface CloseActor {
  id: string;
  name: string | null;
}

export const VOUCHER_CLOSED_ELSEWHERE_ACTION = 'VOUCHER_CLOSED_ELSEWHERE';

/** Guarded: only a DRAFT whose signatures and locks are exactly as read, with no close lock yet. */
const MARK_CLOSED_SQL = `
  UPDATE fc_vehicle_voucher_forms
  SET form_data = JSON_MODIFY(ISNULL(form_data, '{}'), '$."${CLOSED_ON_FIELD_KEY}"', @closed_on),
      section_locks = JSON_MODIFY(ISNULL(section_locks, '{}'), '$.close', CONVERT(varchar(23), GETDATE(), 126)),
      updated_at = GETDATE()
  WHERE id = @id AND status = 'DRAFT'
    AND ISNULL(signatures, '') = ISNULL(@signatures, '')
    AND JSON_VALUE(ISNULL(section_locks, '{}'), '$.close') IS NULL`;

function auditClosedElsewhere(voucherId: number, closedOn: string, by: CloseActor): void {
  void logAudit({
    userId: 0,
    userEmail: `mobile:${by.id}`,
    userName: by.name ?? 'Mobile user',
    action: 'UPDATE',
    module: 'vehicle-vouchers',
    recordTable: 'fc_vehicle_voucher_forms',
    recordId: String(voucherId),
    fieldName: VOUCHER_CLOSED_ELSEWHERE_ACTION,
    summary: `${VOUCHER_CLOSED_ELSEWHERE_ACTION} voucher ${voucherId} closed on ${closedOn}`,
  }).catch((e) => console.error(`[rental-voucher] audit ${VOUCHER_CLOSED_ELSEWHERE_ACTION} failed:`, e));
}

export async function closeTwoSectionVoucher(voucherId: number, closedOnVoucherNo: string, by: CloseActor): Promise<void> {
  const found = await getVoucherFormWithOwner(voucherId);
  if (!found || found.form.status !== 'DRAFT') return;
  const template = findTemplate(found.form.voucherType);
  if (!template) return;
  if (completedSignatureSections(template, found.form.signatures).includes('close')) return;

  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, voucherId)
    .input('closed_on', sql.NVarChar(40), closedOnVoucherNo)
    .input('signatures', sql.NVarChar(sql.MAX), found.signaturesText)
    .query(MARK_CLOSED_SQL);
  if (!(result.rowsAffected ?? []).some((n) => n > 0)) {
    // Signed, locked or left DRAFT between the read and the write: traceable, never fatal to the Close.
    console.error(`[rental-voucher] voucher ${voucherId} not marked closed on ${closedOnVoucherNo}: the guarded update matched no row`);
    return;
  }
  auditClosedElsewhere(voucherId, closedOnVoucherNo, by);

  const marked = await getVoucherFormWithOwner(voucherId);
  if (!marked) return;
  const outcome = await issueVoucher({
    form: marked.form,
    template,
    mobileUserId: marked.createdByMobileUser ?? by.id,
    awaitSignatures: false,
    signaturesText: marked.signaturesText,
  });
  if (outcome.kind === 'refused') {
    console.error(`[rental-voucher] voucher ${voucherId} closed on ${closedOnVoucherNo} but not finalised: ${outcome.code ?? outcome.error}`);
  }
}
