/**
 * Vehicle Voucher Forms — template registry.
 *
 * The six mobile voucher forms (spec 2026-11-16) expressed as data: rental
 * (short- and long-term) and vehicle exchange, each in a Passenger and a
 * Commercial variant. Passenger and Commercial share their rows except on a
 * long-term rental, where a Passenger car has no cargo rows; the printed title
 * differs (the condition engine picks the diagram from the vehicle). The phone
 * offers three forms and picks the class from the vehicle (families.ts). Each entry lists its sections in page order, fields in printed
 * order, the acknowledgement paragraph and the signature slots. The mobile
 * renderer, API validation and the PDF generator all read from here.
 *
 * The nine forms these replaced are only known by id (RETIRED_VOUCHER_TYPES)
 * so their stored rows can be recognised; they never resolve to a template.
 *
 * Client-safe module: pure data, no DB/server imports.
 */

import { SERVICE_BREAKDOWN_TEMPLATE } from './breakdownTemplate';
import {
  checkboxField,
  dateField,
  longTermRows,
  selectDetailField,
  selectField,
  shortTermRows,
  textareaField,
  textField,
  timeField,
} from './rows';
import {
  RETIRED_VOUCHER_TYPES,
  type SignatureSlot,
  type VehicleClass,
  type VoucherField,
  type VoucherSection,
  type VoucherTemplate,
  type VoucherTypeId,
} from './types';

import { OPEN_VOUCHER_FIELD_KEY, rentalLegTypeId, type RentalLeg, type RentalTerm } from './rentalLegs';
import { TENANT } from '@/lib/tenant';

/* ── Footnotes & acknowledgements (printed copy — keep verbatim) ────────── */

const FOOTNOTE_SURCHARGE =
  'A service surcharge of $25 + GST (along with the top-up of the fuel charges) is applicable for failure to return with the same level of fuel / EV battery is less than 80% charged that was given during open rental. Please top up with premium grade fuel / EV charge > 80%.';

const FOOTNOTE_PARKING = 'Hirer will be liable for any parking charges incurred.';

export const FOOTNOTE_FAIR_WEAR = 'No charges for fair wear & tear condition.';

export const RENTAL_FOOTNOTES: readonly string[] = [FOOTNOTE_SURCHARGE, FOOTNOTE_PARKING];

export const OPEN_ACK =
  'I acknowledge & confirm that I have examined the above said vehicle and that the same is in good condition and to my satisfaction in every respect together with the accessories/items listed above. This voucher is used in conjunction with the rental agreement terms and conditions.';

export const CLOSE_ACK =
  'A final inspection on the above said vehicle will be carried out at our Service Centre. We will inform you accordingly should we discover any additional damages on the vehicle. This voucher is used in conjunction with the rental agreement terms and conditions.';

export const SWOP_ACK =
  `I acknowledge & confirm that I have examined the above said vehicle and that the same is in the condition stated, together with the accessories/items listed. 1. Fuel/EV level incurred during maintenance process will be at the hirer's expenses. 2. I have been reminded to remove all personal belongings or other items from the vehicle and agree that ${TENANT.tradingName} will not be responsible for loss or damage to any of the Hirer's belongings or other items left in the vehicle.`;

/* ── On-screen wording (spec §5 — the PDF prints the paragraphs above) ─── */

const SCREEN_OPEN_ACK = {
  title: 'Vehicle examined and in good condition',
  body: 'Accessories as listed above. Used with the rental agreement terms and conditions.',
} as const;

const SCREEN_CLOSE_ACK = {
  title: 'Vehicle returned as recorded',
  body: 'A final inspection is done at our Service Centre. We will inform the hirer of any additional damage.',
} as const;

const SCREEN_EXCHANGE_ACK = {
  title: 'Condition checked, belongings removed',
  body: `Fuel/EV used during maintenance is at the hirer’s expense. ${TENANT.tradingName} is not liable for items left in the vehicle.`,
} as const;

const RENTAL_SCREEN_FOOTNOTES: readonly string[] = [
  '$25 + GST surcharge, plus top-up cost, if fuel is lower than at open or EV is under 80%. Top up with premium fuel.',
  'Hirer pays any parking charges incurred.',
];

const SCREEN_FAIR_WEAR = 'No charge for fair wear and tear.';

/* ── Stage building blocks ─────────────────────────────────────────────── */

/** Wording that follows the direction of a stage: the car going out or coming in. */
interface Direction {
  date: string;
  time: string;
  staff: string;
}

const OUT: Direction = { date: 'Date out', time: 'Time out', staff: 'Checked out by' };
const IN: Direction = { date: 'Date in', time: 'Time in', staff: 'Checked in by' };

const whenFields = (dir: Direction): VoucherField[] => [
  dateField('date', dir.date, { required: true, half: true }),
  timeField('time', dir.time, { required: true, half: true }),
];

const signOffFields = (dir: Direction, ackTitle: string): VoucherField[] => [
  checkboxField('ack', ackTitle, { required: true }),
  textField('staff', dir.staff, { prefill: 'ccrName', required: true }),
];

const customerSlot = (sectionKey: string, suffix: string, label: string): SignatureSlot[] => [
  { key: `${sectionKey}-${suffix}`, label, signer: 'CUSTOMER', required: true },
];

/* ── Rental (short- and long-term) ─────────────────────────────────────── */

const rentalDetails = (): VoucherSection => ({
  key: 'details',
  title: 'Details',
  fields: [
    textField('hirer', 'Hirer', { prefill: 'hirerName', required: true }),
    textField('makeModel', 'Make / model', { prefill: 'vehicleModel', required: true }),
    textField('vehicleRegNo', 'Vehicle reg no.', { prefill: 'vehicleNumber', required: true }),
    textField('agreementNo', 'Agreement no.', { prefill: 'agreementNo' }),
  ],
  signatures: [],
});

/** A rental stage's checklist rows for the template's vehicle class. */
type RentalRows = (vehicleClass: VehicleClass) => VoucherField[];

const rentalStageFields = (
  dir: Direction,
  ackTitle: string,
  rows: VoucherField[],
): VoucherField[] => [
  ...whenFields(dir),
  ...rows,
  textareaField('remarks', 'Remarks'),
  ...signOffFields(dir, ackTitle),
];

const HIRER_SLOT_LABEL = 'Hirer / On behalf of the Hirer';

interface RentalTemplateSpec {
  id: VoucherTypeId;
  title: string;
  shortTitle: string;
  vehicleClass: VehicleClass;
  rows: RentalRows;
}

/** The three sections of a rental, built once for both the two-section and one-leg shapes. */
const rentalSections = (spec: RentalTemplateSpec): Record<'details' | 'open' | 'close', VoucherSection> => ({
  details: rentalDetails(),
  open: {
    key: 'open',
    title: 'Open rental',
    subtitle: 'Car handed to hirer',
    fields: rentalStageFields(OUT, SCREEN_OPEN_ACK.title, spec.rows(spec.vehicleClass)),
    acknowledgement: OPEN_ACK,
    screenAcknowledgement: { ...SCREEN_OPEN_ACK },
    signatures: customerSlot('open', 'hirer', HIRER_SLOT_LABEL),
    condition: { role: 'CHECK_OUT', vehicle: 'PRIMARY' },
  },
  close: {
    key: 'close',
    title: 'Close rental',
    subtitle: 'Car returned by hirer',
    fields: rentalStageFields(IN, SCREEN_CLOSE_ACK.title, spec.rows(spec.vehicleClass)),
    acknowledgement: CLOSE_ACK,
    screenAcknowledgement: { ...SCREEN_CLOSE_ACK },
    signatures: customerSlot('close', 'hirer', HIRER_SLOT_LABEL),
    condition: { role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' },
  },
});

const rentalShell = (spec: RentalTemplateSpec, sections: VoucherSection[]): VoucherTemplate => ({
  id: spec.id,
  title: spec.title,
  shortTitle: spec.shortTitle,
  category: 'RENTAL',
  vehicleClass: spec.vehicleClass,
  legs: 'sequential',
  footnotes: [...RENTAL_FOOTNOTES],
  screenFootnotes: [...RENTAL_SCREEN_FOOTNOTES],
  sections,
});

const rentalTemplate = (spec: RentalTemplateSpec): VoucherTemplate => {
  const { details, open, close } = rentalSections(spec);
  return rentalShell(spec, [details, open, close]);
};

/** A one-leg rental voucher: details plus Open or Close. A Close names the Open it follows. */
const rentalLegTemplate = (term: RentalTerm, leg: RentalLeg, vehicleClass: VehicleClass): VoucherTemplate => {
  const spec: RentalTemplateSpec = {
    id: rentalLegTypeId(term, leg, vehicleClass),
    title: `${term === 'st' ? 'Short' : 'Long'}-Term Rental Voucher (${leg === 'open' ? 'Open' : 'Close'}) — ${
      vehicleClass === 'PASSENGER' ? 'Passenger' : 'Commercial'
    } Vehicle`,
    shortTitle: `${term.toUpperCase()} ${leg === 'open' ? 'Open' : 'Close'} · ${
      vehicleClass === 'PASSENGER' ? 'Passenger' : 'Commercial'
    }`,
    vehicleClass,
    rows: term === 'st' ? shortTermRows : longTermRows,
  };
  const sections = rentalSections(spec);
  const details =
    leg === 'close'
      ? {
          ...sections.details,
          fields: [
            ...sections.details.fields,
            textField(OPEN_VOUCHER_FIELD_KEY, 'Open voucher', { readOnly: true }),
          ],
        }
      : sections.details;
  return rentalShell(spec, [details, sections[leg]]);
};

/* ── Vehicle exchange ──────────────────────────────────────────────────── */

const exchangeDetails = (): VoucherSection => ({
  key: 'details',
  title: 'Details',
  fields: [
    textField('companyName', 'Company', { prefill: 'company', required: true }),
    textField('userName', 'User’s name', { prefill: 'userName' }),
    textField('agreementNo', 'Agreement no.', { prefill: 'agreementNo' }),
    textField('jobCard', 'Job card', { prefill: 'jobCard' }),
    textField('driverContact', 'Driver / contact', { prefill: 'contactNumber' }),
    textField('address', 'Address', { prefill: 'address' }),
  ],
  signatures: [],
});

/** The first stage of each vehicle names it and records its cashcard. */
const firstStageFields = (dir: Direction): VoucherField[] => [
  textField('model', 'Model', { prefill: 'vehicleModel' }),
  textField('regNo', 'Reg no.', { prefill: 'vehicleNumber', required: true }),
  ...whenFields(dir),
  selectField('cashcard', 'Cashcard', ['Yes', 'No'], { required: true, ok: null }),
  textareaField('items', 'Belongings'),
  textareaField('remarks', 'Remarks'),
  ...signOffFields(dir, SCREEN_EXCHANGE_ACK.title),
];

const secondStageFields = (dir: Direction): VoucherField[] => [
  ...whenFields(dir),
  textareaField('items', 'Belongings'),
  textareaField('remarks', 'Remarks'),
  ...signOffFields(dir, SCREEN_EXCHANGE_ACK.title),
];

const exchangeStage = (
  stage: Pick<VoucherSection, 'key' | 'title' | 'subtitle' | 'group' | 'condition'>,
  fields: VoucherField[],
): VoucherSection => ({
  ...stage,
  fields,
  acknowledgement: SWOP_ACK,
  screenAcknowledgement: { ...SCREEN_EXCHANGE_ACK },
  signatures: customerSlot(stage.key, 'customer', 'Customer signature'),
});

const exchangeTemplate = (
  id: VoucherTypeId,
  title: string,
  shortTitle: string,
  vehicleClass: VehicleClass,
): VoucherTemplate => ({
  id,
  title,
  shortTitle,
  category: 'EXCHANGE',
  vehicleClass,
  legs: 'independent',
  footnotes: [...RENTAL_FOOTNOTES, FOOTNOTE_FAIR_WEAR],
  screenFootnotes: [...RENTAL_SCREEN_FOOTNOTES, SCREEN_FAIR_WEAR],
  sections: [
    exchangeDetails(),
    exchangeStage(
      {
        key: 'cust-in',
        title: 'Check-in',
        subtitle: 'Customer’s car arrives for service',
        group: 'Form 1 · Customer vehicle',
        condition: { role: 'CHECK_IN', vehicle: 'PRIMARY' },
      },
      firstStageFields(IN),
    ),
    exchangeStage(
      {
        key: 'cust-out',
        title: 'Check-out',
        subtitle: 'Car returned to customer',
        condition: { role: 'CHECK_OUT', vehicle: 'PRIMARY', carryFrom: 'cust-in' },
      },
      secondStageFields(OUT),
    ),
    exchangeStage(
      {
        key: 'repl-out',
        title: 'Check-out',
        subtitle: 'Replacement handed to customer',
        group: 'Form 2 · Replacement vehicle',
        condition: { role: 'CHECK_OUT', vehicle: 'REPLACEMENT' },
      },
      firstStageFields(OUT),
    ),
    exchangeStage(
      {
        key: 'repl-in',
        title: 'Check-in',
        subtitle: 'Replacement returned',
        condition: { role: 'CHECK_IN', vehicle: 'REPLACEMENT', baselineFrom: 'repl-out' },
      },
      secondStageFields(IN),
    ),
  ],
});

/* ── The registry ──────────────────────────────────────────────────────── */

const RENTAL_LEG_TEMPLATES: readonly VoucherTemplate[] = (['st', 'lt'] as const).flatMap((term) =>
  (['open', 'close'] as const).flatMap((leg) =>
    (['PASSENGER', 'COMMERCIAL'] as const).map((cls) => rentalLegTemplate(term, leg, cls)),
  ),
);

export const VOUCHER_TEMPLATES: readonly VoucherTemplate[] = [
  rentalTemplate({
    id: 'rental-st-passenger',
    title: 'Short-Term Rental Voucher — Passenger Vehicle',
    shortTitle: 'ST Rental · Passenger',
    vehicleClass: 'PASSENGER',
    rows: shortTermRows,
  }),
  rentalTemplate({
    id: 'rental-st-commercial',
    title: 'Short-Term Rental Voucher — Commercial Vehicle',
    shortTitle: 'ST Rental · Commercial',
    vehicleClass: 'COMMERCIAL',
    rows: shortTermRows,
  }),
  rentalTemplate({
    id: 'rental-lt-passenger',
    title: 'Long-Term Rental Voucher — Passenger Vehicle',
    shortTitle: 'LT Rental · Passenger',
    vehicleClass: 'PASSENGER',
    rows: longTermRows,
  }),
  rentalTemplate({
    id: 'rental-lt-commercial',
    title: 'Long-Term Rental Voucher — Commercial Vehicle',
    shortTitle: 'LT Rental · Commercial',
    vehicleClass: 'COMMERCIAL',
    rows: longTermRows,
  }),
  exchangeTemplate('exchange-passenger', 'Vehicle Exchange Form — Passenger Vehicle', 'Exchange · Passenger', 'PASSENGER'),
  exchangeTemplate('exchange-commercial', 'Vehicle Exchange Form — Commercial Vehicle', 'Exchange · Commercial', 'COMMERCIAL'),
  ...RENTAL_LEG_TEMPLATES,
  SERVICE_BREAKDOWN_TEMPLATE,
];

const TEMPLATES_BY_ID: ReadonlyMap<string, VoucherTemplate> = new Map(
  VOUCHER_TEMPLATES.map((template) => [template.id, template]),
);

const RETIRED: ReadonlySet<string> = new Set(RETIRED_VOUCHER_TYPES);

/** The template for a stored `voucher_type`, or null — never throws (old forms, unknown ids). */
export function findVoucherTemplate(id: string): VoucherTemplate | null {
  return TEMPLATES_BY_ID.get(id) ?? null;
}

/**
 * The template for an id known to be one of the six. Throws on anything
 * else — call it only after {@link findVoucherTemplate} (or with a literal id).
 */
export function getVoucherTemplate(id: string): VoucherTemplate {
  const template = findVoucherTemplate(id);
  if (!template) {
    throw new Error(`Unknown voucher template: ${id}`);
  }
  return template;
}

/** True for a row saved on one of the nine forms the six replaced. */
export function isRetiredVoucherType(id: string): boolean {
  return RETIRED.has(id);
}

/* ── Damage billing additions (spec 2026-10-26 §4) ─────────────────────── */

export const WARNING_LIGHTS_FIELD_KEY = 'warningLights';
export const WARNING_LIGHTS_ON = 'ON';

/**
 * Close-rental question. "ON" needs a note (which lights) before the leg is
 * signed — enforced by the mobile sign gate; there is no photo field kind, so
 * the photo is the walk-around Dashboard shot (or a mark photo).
 */
const warningLightsField = (): VoucherField =>
  selectDetailField(WARNING_LIGHTS_FIELD_KEY, 'Warning Lights on Dashboard', ['NONE', WARNING_LIGHTS_ON], 'Which lights');

/**
 * The template as damage billing sees it: with `enabled`, a rental's Close
 * leg gains the warning-lights question (appended, so existing keys and
 * order are untouched). Off → the very same object. VOUCHER_TEMPLATES itself
 * never changes; issued PDFs are stored files and are never re-rendered.
 */
export function withDamageBillingFields(template: VoucherTemplate, enabled: boolean): VoucherTemplate {
  if (!enabled || template.category !== 'RENTAL') return template;
  return {
    ...template,
    sections: template.sections.map((s) =>
      s.key === 'close' && !s.fields.some((f) => f.key === WARNING_LIGHTS_FIELD_KEY)
        ? { ...s, fields: [...s.fields, warningLightsField()] }
        : s,
    ),
  };
}

/** Form-data key for a field value: `${sectionKey}.${fieldKey}`. */
export function voucherFieldValueKey(sectionKey: string, fieldKey: string): string {
  return `${sectionKey}.${fieldKey}`;
}
