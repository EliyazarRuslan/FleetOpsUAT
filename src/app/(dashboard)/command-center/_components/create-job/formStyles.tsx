/** Shared field styling + prop contract for the Create Job modal sections. */

export const INPUT_CLS = 'h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal';
export const LABEL_CLS = 'label-th mb-1 block';
export const TEXTAREA_CLS = 'w-full rounded-lg border border-neutral-200 px-3 py-2 text-xs focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal resize-y';
export const CARD_CLS = 'card p-5';

// Hoisted: static asterisk used to mark required form fields.
export const REQ_MARK = <span className="text-red-500" aria-hidden="true">*</span>;

/** Every section reads the flat form record and writes back one key at a time. */
export interface FormSectionProps {
  form: Record<string, string>;
  set: (key: string, val: string) => void;
}
