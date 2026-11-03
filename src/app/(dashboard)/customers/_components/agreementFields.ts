import { displayPerson } from '@/lib/format/person';
import { dateOrDash, fmtMoney } from './format';
import type { Agreement } from './types';

export interface AgreementField {
  label: string;
  value: (a: Agreement) => string;
  /** Emphasise the value (key money figures, identifiers). */
  strong?: boolean;
  /** Tabular digits for plates and numbers. */
  numeric?: boolean;
}

const text = (v: string | number | null | undefined) => (v == null || v === '' ? '—' : String(v));

export const VEHICLE_FIELDS: AgreementField[] = [
  { label: 'Vehicle no', value: (a) => text(a.assetNum), strong: true, numeric: true },
  { label: 'Reg no', value: (a) => text(a.assetRegistrationNo), strong: true, numeric: true },
  { label: 'Model', value: (a) => text(a.vehicleModel) },
  { label: 'Type', value: (a) => text(a.vehicleType) },
  { label: 'Class', value: (a) => text(a.vehicleClass) },
  { label: 'Location', value: (a) => text(a.vehicleLocation) },
];

export const TERM_FIELDS: AgreementField[] = [
  // Billing
  { label: 'Period of hire', value: (a) => (a.periodOfHire ? `${a.periodOfHire} months` : '—'), numeric: true },
  { label: 'Unit rate', value: (a) => fmtMoney(a.unitRate), strong: true, numeric: true },
  { label: 'Rental amount', value: (a) => fmtMoney(a.rentalAmount), strong: true, numeric: true },
  { label: 'Deposit', value: (a) => fmtMoney(a.depositAmount), numeric: true },
  { label: 'Advance bill count', value: (a) => text(a.advanceBillCount), numeric: true },
  { label: 'Last bill date', value: (a) => dateOrDash(a.lastBillDate) },
  { label: 'Transport charges', value: (a) => text(a.transportCharges) },
  { label: 'Liquidated damage', value: (a) => fmtMoney(a.liquidatedDamage), numeric: true },
  // Details
  { label: 'D/O no', value: (a) => text(a.deliveryOrderNo), numeric: true },
  { label: 'Customer P/O no', value: (a) => text(a.customerPoNo), numeric: true },
  { label: 'Credit note', value: (a) => text(a.creditNote) },
  { label: 'GST rate', value: (a) => (a.gstRate != null ? `${a.gstRate}%` : '—'), numeric: true },
  // Insurance
  { label: '3rd party damage', value: (a) => fmtMoney(a.thirdPartyDamage), numeric: true },
  { label: '3rd party excess', value: (a) => fmtMoney(a.thirdPartyExcess), numeric: true },
  { label: 'Own damage excess', value: (a) => fmtMoney(a.ownDamageExcess), strong: true, numeric: true },
  { label: 'Malaysia excess', value: (a) => fmtMoney(a.malaysiaExcess), numeric: true },
  { label: 'Windscreen excess', value: (a) => fmtMoney(a.windscreenExcess), numeric: true },
  { label: 'Airside insurance', value: (a) => text(a.airsideInsurance) },
  { label: 'Collision damage', value: (a) => text(a.collisionDamage) },
  { label: 'Personal accident', value: (a) => text(a.personalAccidentInsurance) },
];

/** Salesperson row, shown only when the agreement has one. */
export const SALESPERSON_FIELD: AgreementField = {
  label: 'Salesperson',
  value: (a) => displayPerson(a.salesman),
};

export function hasVehicleInfo(a: Agreement): boolean {
  return Boolean(a.assetNum || a.assetRegistrationNo || a.vehicleModel || a.vehicleType || a.vehicleClass || a.vehicleLocation);
}

export function agreementFields(a: Agreement): AgreementField[] {
  return a.salesman?.trim() ? [...TERM_FIELDS, SALESPERSON_FIELD] : TERM_FIELDS;
}
