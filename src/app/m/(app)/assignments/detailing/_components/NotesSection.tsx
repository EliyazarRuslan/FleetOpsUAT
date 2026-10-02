import Textarea from '@/components/ui/textarea';
import { isRequired, type FormRules } from '@/lib/formRules/catalog';
import CollapsibleSection from './CollapsibleSection';
import type { FieldErrors, FormState, SetField } from './types';

interface NotesSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
  /** Effective required-field rules (Settings → Required Fields). */
  rules?: FormRules;
  fieldErrors?: FieldErrors;
}

/** Action Taken (what was done on the job) + free Remarks. */
export default function NotesSection({ form, set, locked, rules, fieldErrors = {} }: NotesSectionProps) {
  return (
    <CollapsibleSection title="Notes">
      <Textarea
        label="Action Taken"
        required={isRequired(rules, 'mobile-detailing-job', 'actionTaken', true)}
        rows={3}
        value={form.actionTaken}
        error={fieldErrors.actionTaken}
        onChange={(e) => set('actionTaken', e.target.value)}
        readOnly={locked}
        placeholder="What was done on this job…"
      />
      <Textarea
        label="Remarks"
        required={isRequired(rules, 'mobile-detailing-job', 'remarks', false)}
        rows={4}
        value={form.remarks}
        error={fieldErrors.remarks}
        onChange={(e) => set('remarks', e.target.value)}
        readOnly={locked}
        placeholder="Any additional notes…"
      />
    </CollapsibleSection>
  );
}
