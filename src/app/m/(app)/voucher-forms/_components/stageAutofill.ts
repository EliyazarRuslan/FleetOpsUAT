/**
 * What a stage starts with (2026-11-17, B and C) — pure rules, clock injected.
 *
 *  - B: when a rental's Close becomes the active stage (Open is signed), each
 *    blank Close checklist row starts with Open's answer for the same key,
 *    flagged answers and their detail text included. Only checklist rows
 *    (select / selectDetail found on both stages, never `warningLights`); never
 *    date, time, the acknowledgement, the staff name or remarks.
 *  - C: a rental's first stage (Open, active from creation) gets the Singapore
 *    wall clock in its blank date and time when it becomes active. Every later
 *    rental stage (Close) and every exchange stage gets them the first time the
 *    CCR edits it (the acknowledgement included) — never on activation, so a
 *    return is dated when the car comes back, not when Open was signed. The
 *    automatic copy of Open's answers is not an edit and stamps nothing.
 *
 *  - §11: a stage's staff name ("Checked out by") belongs to the CCR doing
 *    that stage. Every stage is prefilled with the CCR who started the
 *    voucher, so when a different CCR edits a stage its staff name — still
 *    blank or still the starter's — becomes theirs. A typed name is kept.
 *
 * Nothing here writes: the editor applies the result through the normal draft
 * save, so the offline queue and the sign gate see it as typed answers. Only an
 * unlocked stage is ever filled, and an answer already given is never touched.
 */

import { WARNING_LIGHTS_FIELD_KEY, voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import { sectionKeyOfField } from '@/lib/vehicleVouchers/sectionLocks';
import { OPEN_VOUCHER_FIELD_KEY, rentalLegOf } from '@/lib/vehicleVouchers/rentalLegs';
import { isAnswered } from '@/lib/vehicleVouchers/stages';
import type {
  VoucherField,
  VoucherFieldValue,
  VoucherFormData,
  VoucherSection,
  VoucherSignature,
  VoucherTemplate,
} from '@/lib/vehicleVouchers/types';
import { clockPatch, detailKeyOf } from './formHelpers';
import { activeSectionKey } from './voucherLegs';

/**
 * What the editor knows about the voucher's stages, for the fills below.
 * Without it (or without a template) nothing is filled.
 */
export interface StageFillContext {
  template: VoucherTemplate | null;
  /** Signatures including those still syncing — the same the page stages with. */
  signatures: readonly VoucherSignature[];
  /** Signed legs (server locks + completed stages): never written to. */
  signedLegs: ReadonlySet<string>;
  /** Who is editing, and who started the voucher (§11). Absent = staff names are left alone. */
  staff?: StageStaff;
  /** Injected for tests. */
  now?: () => Date;
}

export interface StageStaff {
  /** The signed-in CCR's name. */
  me: string;
  /** `createdByName` — the name every stage's staff field was prefilled with. */
  startedBy: string | null;
}

const clockOf = (ctx: StageFillContext): Date => (ctx.now ? ctx.now() : new Date());

/** One line above Close while it is the active stage of a rental whose Open is signed. */
export const COPIED_FROM_OPEN_NOTE = 'Copied from Open rental — change anything that is different.';

export type FieldPatch = Record<string, VoucherFieldValue>;

const isChecklistRow = (field: VoucherField): boolean =>
  (field.kind === 'select' || field.kind === 'selectDetail') && field.key !== WARNING_LIGHTS_FIELD_KEY;

/** The row's answer, and its detail when the row has one, from `from` onto blank `to` keys. */
function copyRow(field: VoucherField, from: string, to: string, data: VoucherFormData): FieldPatch {
  const source = data[voucherFieldValueKey(from, field.key)];
  const target = voucherFieldValueKey(to, field.key);
  if (!isAnswered(source) || isAnswered(data[target])) return {};
  const detail = data[detailKeyOf(from, field.key)];
  const copyDetail = field.kind === 'selectDetail' && isAnswered(detail) && !isAnswered(data[detailKeyOf(to, field.key)]);
  return copyDetail ? { [target]: source, [detailKeyOf(to, field.key)]: detail } : { [target]: source };
}

/** The checklist rows `to` shares with `from`, each carried onto blank `to` keys from `from`'s answers. */
export function carryRowsBetween(from: VoucherSection, to: VoucherSection, data: VoucherFormData): FieldPatch {
  const shared = to.fields.filter((f) => isChecklistRow(f) && from.fields.some((b) => b.key === f.key && isChecklistRow(b)));
  return Object.assign({}, ...shared.map((f) => copyRow(f, from.key, to.key, data))) as FieldPatch;
}

/** B — Open's checklist answers for the blank rows of a rental stage that checks back in against it. */
export function carryOverPatch(template: VoucherTemplate, section: VoucherSection, data: VoucherFormData): FieldPatch {
  const baselineKey = section.condition?.baselineFrom;
  if (template.category !== 'RENTAL' || !baselineKey) return {};
  const baseline = template.sections.find((s) => s.key === baselineKey);
  return baseline ? carryRowsBetween(baseline, section, data) : {};
}

/** A rental's first signing stage — the one stamped when it becomes active (Open). */
const isFirstStage = (template: VoucherTemplate, section: VoucherSection): boolean =>
  template.legs === 'sequential' && activeSectionKey(template, []) === section.key;

/** Whether an edit to this stage stamps its blank date and time: any exchange stage, a rental stage after the first. */
const stampsOnEdit = (template: VoucherTemplate, section: VoucherSection): boolean =>
  template.legs === 'independent' || !isFirstStage(template, section);

export interface ActivationFill {
  sectionKey: string;
  values: FieldPatch;
  /** True when at least one Open answer was copied (the editor shows the note). */
  copied: boolean;
}

/**
 * B + C for a rental (`sequential`) template: what its active stage starts
 * with, or null when there is nothing to fill (or no stage is active, the
 * stage is locked, or the template is an exchange).
 */
export function activationFill(
  template: VoucherTemplate,
  signatures: readonly VoucherSignature[],
  locked: ReadonlySet<string>,
  data: VoucherFormData,
  now: Date,
): ActivationFill | null {
  const sectionKey = activeSectionKey(template, [...signatures]);
  const section = template.sections.find((s) => s.key === sectionKey);
  if (!section || locked.has(section.key)) return null;
  const copied = carryOverPatch(template, section, data);
  const values = isFirstStage(template, section) ? { ...copied, ...clockPatch(section, data, now) } : copied;
  if (Object.keys(values).length === 0) return null;
  return { sectionKey: section.key, values, copied: Object.keys(copied).length > 0 };
}

/**
 * C for an exchange stage or a rental stage after Open: an edit to the stage
 * also stamps its blank date and time — the first time the CCR works on it.
 * Leaves the patch as is for Open (stamped at creation), a section without a
 * clock, a locked stage, or an edit of the date / time itself.
 */
export function withEditStamp(
  template: VoucherTemplate,
  locked: ReadonlySet<string>,
  data: VoucherFormData,
  patch: Readonly<FieldPatch>,
  now: Date,
): FieldPatch {
  const touched = new Set(Object.keys(patch).map(sectionKeyOfField));
  const stamps = template.sections
    .filter((s) => touched.has(s.key) && !locked.has(s.key) && s.signatures.length > 0 && stampsOnEdit(template, s))
    .filter((s) => !s.fields.some((f) => (f.kind === 'date' || f.kind === 'time') && voucherFieldValueKey(s.key, f.key) in patch))
    .map((s) => clockPatch(s, { ...data, ...patch }, now));
  return Object.assign({}, patch, ...stamps) as FieldPatch;
}

const text = (value: VoucherFieldValue | undefined): string => (typeof value === 'string' ? value.trim() : '');

/** The staff-name keys of a stage that should now read `me`: blank or still the starter's, and not being typed. */
function staffKeysToTake(section: VoucherSection, data: VoucherFormData, patch: Readonly<FieldPatch>, staff: StageStaff): string[] {
  const me = staff.me.trim();
  const starter = (staff.startedBy ?? '').trim();
  return section.fields
    .filter((f) => f.prefill === 'ccrName')
    .map((f) => voucherFieldValueKey(section.key, f.key))
    .filter((key) => !(key in patch))
    .filter((key) => {
      const current = text(data[key]);
      return current !== me && (current === '' || current === starter);
    });
}

/**
 * §11 for an edit: each touched, unsigned signing stage's staff name becomes
 * the editing CCR's when it is blank or still the name of the CCR who started
 * the voucher. Never a signed stage, a stage the edit does not touch, a name
 * someone typed, or the staff field being edited itself.
 */
export function withStageStaff(
  template: VoucherTemplate,
  locked: ReadonlySet<string>,
  data: VoucherFormData,
  patch: Readonly<FieldPatch>,
  staff: StageStaff | undefined,
): FieldPatch {
  const me = staff?.me.trim() ?? '';
  if (!staff || !me) return { ...patch };
  const touched = new Set(Object.keys(patch).map(sectionKeyOfField));
  const keys = template.sections
    .filter((s) => touched.has(s.key) && !locked.has(s.key) && s.signatures.length > 0)
    .flatMap((s) => staffKeysToTake(s, data, patch, staff));
  return Object.assign({}, patch, ...keys.map((key) => ({ [key]: me }))) as FieldPatch;
}

/**
 * The rental stage an automatic fill may write to right now — the active,
 * unsigned one while the draft is `editable` — or null. Its change is the
 * moment the editor applies {@link stageFillFor}.
 */
export function fillableStage(ctx: StageFillContext | undefined, editable: boolean): string | null {
  if (!ctx?.template || !editable) return null;
  const key = activeSectionKey(ctx.template, [...ctx.signatures]);
  return key !== null && !ctx.signedLegs.has(key) ? key : null;
}

/** A one-leg Close copied Open's answers at creation only when it follows an Open voucher (its VF number is on it). */
function followsOpenVoucher(template: VoucherTemplate, data: VoucherFormData | undefined): boolean {
  if (rentalLegOf(template.id) !== 'close') return true;
  const link = data?.[voucherFieldValueKey('details', OPEN_VOUCHER_FIELD_KEY)];
  return typeof link === 'string' && link.startsWith('VF-');
}

/**
 * The stage that shows {@link COPIED_FROM_OPEN_NOTE}: the active, unsigned
 * rental stage that checks back in against an earlier one (Close, once Open is
 * signed) — on every visit, not only the one that made the copy. A one-leg
 * Close shows it only when it follows an open voucher (`data` holds the link).
 */
export function copyNoteStage(ctx: StageFillContext | undefined, editable: boolean, data?: VoucherFormData): string | null {
  const key = fillableStage(ctx, editable);
  const template = ctx?.template;
  const section = key ? template?.sections.find((s) => s.key === key) : undefined;
  if (!template || !section || template.category !== 'RENTAL' || !section.condition?.baselineFrom) return null;
  return followsOpenVoucher(template, data) ? section.key : null;
}

/** {@link activationFill} for the editor's context. */
export function stageFillFor(ctx: StageFillContext | undefined, data: VoucherFormData): ActivationFill | null {
  return ctx?.template ? activationFill(ctx.template, ctx.signatures, ctx.signedLegs, data, clockOf(ctx)) : null;
}

/** {@link withEditStamp} and {@link withStageStaff} for the editor's context. */
export function stampedEdit(ctx: StageFillContext | undefined, data: VoucherFormData, patch: Readonly<FieldPatch>): FieldPatch {
  if (!ctx?.template) return { ...patch };
  const stamped = withEditStamp(ctx.template, ctx.signedLegs, data, patch, clockOf(ctx));
  // The stamp adds only the stage's own date / time, so the touched stages are unchanged.
  return withStageStaff(ctx.template, ctx.signedLegs, data, stamped, ctx.staff);
}
