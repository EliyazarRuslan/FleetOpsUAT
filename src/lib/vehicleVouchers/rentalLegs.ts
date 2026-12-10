/**
 * Rental legs — each rental leg (Open, Close) is its own one-leg voucher
 * (2026-12-10 split). The four two-section ids stay valid for old drafts.
 *
 * Client-safe module: pure data, no DB/server imports.
 */

import type { VehicleClass, VoucherTypeId } from './types';

export type RentalLeg = 'open' | 'close';
export type RentalTerm = 'st' | 'lt';

/** Details field on a Close voucher holding the VF number of the Open it follows. */
export const OPEN_VOUCHER_FIELD_KEY = 'openVoucherNo';

/** Form key an old two-section voucher carries once its car was closed on another voucher. */
export const CLOSED_ON_FIELD_KEY = 'close.closedOn';

/** Keys only the server writes: a client-supplied copy is dropped on every write path. */
export const SERVER_ONLY_FORM_KEYS: readonly string[] = [CLOSED_ON_FIELD_KEY];

/** `formData` without the server-only keys (a new object; the input is untouched). */
export function stripServerOnlyKeys<T extends Readonly<Record<string, unknown>>>(formData: T): T {
  return Object.fromEntries(Object.entries(formData).filter(([key]) => !SERVER_ONLY_FORM_KEYS.includes(key))) as T;
}

/** Form key of a Close's link to its Open (values key on `${section}.${field}`). */
export const OPEN_VOUCHER_FORM_KEY = `details.${OPEN_VOUCHER_FIELD_KEY}`;

/**
 * A save of a one-leg Close keeps the Open link the server stored when the
 * voucher was created — a client copy is never taken (changed, blanked or left
 * out alike): erasing it would let that Open be linked by another Close. Any
 * other form's data is returned as is. A new object; the inputs are untouched.
 */
export function withStoredOpenLink<T extends Readonly<Record<string, unknown>>>(
  voucherType: string, stored: Readonly<Record<string, unknown>>, incoming: T,
): T {
  if (rentalLegOf(voucherType) !== 'close') return incoming;
  const rest = Object.fromEntries(Object.entries(incoming).filter(([key]) => key !== OPEN_VOUCHER_FORM_KEY));
  const kept = stored[OPEN_VOUCHER_FORM_KEY];
  return (kept === undefined ? rest : { ...rest, [OPEN_VOUCHER_FORM_KEY]: kept }) as T;
}

/** The voucher number an old two-section voucher was closed on, or null. */
export function closedOnOf(formData: Readonly<Record<string, unknown>>): string | null {
  const value = formData[CLOSED_ON_FIELD_KEY];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

export const RENTAL_LEG_TYPE_IDS: readonly VoucherTypeId[] = [
  'rental-st-open-passenger',
  'rental-st-open-commercial',
  'rental-st-close-passenger',
  'rental-st-close-commercial',
  'rental-lt-open-passenger',
  'rental-lt-open-commercial',
  'rental-lt-close-passenger',
  'rental-lt-close-commercial',
];

const LEG_ID = /^rental-(st|lt)-(open|close)-(passenger|commercial)$/;
const TWO_SECTION_ID = /^rental-(st|lt)-(passenger|commercial)$/;

export function rentalLegTypeId(term: RentalTerm, leg: RentalLeg, vehicleClass: VehicleClass): VoucherTypeId {
  return `rental-${term}-${leg}-${vehicleClass === 'PASSENGER' ? 'passenger' : 'commercial'}` as VoucherTypeId;
}

/** The leg a one-leg id covers; null for two-section and non-rental ids. */
export function rentalLegOf(voucherType: string): RentalLeg | null {
  const match = LEG_ID.exec(voucherType);
  return match ? (match[2] as RentalLeg) : null;
}

/** Short or long term, for one-leg and two-section ids alike; null otherwise. */
export function rentalTermOf(voucherType: string): RentalTerm | null {
  const match = LEG_ID.exec(voucherType) ?? TWO_SECTION_ID.exec(voucherType);
  return match ? (match[1] as RentalTerm) : null;
}

/** True for the four original Open + Close forms. */
export function isTwoSectionRentalType(voucherType: string): boolean {
  return TWO_SECTION_ID.test(voucherType);
}
