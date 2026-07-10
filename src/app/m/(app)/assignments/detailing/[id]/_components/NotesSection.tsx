import Textarea from '@/components/ui/textarea';
import SectionHeader from './SectionHeader';
import type { FormState, SetField } from './types';

interface NotesSectionProps {
  form: FormState;
  set: SetField;
  isCompleted: boolean;
}

export default function NotesSection({ form, set, isCompleted }: NotesSectionProps) {
  return (
    <>
      <SectionHeader title="Notes" />
      <Textarea
        label="Remarks"
        rows={4}
        value={form.remarks}
        onChange={(e) => set('remarks', e.target.value)}
        readOnly={isCompleted}
        placeholder="Any additional notes…"
      />
    </>
  );
}
