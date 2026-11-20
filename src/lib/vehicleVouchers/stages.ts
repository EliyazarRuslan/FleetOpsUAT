/**
 * Vehicle Voucher Forms — row-answer helpers shared by the mobile stage card,
 * the stage gate and (later) the PDF. Pure and client-safe.
 */

import { voucherFieldValueKey } from './registry';
import type {
  VoucherField,
  VoucherFieldValue,
  VoucherFormData,
  VoucherSection,
  VoucherTemplate,
} from './types';

/** True when `value` is one of the field's problem choices. */
export function fieldIsFlagged(field: VoucherField, value: VoucherFieldValue | undefined): boolean {
  return typeof value === 'string' && (field.flagged?.includes(value) ?? false);
}

/** The inline detail blank: always shown unless `detailOn: 'flagged'` hides it until a problem is picked. */
export function detailVisible(field: VoucherField, value: VoucherFieldValue | undefined): boolean {
  return field.kind === 'selectDetail' && (field.detailOn !== 'flagged' || fieldIsFlagged(field, value));
}

/** One definition of "answered" for the gate and the progress dots: null, undefined, '', whitespace-only and false are blank; 0 and anything else count. */
export function isAnswered(value: VoucherFieldValue | undefined): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return true;
}

const isBlank = (value: VoucherFieldValue | undefined): boolean => !isAnswered(value);

/** Required fields of a section still unanswered. */
export function requiredBlanks(section: VoucherSection, data: VoucherFormData): VoucherField[] {
  return section.fields.filter((f) => f.required && isBlank(data[voucherFieldValueKey(section.key, f.key)]));
}

/**
 * On a stage that checks a vehicle back in against an earlier stage, what that
 * earlier stage recorded — shown only when the two answers differ.
 */
export function earlierAnswer(
  template: VoucherTemplate,
  section: VoucherSection,
  field: VoucherField,
  data: VoucherFormData,
): { text: string; flagged: boolean } | null {
  const baselineKey = section.condition?.baselineFrom;
  if (!baselineKey) return null;
  const baseline = template.sections.find((s) => s.key === baselineKey);
  if (!baseline?.fields.some((f) => f.key === field.key)) return null;
  const earlier = data[voucherFieldValueKey(baseline.key, field.key)];
  const current = data[voucherFieldValueKey(section.key, field.key)];
  if (isBlank(earlier) || isBlank(current) || earlier === current) return null;
  return { text: `At open: ${String(earlier)}`, flagged: fieldIsFlagged(field, current) };
}

/** Error code of a sign refused because the stage still has required answers blank (HTTP 409). */
export const STAGE_INCOMPLETE_CODE = 'STAGE_INCOMPLETE';

const NAMED = 3;
const NOTHING_LOCKED: ReadonlySet<string> = new Set();

/** "N answers still needed in <title>: <first three labels>…", or null when none is blank. */
function blanksMessage(section: VoucherSection, data: VoucherFormData): string | null {
  const blanks = requiredBlanks(section, data);
  if (blanks.length === 0) return null;
  const names = blanks.slice(0, NAMED).map((f) => f.label).join(', ');
  const more = blanks.length > NAMED ? '…' : '';
  const noun = blanks.length === 1 ? 'answer' : 'answers';
  return `${blanks.length} ${noun} still needed in ${section.title}: ${names}${more}`;
}

/** Which section holds a stage's signature back, and why. */
export interface StageBlock {
  sectionKey: string;
  message: string;
}

/**
 * Why a stage cannot be signed yet, or null when every required answer is in.
 * Checked in order: the slot-less sections (`details` — they lock with the
 * first signature, so a blank there would stay blank on the document), then
 * the stage itself. Slot-less sections in `locked` are skipped: they can no
 * longer be changed. A flagged choice with its detail left blank passes — the
 * detail is a prompt. Readings are the condition card's gate (client) and the
 * sign transaction's (server), not this one.
 */
export function stageBlock(
  template: VoucherTemplate,
  sectionKey: string,
  data: VoucherFormData,
  locked: ReadonlySet<string> = NOTHING_LOCKED,
): StageBlock | null {
  const section = template.sections.find((s) => s.key === sectionKey);
  if (!section) return null;
  const slotless = template.sections.filter((s) => s.signatures.length === 0 && s.key !== sectionKey && !locked.has(s.key));
  for (const candidate of [...slotless, section]) {
    const message = blanksMessage(candidate, data);
    if (message) return { sectionKey: candidate.key, message };
  }
  return null;
}

/** {@link stageBlock}'s message alone. */
export function stageGate(
  template: VoucherTemplate,
  sectionKey: string,
  data: VoucherFormData,
  locked: ReadonlySet<string> = NOTHING_LOCKED,
): string | null {
  return stageBlock(template, sectionKey, data, locked)?.message ?? null;
}

/**
 * How a stage is named to the user: `<group heading in force> · <title>` when
 * the template has groups (exchange titles repeat — "Check-in" twice), else
 * the title alone. The group in force is that of the nearest section at or
 * before this one that has one.
 */
export function stageLabel(template: VoucherTemplate, section: VoucherSection): string {
  const index = template.sections.findIndex((s) => s.key === section.key);
  const group = template.sections
    .slice(0, index + 1)
    .reverse()
    .find((s) => s.group)?.group;
  return group ? `${group} · ${section.title}` : section.title;
}

/** A sign refused because the stage's condition has no odometer or no fuel / EV reading (409 STAGE_INCOMPLETE). */
export function readingsNeededMessage(stage: string): string {
  return `Readings still needed in ${stage}: odometer and fuel or EV level.`;
}

/** An issue refused because a signed stage has no readings (409 STAGE_INCOMPLETE). */
export function readingsMissingAtIssueMessage(stages: readonly string[]): string {
  return `Readings are missing for ${stages.join(' and ')} — open the voucher and complete them.`;
}
