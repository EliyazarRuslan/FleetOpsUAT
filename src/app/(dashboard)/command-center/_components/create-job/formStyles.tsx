/** Shared field styling + prop contract for the Add job / Edit job sections. */

import { CONTROL_CLS } from '@/components/ui/form/controlStyles';
import type { JobFormMode } from '../../_lib/jobFormFields';

export const INPUT_CLS = CONTROL_CLS;
export const LABEL_CLS = 'label-th mb-1 block';
export const TEXTAREA_CLS = 'w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1 resize-y';
export const CARD_CLS = 'card p-5';

/** Every section reads the flat form record and writes back one key at a time. */
export interface FormSectionProps {
  form: Record<string, string>;
  set: (key: string, val: string) => void;
  /** 'create' (Add job, default) or 'edit' — same sections, same order. */
  mode?: JobFormMode;
  /** Input id prefix: "cj" (Add) / "ej" (Edit). */
  idPrefix?: string;
}
