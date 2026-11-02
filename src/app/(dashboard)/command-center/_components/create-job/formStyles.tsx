/** Shared field styling + prop contract for the Create Job modal sections. */

export const INPUT_CLS = 'h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus:border-ink focus:outline-none';
export const LABEL_CLS = 'label-th mb-1 block';
export const TEXTAREA_CLS = 'w-full rounded-lg border border-neutral-200 px-3 py-2 text-xs focus:border-ink focus:outline-none resize-y';
export const CARD_CLS = 'card p-5';

// Hoisted: static asterisk used to mark required form fields.
export const REQ_MARK = <span className="text-[var(--status-danger-fg)]" aria-hidden="true">*</span>;

/** Every section reads the flat form record and writes back one key at a time. */
export interface FormSectionProps {
  form: Record<string, string>;
  set: (key: string, val: string) => void;
}
