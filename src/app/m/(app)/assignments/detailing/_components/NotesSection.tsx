import Textarea from '@/components/ui/textarea';
import CollapsibleSection from './CollapsibleSection';
import type { FormState, SetField } from './types';

interface NotesSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
}

export default function NotesSection({ form, set, locked }: NotesSectionProps) {
  return (
    <>
      <CollapsibleSection title="Notes">
      <Textarea
        label="Remarks"
        rows={4}
        value={form.remarks}
        onChange={(e) => set('remarks', e.target.value)}
        readOnly={locked}
        placeholder="Any additional notes…"
      />
    </CollapsibleSection>
    </>
  );
}
