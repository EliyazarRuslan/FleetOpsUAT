/**
 * Codes and wording for vouchers saved on a removed form, and for the
 * vehicle-condition requirement of the current forms (spec 2026-11-16 §1).
 * Shared by the API routes and the mobile screens.
 *
 * Client-safe module: constants only.
 */

/** A write on a voucher whose form was removed (409). */
export const FORM_RETIRED_CODE = 'FORM_RETIRED';
export const FORM_RETIRED_MESSAGE = "This voucher was started on an old form and can't be continued. Start a new one.";

/** Creating a voucher while vehicle condition is off or not migrated (409). */
export const CONDITION_REQUIRED_CODE = 'CONDITION_REQUIRED';
export const CONDITION_REQUIRED_MESSAGE = 'Voucher forms need vehicle condition to be switched on.';

/** A Close voucher refused because the car's Open voucher is not signed yet (409). */
export const OPEN_VOUCHER_UNSIGNED_CODE = 'OPEN_VOUCHER_UNSIGNED';
export function openVoucherUnsignedMessage(voucherNo: string, plate: string): string {
  return `Open voucher ${voucherNo} for ${plate} isn't signed yet. Ask the office to void it if it was abandoned.`;
}
