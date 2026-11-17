/**
 * What a stage starts with (2026-11-17, B and C) — pure rules, clock injected.
 *
 *  - B: when a rental's Close becomes the active stage (Open is signed), each
 *    blank Close checklist row starts with Open's answer for the same key,
 *    flagged answers and their detail text included. Only checklist rows
 *    (select / selectDetail found on both stages, never `warningLights`); never
 *    date, time, the acknowledgement, the staff name or remarks.
 *  - C: the active rental stage's blank date and time get the Singapore wall
 *    clock; an exchange stage gets them the first time the CCR edits it.
 *
 * Nothing here writes: the editor applies the result through the normal draft
 * save, so the offline queue and the sign gate see it as typed answers. Only an
 * unlocked stage is ever filled, and an answer already given is never touched.
 */

import { WARNING_LIGHTS_FIELD_KEY, voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import { sectionKeyOfField } from '@/lib/vehicleVouchers/sectionLocks';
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
  /** Injected for tests. */
  now?: () => Date;
}

const clockOf = (ctx: StageFillContext): Date => (ctx.now ? ctx.now() : new Date());

/** One line above the Close rows after a copy. */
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

/** B — Open's checklist answers for the blank rows of a rental stage that checks back in against it. */
export function carryOverPatch(template: VoucherTemplate, section: VoucherSection, data: VoucherFormData): FieldPatch {
  const baselineKey = section.condition?.baselineFrom;
  if (template.category !== 'RENTAL' || !baselineKey) return {};
  const baseline = template.sections.find((s) => s.key === baselineKey);
  if (!baseline) return {};
  const shared = section.fields.filter((f) => isChecklistRow(f) && baseline.fields.some((b) => b.key === f.key && isChecklistRow(b)));
  return Object.assign({}, ...shared.map((f) => copyRow(f, baseline.key, section.key, data))) as FieldPatch;
}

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
  const values = { ...copied, ...clockPatch(section, data, now) };
  if (Object.keys(values).length === 0) return null;
  return { sectionKey: section.key, values, copied: Object.keys(copied).length > 0 };
}

/**
 * C for an exchange (`independent`) template: an edit to a stage also stamps
 * that stage's blank date and time — the first time the CCR works on it.
 * Leaves the patch as is for a rental, a section without a clock, a locked
 * stage, or an edit of the date / time itself.
 */
export function withEditStamp(
  template: VoucherTemplate,
  locked: ReadonlySet<string>,
  data: VoucherFormData,
  patch: Readonly<FieldPatch>,
  now: Date,
): FieldPatch {
  if (template.legs !== 'independent') return { ...patch };
  const touched = new Set(Object.keys(patch).map(sectionKeyOfField));
  const stamps = template.sections
    .filter((s) => touched.has(s.key) && !locked.has(s.key))
    .filter((s) => !s.fields.some((f) => (f.kind === 'date' || f.kind === 'time') && voucherFieldValueKey(s.key, f.key) in patch))
    .map((s) => clockPatch(s, { ...data, ...patch }, now));
  return Object.assign({}, patch, ...stamps) as FieldPatch;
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

/** {@link activationFill} for the editor's context. */
export function stageFillFor(ctx: StageFillContext | undefined, data: VoucherFormData): ActivationFill | null {
  return ctx?.template ? activationFill(ctx.template, ctx.signatures, ctx.signedLegs, data, clockOf(ctx)) : null;
}

/** {@link withEditStamp} for the editor's context. */
export function stampedEdit(ctx: StageFillContext | undefined, data: VoucherFormData, patch: Readonly<FieldPatch>): FieldPatch {
  return ctx?.template ? withEditStamp(ctx.template, ctx.signedLegs, data, patch, clockOf(ctx)) : { ...patch };
}
