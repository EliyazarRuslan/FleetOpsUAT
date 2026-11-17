/**
 * Vehicle Voucher Forms — read old stored answers in the current shape
 * (2026-11-17, D and G). One place, applied where a voucher's form data is
 * loaded into the phone editor and where the PDF reads it; nothing is
 * rewritten in the database, and an already-issued PDF is a stored file.
 *
 *  - D: a rental stage's two old boxes (`exteriorRemarks`, `interiorRemarks`)
 *    show as `remarks`, joined ("Exterior: … / Interior: …", blanks skipped),
 *    while that stage has no `remarks` key yet. An existing `remarks` — even
 *    one the CCR cleared — wins. The old keys stay, so nothing typed is lost.
 *  - G: exchange `cashcard` Y / N → Yes / No; long-term sensors `fsens` /
 *    `rsens` Yes → OK, No → Not fitted.
 *
 * Pure and client-safe; never mutates its input, and returns the very same
 * object when nothing is old (stable for React).
 */

import type { VoucherFieldValue, VoucherFormData } from './types';

const OLD_REMARKS = [
  ['exteriorRemarks', 'Exterior'],
  ['interiorRemarks', 'Interior'],
] as const;

/** Old option → current option, per field key. */
const OLD_VALUES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  cashcard: { Y: 'Yes', N: 'No' },
  fsens: { Yes: 'OK', No: 'Not fitted' },
  rsens: { Yes: 'OK', No: 'Not fitted' },
};

/** `open.fsens` → ['open', 'fsens']; a `.detail` key or anything else → null. */
function splitKey(key: string): readonly [string, string] | null {
  const parts = key.split('.');
  return parts.length === 2 ? [parts[0], parts[1]] : null;
}

const filled = (value: VoucherFieldValue | undefined): value is string =>
  typeof value === 'string' && value.trim() !== '';

/** The current value of one old select answer, or undefined when it is not old. */
function currentOption(field: string, value: VoucherFieldValue): string | undefined {
  if (typeof value !== 'string' || !Object.hasOwn(OLD_VALUES, field)) return undefined;
  const map = OLD_VALUES[field];
  return Object.hasOwn(map, value) ? map[value] : undefined;
}

/** `remarks` for every stage that has old remarks boxes but no `remarks` key. */
function joinedRemarks(data: VoucherFormData): Record<string, string> {
  const stages = new Set(
    Object.keys(data)
      .map(splitKey)
      .filter((k): k is readonly [string, string] => k !== null && OLD_REMARKS.some(([old]) => old === k[1]))
      .map(([stage]) => stage),
  );
  const out: Record<string, string> = {};
  for (const stage of stages) {
    if (data[`${stage}.remarks`] !== undefined && data[`${stage}.remarks`] !== null) continue;
    const parts = OLD_REMARKS.flatMap(([old, label]) => {
      const text = data[`${stage}.${old}`];
      return filled(text) ? [`${label}: ${text.trim()}`] : [];
    });
    if (parts.length > 0) out[`${stage}.remarks`] = parts.join(' / ');
  }
  return out;
}

/** Old select answers mapped to their current option. */
function currentOptions(data: VoucherFormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    const field = splitKey(key)?.[1];
    const current = field === undefined ? undefined : currentOption(field, value);
    if (current !== undefined) out[key] = current;
  }
  return out;
}

export function normalizeVoucherFormData(data: VoucherFormData): VoucherFormData {
  const patch = { ...joinedRemarks(data), ...currentOptions(data) };
  return Object.keys(patch).length === 0 ? data : { ...data, ...patch };
}
