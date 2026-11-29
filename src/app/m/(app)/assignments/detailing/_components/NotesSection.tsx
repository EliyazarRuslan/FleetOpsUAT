import Textarea from '@/components/ui/textarea';
import { isRequired, type FormRules } from '@/lib/formRules/catalog';
import DetailingFormSection from './DetailingFormSection';
import type { SectionView } from '../_lib/sectionStatus';
import type { FieldErrors, FormState, SetField } from './types';

interface NotesSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
  /** Effective required-field rules (Settings → Required Fields). */
  rules?: FormRules;
  fieldErrors?: FieldErrors;
  /** Open state / status / summary from the page (absent = standalone, open). */
  view?: SectionView;
  /** Recovery work asks what was done on site; a detailing visit does not. */
  showActionTaken?: boolean;
}

/** Free Remarks, plus Action Taken (what was done on site) on recovery work. */
export default function NotesSection({ form, set, locked, rules, fieldErrors = {}, view, showActionTaken = true }: NotesSectionProps) {
  return (
    <DetailingFormSection id="notes" view={view}>
      <div className="flex flex-col gap-4">
      {showActionTaken && <Textarea
        label="Action taken"
        required={isRequired(rules, 'mobile-detailing-job', 'actionTaken', true)}
        rows={3}
        value={form.actionTaken}
        error={fieldErrors.actionTaken}
        aria-invalid={fieldErrors.actionTaken ? true : undefined}
        onChange={(e) => set('actionTaken', e.target.value)}
        readOnly={locked}
        placeholder="What was done on this job…"
      />}
      <Textarea
        label="Remarks"
        required={isRequired(rules, 'mobile-detailing-job', 'remarks', false)}
        rows={4}
        value={form.remarks}
        error={fieldErrors.remarks}
        aria-invalid={fieldErrors.remarks ? true : undefined}
        onChange={(e) => set('remarks', e.target.value)}
        readOnly={locked}
        placeholder="Any additional notes…"
      />
      </div>
    </DetailingFormSection>
  );
}
