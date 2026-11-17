/**
 * Per-leg (per-section) locks — spec 2026-10-21 §6.4, plan Task 1.7.
 *
 * A section locks once every REQUIRED signature slot it carries is signed
 * (a section without required slots never locks on its own — it freezes with
 * the whole voucher on generate). `section_locks` stores
 * `{ [sectionKey]: isoLockedAt }`; form values key on `${section}.${field}`
 * (plus `.detail`), so a key's section is everything before its first dot.
 *
 * Client-safe: pure functions shared by the server guard and the editor.
 */
import type { VoucherFormData, VoucherSignature, VoucherTemplate } from './types';

export type SectionLocks = Record<string, string>;

export const SECTION_LOCKED_CODE = 'SECTION_LOCKED';
export const SECTION_LOCKED_MESSAGE = 'This part of the form was signed and is locked';

/** `open.mileageOut.detail` → `open`. */
export function sectionKeyOfField(key: string): string {
  const dot = key.indexOf('.');
  return dot === -1 ? key : key.slice(0, dot);
}

export function isLockedKey(key: string, locks: SectionLocks): boolean {
  return Object.hasOwn(locks, sectionKeyOfField(key));
}

/** Sections that carry ≥1 required slot and have all of them signed. */
export function completedSignatureSections(
  template: VoucherTemplate,
  signatures: readonly VoucherSignature[],
): string[] {
  const signed = new Set(signatures.map((s) => s.slotKey));
  return template.sections
    .filter((section) => {
      const required = section.signatures.filter((slot) => slot.required);
      return required.length > 0 && required.every((slot) => signed.has(slot.key));
    })
    .map((section) => section.key);
}

/** Sections that carry ≥1 required slot not all signed yet, in template order. */
export function pendingSignatureSections(
  template: VoucherTemplate,
  signatures: readonly VoucherSignature[],
): string[] {
  const completed = new Set(completedSignatureSections(template, signatures));
  return template.sections
    .filter((section) => section.signatures.some((slot) => slot.required) && !completed.has(section.key))
    .map((section) => section.key);
}

/**
 * Every locked section for a set of signatures: the completed signing stages
 * plus, once any stage is complete, the slot-less sections (`details`) — the
 * details freeze together with the first signed stage.
 */
export function lockedSectionsFor(
  template: VoucherTemplate,
  signatures: readonly VoucherSignature[],
): string[] {
  const completed = completedSignatureSections(template, signatures);
  if (completed.length === 0) return completed;
  const slotless = template.sections.filter((s) => s.signatures.length === 0).map((s) => s.key);
  return [...completed, ...slotless];
}

/** The section a signature slot belongs to, or null for an unknown slot. */
export function sectionOfSlot(template: VoucherTemplate, slotKey: string): string | null {
  return template.sections.find((s) => s.signatures.some((slot) => slot.key === slotKey))?.key ?? null;
}

/** Blank-equivalent values compare equal: absent, null and ''. */
function same(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => (v === undefined || v === '' ? null : v);
  return norm(a) === norm(b);
}

/**
 * Locked sections whose values the incoming payload would change. Keys the
 * payload leaves out are NOT changes (the client strips locked keys and the
 * server keeps the stored ones), and unchanged keys are fine, so a full-form
 * PATCH from an older client still saves.
 */
export function lockedSectionChanges(
  stored: VoucherFormData,
  incoming: VoucherFormData,
  locks: SectionLocks,
): string[] {
  const changed = new Set<string>();
  for (const [key, value] of Object.entries(incoming)) {
    if (isLockedKey(key, locks) && !same(value, stored[key])) changed.add(sectionKeyOfField(key));
  }
  return [...changed].sort();
}

/** Incoming values for unlocked keys + the stored values of locked sections. */
export function mergeLockedValues(
  stored: VoucherFormData,
  incoming: VoucherFormData,
  locks: SectionLocks,
): VoucherFormData {
  const unlocked = Object.entries(incoming).filter(([key]) => !isLockedKey(key, locks));
  const locked = Object.entries(stored).filter(([key]) => isLockedKey(key, locks));
  return Object.fromEntries([...unlocked, ...locked]);
}

/** The autosave payload: locked sections' keys removed (the server keeps them). */
export function stripLockedKeys(data: VoucherFormData, locks: SectionLocks | undefined): VoucherFormData {
  if (!locks || Object.keys(locks).length === 0) return data;
  return Object.fromEntries(Object.entries(data).filter(([key]) => !isLockedKey(key, locks)));
}
