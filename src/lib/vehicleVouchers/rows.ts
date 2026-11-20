/**
 * Vehicle Voucher Forms — field builders and the rental checklist rows.
 *
 * Rows mirror the 2026-11-16 mock-ups (spec §2): each row's choices in printed
 * order, the choices that record a problem (`flagged`), the detail blank shown
 * only on a flagged choice, and the answer "All OK" fills (`ok` — the first
 * choice unless the CCR must count or pick). The seven rows damage billing
 * prices keep their legacy keys (spec §9): remoteKeySet, digitalCard,
 * spareTyre, carJackTools, breakdownSign, floorMats, cleanliness.
 *
 * Every builder returns fresh objects so a row list reused across the stages
 * of one voucher never shares references.
 *
 * Client-safe module: pure data, no DB/server imports.
 */

import type { VehicleClass, VoucherField } from './types';

type FieldExtra = Omit<Partial<VoucherField>, 'key' | 'label' | 'kind'>;

export const textField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'text',
  ...extra,
});

export const textareaField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'textarea',
  ...extra,
});

export const dateField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'date',
  ...extra,
});

export const timeField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'time',
  ...extra,
});

export const checkboxField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'checkbox',
  ...extra,
});

export const selectField = (
  key: string,
  label: string,
  options: readonly string[],
  extra: FieldExtra = {},
): VoucherField => ({ key, label, kind: 'select', options, ...extra });

export const selectDetailField = (
  key: string,
  label: string,
  options: readonly string[],
  detailLabel: string,
  extra: FieldExtra = {},
): VoucherField => ({ key, label, kind: 'selectDetail', options, detailLabel, ...extra });

/* ── Checklist rows ────────────────────────────────────────────────────── */

interface RowSpec {
  readonly key: string;
  readonly label: string;
  readonly options: readonly string[];
  readonly flagged: readonly string[];
  /** Detail blank shown when a flagged choice is picked. */
  readonly detail?: string;
  /** "All OK" answer; defaults to the first choice. */
  readonly ok?: string | null;
}

const row = (spec: RowSpec): VoucherField => {
  const common = {
    key: spec.key,
    label: spec.label,
    options: spec.options,
    flagged: spec.flagged,
    ok: spec.ok === undefined ? spec.options[0] : spec.ok,
    required: true,
  };
  return spec.detail
    ? { ...common, kind: 'selectDetail', detailLabel: spec.detail, detailOn: 'flagged' }
    : { ...common, kind: 'select' };
};

const YES_NO = ['Yes', 'No'] as const;
const NO = ['No'] as const;

const yesNo = (key: string, label: string, detail?: string): RowSpec => ({
  key, label, options: YES_NO, flagged: NO, detail,
});

const okOr = (key: string, label: string, problems: readonly string[], detail?: string): RowSpec => ({
  key, label, options: ['OK', ...problems], flagged: problems, detail,
});

const KEYS: RowSpec = {
  key: 'remoteKeySet', label: 'Remote / key set', options: ['Qty 1', 'Qty 2', 'Missing'], flagged: ['Missing'], ok: null,
};
const SPARE = yesNo('spareTyre', 'Spare tyre / doughnut');
const TOOLS = yesNo('carJackTools', 'Jack, wrench & tools', 'Missing pieces');
const BSIGN = yesNo('breakdownSign', 'Breakdown sign / patch kit');
const CLEAN = yesNo('cleanliness', 'Clean');
const CAM: RowSpec = {
  key: 'cam', label: 'In-car camera', options: ['Front', 'Front & rear', 'None'], flagged: ['None'], ok: null,
};
const MATS: RowSpec = {
  key: 'floorMats', label: 'Floor mats', options: ['All', 'Missing'], flagged: ['Missing'], detail: 'Missing pieces',
};
const SD = okOr('sd', 'SD card', ['Missing']);
const AIRCON = okOr('aircon', 'Aircon ducts', ['Broken']);
const SEAT = okOr('seat', 'Leather seats', ['Torn', 'Stain'], 'Which seat / side');
/** Parking sensors: the CCR must choose — a car without them is "Not fitted", not a problem. */
const SENSOR = (key: string, label: string): RowSpec => ({
  key, label, options: ['OK', 'Faulty', 'Not fitted'], flagged: ['Faulty'], ok: null,
});

const SHORT_TERM_ROWS: readonly RowSpec[] = [
  // Exterior (6)
  KEYS,
  yesNo('digitalCard', 'Digital card'),
  SPARE,
  TOOLS,
  BSIGN,
  okOr('mirror', 'Side mirror folding', ['Damaged'], 'Damage cover'),
  // Interior (6)
  MATS,
  CLEAN,
  CAM,
  SD,
  AIRCON,
  SEAT,
];

const LONG_TERM_ROWS: readonly RowSpec[] = [
  // Exterior (16)
  KEYS,
  okOr('lamps', 'Headlamp / fog lamp', ['Damaged']),
  okOr('wiper', 'Front / rear wiper', ['Faulty']),
  SPARE,
  TOOLS,
  BSIGN,
  okOr('door', 'Door lock / handle', ['Faulty']),
  { key: 'smell', label: 'Bad / cigarette / chemical smell', options: ['None', 'Yes'], flagged: ['Yes'] },
  CLEAN,
  okOr('media', 'Multimedia / radio & player', ['Faulty']),
  CAM,
  okOr('mirror', 'Side mirror condition', ['Damaged'], 'Damage cover'),
  yesNo('wcap', 'Wheel caps', 'Missing / damaged pieces'),
  yesNo('mud', 'Mudguards', 'Missing / damaged pieces'),
  SENSOR('fsens', 'Forward sensor'),
  SENSOR('rsens', 'Reverse sensor'),
  // Interior (18)
  MATS,
  okOr('dash', 'Dashboard', ['Crack', 'Scratch', 'Stain']),
  okOr('gear', 'Gear knob', ['Missing', 'Damage']),
  okOr('trim', 'Door trim board', ['Crack', 'Scratch', 'Stain']),
  okOr('visor', 'Sun visor & mirror', ['Damage', 'Dirty', 'Missing']),
  okOr('rvm', 'Rear-view mirror', ['Damage', 'Drooping']),
  okOr('belt', 'Seat belt / buckle', ['Broken', 'Missing']),
  { key: 'rcam', label: 'Reverse camera', options: ['OK', 'Broken', 'Missing', 'N/A'], flagged: ['Broken', 'Missing'] },
  okOr('board', 'Rear cargo board', ['Damage', 'Stain']),
  AIRCON,
  okOr('lever', 'Seat lever', ['Broken']),
  okOr('glove', 'Glove compartment', ['Broken']),
  SD,
  SEAT,
  okOr('steer', 'Steering leather', ['Torn', 'Stain']),
  okOr('corr', 'Corrosive parts', ['Damaged']),
  okOr('lpanel', 'Left cargo side panel', ['Damaged']),
  okOr('rpanel', 'Right cargo side panel', ['Damaged']),
];

/** Short-term rental checklist: 6 exterior then 6 interior rows (Passenger and Commercial alike). */
export const shortTermRows = (): VoucherField[] => SHORT_TERM_ROWS.map(row);

/** Cargo-area rows: a passenger car has no cargo board or cargo side panels. */
const CARGO_ROW_KEYS: ReadonlySet<string> = new Set(['board', 'lpanel', 'rpanel']);

/**
 * Long-term rental checklist: 16 exterior then 18 interior rows on a
 * Commercial vehicle (34); a Passenger car omits the three cargo rows (31).
 */
export const longTermRows = (vehicleClass: VehicleClass): VoucherField[] =>
  LONG_TERM_ROWS.filter((spec) => vehicleClass === 'COMMERCIAL' || !CARGO_ROW_KEYS.has(spec.key)).map(row);
