import type { CreateFieldDef } from '@/components/fleet/createFields';
import type { LookupKind } from '@/components/ui/form/LookupCombobox';
import { legacyDateTimeText } from '@/components/ui/form/dateValues';
import { CLAIM_TYPE_OPTIONS } from '@/lib/accidentCases';
import { vehiclePlateError } from '@/lib/vehiclePlate';
import { sectionOptions } from './accidentLabels';
import type { AccidentEditableField } from './types';

/**
 * One field list for an accident case, shared by "Log accident" (create) and
 * the case drawer (read / Edit), so both show the same labels in the same
 * order — like Add / Edit job in the Command Center.
 */

export type AccidentFieldKey = AccidentEditableField | 'vehicleNo';
export type AccidentFieldInput = 'text' | 'textarea' | 'date' | 'datetime' | 'select' | 'lookup';
/** Drawer section the field sits in. */
export type AccidentFieldGroup = 'case' | 'workshop' | 'billing';

export interface AccidentFieldDef {
  key: AccidentFieldKey;
  /** Sentence case. */
  label: string;
  input: AccidentFieldInput;
  group: AccidentFieldGroup;
  lookup?: LookupKind;
  /** Lookup: a value outside the master list is allowed (legacy rows hold free text). */
  allowFreeText?: boolean;
  /** POST /api/accidents accepts it — shown in Log accident. */
  create?: boolean;
  /** Required in Log accident. */
  required?: boolean;
  wide?: boolean;
  placeholder?: string;
}

export const ACCIDENT_FIELDS: readonly AccidentFieldDef[] = [
  { key: 'vehicleNo', label: 'Vehicle plate', input: 'lookup', lookup: 'plate', allowFreeText: true, group: 'case', create: true, required: true, placeholder: 'Search plate, e.g. SBA1234A' },
  { key: 'claimType', label: 'Claim type', input: 'select', group: 'case', create: true, required: true, placeholder: 'Select claim type' },
  { key: 'section', label: 'Group', input: 'select', group: 'case', create: true },
  { key: 'mxAccidentNo', label: 'MX accident no', input: 'text', group: 'case', create: true },
  { key: 'orderId', label: 'Pitstop order ID', input: 'text', group: 'case', create: true },
  { key: 'cce', label: 'CCE', input: 'lookup', lookup: 'cce', allowFreeText: true, group: 'case', create: true, placeholder: 'Search CCE' },
  { key: 'dateOfAccident', label: 'Date and time of accident', input: 'datetime', group: 'case', create: true },
  { key: 'reportingDate', label: 'Reporting date', input: 'text', group: 'case', create: true },
  { key: 'customer', label: 'Customer', input: 'lookup', lookup: 'customer', allowFreeText: true, group: 'case', create: true, placeholder: 'Search customer' },
  { key: 'vehicleModel', label: 'Vehicle model', input: 'text', group: 'case', create: true },
  { key: 'userDriver', label: 'User / driver', input: 'text', group: 'case' },
  { key: 'sale', label: 'Sale', input: 'text', group: 'case' },
  { key: 'tpInsurance', label: 'TP insurance', input: 'text', group: 'case' },
  { key: 'description', label: 'Accident description', input: 'textarea', group: 'case', create: true, wide: true },
  { key: 'workshop', label: 'Workshop', input: 'lookup', lookup: 'workshop', allowFreeText: true, group: 'workshop', create: true, placeholder: 'Search workshop' },
  { key: 'dateInWs', label: 'Date in workshop', input: 'date', group: 'workshop', create: true },
  { key: 'estReadyDate', label: 'Est. ready date', input: 'date', group: 'workshop', create: true },
  { key: 'dateReturn', label: 'Date returned', input: 'date', group: 'workshop' },
  { key: 'mxStatus', label: 'MX status', input: 'text', group: 'workshop' },
  { key: 'remarks', label: 'Repair status / remarks', input: 'textarea', group: 'workshop', wide: true },
  { key: 'repairRemarks', label: 'Repair remarks', input: 'textarea', group: 'workshop', wide: true },
  { key: 'excessAmount', label: 'Excess / billing notes', input: 'textarea', group: 'billing', wide: true },
  { key: 'cxInvoiceNo', label: 'CX invoice no', input: 'text', group: 'billing' },
  { key: 'undertakingLetter', label: 'Undertaking / mutual settlement', input: 'textarea', group: 'billing', wide: true },
  { key: 'actionFollowUp', label: 'Action to follow up', input: 'textarea', group: 'billing', wide: true },
];

/** The drawer's editable fields (the plate is the header, not a field). */
export const DETAIL_FIELDS = ACCIDENT_FIELDS.filter((f): f is AccidentFieldDef & { key: AccidentEditableField } => f.key !== 'vehicleNo');

const CREATE_TYPE: Record<AccidentFieldInput, CreateFieldDef['type']> = {
  text: 'text',
  textarea: 'text',
  date: 'date',
  datetime: 'datetime',
  select: 'select',
  lookup: 'lookup',
};

function createExtras(key: AccidentFieldKey): Partial<CreateFieldDef> {
  if (key === 'vehicleNo') return { validate: vehiclePlateError };
  if (key === 'claimType') return { options: CLAIM_TYPE_OPTIONS, noDefault: true };
  // New cases always start in the Backlog register.
  if (key === 'section') return { options: sectionOptions('BACKLOG') };
  // Picker value is stored in the column's existing text shape ("13/07/2026 0930HRS").
  if (key === 'dateOfAccident') return { toPayload: legacyDateTimeText };
  return {};
}

/** "Log accident" fields, in detail order; keys match POST /api/accidents. */
export function accidentCreateFields(): CreateFieldDef[] {
  return ACCIDENT_FIELDS.filter((f) => f.create).map((f) => ({
    key: f.key,
    label: f.label,
    type: CREATE_TYPE[f.input],
    required: f.required,
    lookup: f.lookup,
    allowFreeText: f.allowFreeText,
    placeholder: f.placeholder,
    ...createExtras(f.key),
  }));
}

const LEGACY_DATETIME = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(\d{2}):?(\d{2})\s*(?:HRS?)?$/i;

/** "13/07/2026 0930HRS" → "2026-07-13T09:30" for the picker; '' when the text can't be read. */
export function legacyDateTimeToInput(text: string | null | undefined): string {
  const m = LEGACY_DATETIME.exec((text ?? '').trim());
  if (!m) return '';
  const [, d, mo, y, h, mi] = m;
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T${h}:${mi}`;
}
