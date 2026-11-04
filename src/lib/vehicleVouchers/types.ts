/**
 * Vehicle Voucher Forms — type contract.
 *
 * Digitizes the 9 Goldbell paper vouchers (rental open/close, vehicle
 * exchange/SWOP, spare-key undertaking, CCE final checklists). Templates are
 * DATA (see registry.ts): sections of typed fields plus signature slots. The
 * mobile form renderer, API validation, and the PDF generator all consume the
 * same template definition, so a voucher's single source of truth is its
 * registry entry.
 *
 * Client-safe module: pure types + constants, no DB/server imports.
 */

import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';

/* ── Template identity ─────────────────────────────────────────────────── */

export type VoucherTypeId =
  | 'ccr-st-rental-commercial'
  | 'ccr-st-rental-passenger'
  | 'ccr-lt-rental-commercial'
  | 'ccr-lt-rental-passenger'
  | 'swop-commercial'
  | 'swop-passenger'
  | 'spare-key-undertaking'
  | 'cce-checklist-van'
  | 'cce-checklist-passenger'
  /** Pre-open readiness check (Phase 2E). Deliberately NOT in VOUCHER_TYPE_IDS /
   *  VOUCHER_TEMPLATES — it is offered only through the gated catalog accessor. */
  | 'pre-open-check';

export const VOUCHER_TYPE_IDS: readonly VoucherTypeId[] = [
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

export type VoucherCategory = 'RENTAL' | 'EXCHANGE' | 'CHECKLIST' | 'UNDERTAKING';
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
  | 'contactNumber'
  | 'address'
  | 'agreementNo'
  | 'jobCard'
  | 'ccrName'
  | 'dateToday'
  | 'timeNow';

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
  /** e.g. "OPEN RENTAL" page vs "CLOSE RENTAL" page — the PDF renders one
   *  block per section in order. */
  fields: VoucherField[];
  signatures: SignatureSlot[];
  /** Legal/acknowledgement copy printed above the signature block. */
  acknowledgement?: string;
  /** Vehicle condition capture for this leg (spec 2026-10-21 §4). Only
   *  surfaced when `conditionEnabled()` — see src/lib/vehicleCondition/flag.ts. */
  condition?: SectionConditionSpec;
}

export interface VoucherTemplate {
  id: VoucherTypeId;
  /** Full printed title, e.g. "Short Term Commercial Vehicle Open & Close Rental Voucher". */
  title: string;
  /** Card label on the picker, e.g. "ST Rental — Commercial". */
  shortTitle: string;
  category: VoucherCategory;
  vehicleClass: VehicleClass | null;
  /** Footer notes printed on the paper form (surcharge, parking liability). */
  footnotes: string[];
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
  voucherType: VoucherTypeId;
  status: VoucherStatus;
  jobId: string | null;
  vehicleNumber: string | null;
  company: string | null;
  formData: VoucherFormData;
  signatures: VoucherSignature[];
  /** Generated PDF (/api/uploads/…) — set once signed/generated. */
  pdfUrl: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string | null;
  signedAt: string | null;
  /** Signed legs (sectionKey → ISO lockedAt) — their fields are read-only.
   *  Empty until the vehicle-condition migration adds the column. */
  sectionLocks?: Record<string, string>;
  /** Customer copy last emailed (ISO) and to whom — owner/staff only. */
  sentAt?: string | null;
  sentTo?: string[];
}

export function voucherNoFromId(id: number): string {
  return `VF-${String(id).padStart(6, '0')}`;
}
