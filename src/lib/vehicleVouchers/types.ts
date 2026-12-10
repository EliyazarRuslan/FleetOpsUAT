/**
 * Vehicle Voucher Forms — type contract.
 *
 * Six mobile voucher forms (short- and long-term rental open/close, vehicle
 * exchange), each in a Passenger and a Commercial variant. Templates are DATA
 * (see registry.ts): sections of typed fields plus signature slots. The
 * mobile form renderer, API validation, and the PDF generator all consume the
 * same template definition, so a voucher's single source of truth is its
 * registry entry.
 *
 * Client-safe module: pure types + constants, no DB/server imports.
 */

import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';

/* ── Template identity ─────────────────────────────────────────────────── */

export type VoucherTypeId =
  | 'rental-st-passenger'
  | 'rental-st-commercial'
  | 'rental-lt-passenger'
  | 'rental-lt-commercial'
  | 'exchange-passenger'
  | 'exchange-commercial'
  /** One-leg rental vouchers (2026-12-10 split): Open and Close are separate forms. */
  | 'rental-st-open-passenger'
  | 'rental-st-open-commercial'
  | 'rental-st-close-passenger'
  | 'rental-st-close-commercial'
  | 'rental-lt-open-passenger'
  | 'rental-lt-open-commercial'
  | 'rental-lt-close-passenger'
  | 'rental-lt-close-commercial'
  /** Service Breakdown Form — recovery fixed on site / outsourced; opened from the job only. */
  | 'service-breakdown'
  /** Pre-open readiness check (Phase 2E). Deliberately NOT in VOUCHER_TYPE_IDS /
   *  VOUCHER_TEMPLATES — it is offered only through the gated catalog accessor. */
  | 'pre-open-check';

export const VOUCHER_TYPE_IDS: readonly VoucherTypeId[] = [
  'rental-st-passenger',
  'rental-st-commercial',
  'rental-lt-passenger',
  'rental-lt-commercial',
  'exchange-passenger',
  'exchange-commercial',
  'rental-st-open-passenger',
  'rental-st-open-commercial',
  'rental-st-close-passenger',
  'rental-st-close-commercial',
  'rental-lt-open-passenger',
  'rental-lt-open-commercial',
  'rental-lt-close-passenger',
  'rental-lt-close-commercial',
  'service-breakdown',
];

/** Forms a job opens for itself — never offered in the voucher picker. */
export const JOB_ONLY_VOUCHER_TYPES: readonly VoucherTypeId[] = ['service-breakdown'];

/**
 * Ids of the nine forms these six replaced (2026-11-16). Rows saved on them
 * stay in `fc_vehicle_voucher_forms`: listed as "Old form", a signed one keeps
 * its stored PDF, a draft can no longer be continued.
 */
export const RETIRED_VOUCHER_TYPES: readonly string[] = [
  'ccr-st-rental-commercial',
  'ccr-st-rental-passenger',
  'ccr-lt-rental-commercial',
  'ccr-lt-rental-passenger',
  'swop-commercial',
  'swop-passenger',
  'spare-key-undertaking',
  'cce-checklist-van',
  'cce-checklist-passenger',
];

/** CHECKLIST = the pre-open readiness check (not in VOUCHER_TEMPLATES). */
export type VoucherCategory = 'RENTAL' | 'EXCHANGE' | 'CHECKLIST' | 'BREAKDOWN';
export type VehicleClass = 'COMMERCIAL' | 'PASSENGER';

/* ── Shared option scales (printed on every Goldbell voucher) ──────────── */

export const FUEL_LEVELS = ['E', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8', 'F'] as const;
export const EV_LEVELS = ['<40%', '>50%', '>60%', '>70%', '>80%'] as const;

/* ── Fields ────────────────────────────────────────────────────────────── */

/**
 * Field kinds map 1:1 to what the paper forms ask for:
 *  - text/textarea/date/time/number: free entry boxes
 *  - select: one printed option circled (YES/NO, OK/Damage, NA/Yes/Missing…)
 *  - selectDetail: a select PLUS the inline blank ("if No — Missing Pcs …")
 *  - fuel/ev: the printed fuel & EV level scales
 *  - qty: small count boxes (keys, cards)
 *  - checkbox: single tick (acknowledgement boxes)
 */
export type FieldKind =
  | 'text'
  | 'textarea'
  | 'date'
  | 'time'
  | 'number'
  | 'select'
  | 'selectDetail'
  | 'fuel'
  | 'ev'
  | 'qty'
  | 'checkbox';

/** Job-card values a field can auto-populate from (requirement #5). */
export type PrefillKey =
  | 'company'
  | 'vehicleNumber'
  | 'vehicleModel'
  | 'hirerName'
  | 'userName'
  | 'contactNumber'
  | 'address'
  | 'agreementNo'
  | 'jobCard'
  | 'ccrName'
  | 'dateToday'
  | 'timeNow'
  /** Service breakdown: when the SRT was dispatched / pressed Start, the odometer, the replacement, the outcome. */
  | 'dispatchDate'
  | 'dispatchTime'
  | 'arrivedTime'
  | 'currentMileage'
  | 'replacementVehicle'
  | 'replacementModel'
  | 'actionTaken'
  | 'actionDetails';

export interface VoucherField {
  /** Unique within the section. Form values key on `${sectionKey}.${fieldKey}`. */
  key: string;
  label: string;
  kind: FieldKind;
  /** Options for select/selectDetail, in printed order. */
  options?: readonly string[];
  /** Label of the inline detail blank (selectDetail), e.g. "Missing Pcs". */
  detailLabel?: string;
  /** Auto-populate source when the voucher is created from a job. */
  prefill?: PrefillKey;
  required?: boolean;
  /** Render hint: half-width on the mobile form (dates, times, numbers). */
  half?: boolean;
  /** Choices that record a problem (e.g. "Missing", "Damaged"). */
  flagged?: readonly string[];
  /** selectDetail: show the detail blank only when a flagged choice is picked. */
  detailOn?: 'flagged';
  /** The answer "All OK" fills; null = the CCR must choose (e.g. key count). */
  ok?: string | null;
  /** Shown but never edited on the phone (e.g. a link the server fills in). */
  readOnly?: true;
}

/* ── Signatures ────────────────────────────────────────────────────────── */

export interface SignatureSlot {
  /** Unique within the template (not just the section). */
  key: string;
  /** e.g. "Hirer / On behalf of the Hirer", "Checked In by (CCR)". */
  label: string;
  /** Who signs — drives the pad UI copy. */
  signer: 'CUSTOMER' | 'STAFF';
  required?: boolean;
}

/* ── Sections & templates ──────────────────────────────────────────────── */

export interface VoucherSection {
  key: string;
  title: string;
  /** Second line under the title, e.g. "Car handed to hirer". */
  subtitle?: string;
  /** Heading shown above this section to start a group of stages,
   *  e.g. "Form 1 · Customer vehicle". */
  group?: string;
  /** e.g. "OPEN RENTAL" page vs "CLOSE RENTAL" page — the PDF renders one
   *  block per section in order. */
  fields: VoucherField[];
  signatures: SignatureSlot[];
  /** Legal/acknowledgement copy printed above the signature block. */
  acknowledgement?: string;
  /** Short on-screen wording of the acknowledgement (the PDF prints the full text). */
  screenAcknowledgement?: { title: string; body: string };
  /** Vehicle condition capture for this leg (spec 2026-10-21 §4). Only
   *  surfaced when `conditionEnabled()` — see src/lib/vehicleCondition/flag.ts. */
  condition?: SectionConditionSpec;
}

export interface VoucherTemplate {
  id: VoucherTypeId;
  /** Full printed title, e.g. "Short Term Commercial Vehicle Open & Close Rental Voucher". */
  title: string;
  /** Short label, e.g. "ST Rental · Commercial" (the phone picker shows the three forms of families.ts). */
  shortTitle: string;
  category: VoucherCategory;
  vehicleClass: VehicleClass | null;
  /** How stages are signed: one after another (rental open → close) or in
   *  any order (exchange: each vehicle's check-in / check-out). */
  legs: 'sequential' | 'independent';
  /** Footer notes printed on the PDF (surcharge, parking liability). */
  footnotes: string[];
  /** Short on-screen wording of the footnotes. */
  screenFootnotes: string[];
  sections: VoucherSection[];
}

/* ── Instance data (DB row shape shared by API + UI) ───────────────────── */

export type VoucherFieldValue = string | number | boolean | null;

/** Values keyed `${sectionKey}.${fieldKey}`; selectDetail stores the detail
 *  text under `${sectionKey}.${fieldKey}.detail`. */
export type VoucherFormData = Record<string, VoucherFieldValue>;

export interface VoucherSignature {
  slotKey: string;
  /** Printed name typed next to the signature. */
  name: string;
  /** Signature image (/api/uploads/… PNG from the signature pad). */
  url: string;
  signedAt: string;
  /** Device-minted id of the signing intent — an offline replay of the same sign is a no-op. */
  clientSignatureId?: string;
  /** SHA-256 (hex) of the PNG as stored at sign time — the PDF refuses a swapped image. */
  sha256?: string;
}

export type VoucherStatus = 'DRAFT' | 'SIGNED' | 'VOID';

export interface VehicleVoucherForm {
  id: number;
  /** Display number, e.g. "VF-000042". */
  voucherNo: string;
  /** A {@link VoucherTypeId}, or a retired id on a row saved on an old form. */
  voucherType: string;
  status: VoucherStatus;
  jobId: string | null;
  vehicleNumber: string | null;
  company: string | null;
  formData: VoucherFormData;
  signatures: VoucherSignature[];
  /** Generated PDF (/api/uploads/…) — set once signed/generated. */
  pdfUrl: string | null;
  /**
   * Derived by the server, never stored: the PDF at `pdfUrl` shows every
   * signature the voucher holds (SIGNED with a PDF, or a DRAFT whose interim
   * PDF was issued for exactly its signatures). False when signatures exist and
   * the PDF is missing or behind, or nothing is signed. Absent on a payload
   * from an older server — the phone treats that as not current.
   */
  pdfCurrent?: boolean;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string | null;
  signedAt: string | null;
  /** Signed legs (sectionKey → ISO lockedAt) — their fields are read-only.
   *  Empty until the vehicle-condition migration adds the column. */
  sectionLocks?: Record<string, string>;
  /**
   * Derived by the server, never stored: the voucher's job says no replacement
   * vehicle (replacement decision None), so an exchange form leaves out its
   * replacement stages (voucherTemplateOf). Absent = the form as it is.
   */
  noReplacement?: boolean;
  /**
   * Derived by the server, never stored: the voucher's job only brings a
   * vehicle back (every visit is "Returning of Vehicle"), so an exchange form
   * leaves out its collection stages (voucherTemplateOf). Absent = the form as it is.
   */
  returnOnly?: boolean;
  /** Customer copy last emailed (ISO) and to whom — owner/staff only. */
  sentAt?: string | null;
  sentTo?: string[];
}

/** Prefix of every voucher number (`VF-000123`). */
export const VOUCHER_NO_PREFIX = 'VF-';

export function voucherNoFromId(id: number): string {
  return `${VOUCHER_NO_PREFIX}${String(id).padStart(6, '0')}`;
}

const VOUCHER_NO = /^VF-(\d{1,10})$/i;

/** The row id a voucher number ({@link voucherNoFromId}) stands for; null for anything else. */
export function voucherIdFromNo(voucherNo: unknown): number | null {
  const match = typeof voucherNo === 'string' ? VOUCHER_NO.exec(voucherNo.trim()) : null;
  const id = match ? Number(match[1]) : 0;
  return id > 0 && id <= 2_147_483_647 ? id : null;
}
