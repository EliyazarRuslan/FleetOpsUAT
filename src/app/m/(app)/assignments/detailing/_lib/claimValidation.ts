import type { FormState } from '../_components/types';

/** Submit-time message when No. of Detail is above 1 without a reason. */
export const DETAIL_REASON_MESSAGE =
  'Tell the approver what the extra details were (No. of Detail is above 1).';

/** More than one detail filed, but the CCR never said what the extras were.
 *  The form asks for the reason as the count changes; this is the backstop
 *  for a draft restored from before the rule, or a cleared reason. */
export function detailReasonMissing(form: Pick<FormState, 'numberOfDetail' | 'detailReason'>): boolean {
  const count = parseInt(form.numberOfDetail, 10) || 1;
  return count > 1 && !form.detailReason.trim();
}
