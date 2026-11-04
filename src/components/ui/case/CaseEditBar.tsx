'use client';

import Button from '@/components/ui/Button';
import type { CaseEditApi } from './useCaseEdit';

function barLabel(edit: CaseEditApi): string {
  const { changeCount } = edit;
  if (edit.saving) return 'Saving…';
  if (edit.error) return edit.error;
  if (changeCount === 0) return 'No changes yet';
  return `${changeCount} unsaved change${changeCount === 1 ? '' : 's'}`;
}

/**
 * Save / Cancel bar for a case section in edit mode. Cancel stays available
 * while clean so the user can always leave edit mode.
 */
export default function CaseEditBar({ edit, sectionTitle }: { edit: CaseEditApi; sectionTitle: string }) {
  const failed = Boolean(edit.error) && !edit.saving;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-3 py-2">
      <span
        role={failed ? 'alert' : 'status'}
        aria-live="polite"
        className={`mr-auto text-xs font-semibold ${failed ? 'text-[var(--status-danger-fg)]' : 'text-neutral-600'}`}
      >
        {barLabel(edit)}
      </span>
      <Button variant="command" size="sm" onClick={edit.cancel} disabled={edit.saving} aria-label={`Cancel editing ${sectionTitle}`}>
        Cancel
      </Button>
      <Button size="sm" onClick={() => void edit.save()} loading={edit.saving} disabled={edit.saving || edit.changeCount === 0} aria-label={`Save ${sectionTitle}`}>
        Save
      </Button>
    </div>
  );
}
