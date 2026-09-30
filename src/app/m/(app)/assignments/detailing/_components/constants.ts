// ── Detailing form select options ──────────────────────────────────────────

export interface SelectOption {
  label: string;
  value: string;
}

export const JOB_TYPE_OPTIONS: SelectOption[] = [
  { label: 'Open Rental', value: 'Open Rental' },
  { label: 'Replacement', value: 'Replacement' },
  { label: 'Long Term Rental', value: 'Long Term Rental' },
  { label: 'Servicing', value: 'Servicing' },
  { label: 'Detail Only', value: 'Detail Only' },
  { label: 'Other', value: 'Other' },
];

export const FUEL_TYPE_OPTIONS: SelectOption[] = [
  { label: 'Petrol', value: 'PETROL' },
  { label: 'Diesel', value: 'DIESEL' },
  { label: 'Petrol Hybrid', value: 'PETROL_HYBRID' },
  { label: 'Diesel Hybrid', value: 'DIESEL_HYBRID' },
  { label: 'Electric', value: 'ELECTRIC' },
  { label: 'Other', value: 'OTHER' },
];

export const TIME_SLOT_OPTIONS: SelectOption[] = [
  { label: '0930', value: '0930' },
  { label: '1130', value: '1130' },
  { label: '1330', value: '1330' },
  { label: 'Open / Close Rental', value: 'RETURNS' },
  { label: 'Open Rental', value: 'OPEN_RENTAL' },
  { label: 'Close Rental', value: 'CLOSE_RENTAL' },
  { label: 'Safekeeping Vehicle', value: 'SAFEKEEPING' },
  { label: 'Test Drive / Self Drive', value: 'TEST_DRIVE' },
  { label: 'Waitlist', value: 'WAITLIST' },
];

export const NUM_DETAIL_OPTIONS: SelectOption[] = Array.from({ length: 20 }, (_, i) => ({
  label: String(i + 1),
  value: String(i + 1),
}));

/** Vehicle Expense categories — mirrors the legacy Jotform "Vehicle Expense"
 *  Type dropdown. Values are stored verbatim in the expenses JSON. */
export const EXPENSE_TYPE_OPTIONS: SelectOption[] = [
  { label: 'Petrol', value: 'Petrol' },
  { label: 'EV Charging', value: 'EV Charging' },
  { label: 'ERP', value: 'ERP' },
  { label: 'Car Park', value: 'Car Park' },
  { label: 'Car Wash', value: 'Car Wash' },
  { label: 'Taxi/Grab', value: 'Taxi/Grab' },
];
