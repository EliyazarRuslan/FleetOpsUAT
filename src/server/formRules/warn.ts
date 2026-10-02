import { missingRequired, type FormKey } from '@/lib/formRules/catalog';
import { loadEffectiveFormRules } from './store';

/**
 * Log (never block) when a submission arrives with a required field blank.
 * The phone is the enforcer; the server stays lenient so an offline-queued
 * submission captured before a rule changed is never stranded. Fire-and-forget.
 */
export function warnBlankRequired(formKey: FormKey, values: Record<string, unknown>, ref: string): void {
  void loadEffectiveFormRules()
    .then((rules) => {
      const missing = missingRequired(rules, formKey, values);
      if (missing.length > 0) console.warn(`[form-rules] ${formKey} ${ref}: required field(s) blank — ${missing.join(', ')}`);
    })
    .catch((err) => console.error('[form-rules] rule check failed:', err));
}
