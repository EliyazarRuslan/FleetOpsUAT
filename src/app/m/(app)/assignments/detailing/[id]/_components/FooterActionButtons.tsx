import type { FormEvent } from 'react';
import Button from '@/components/ui/Button';

/** Shared footer controls — one component per action so each state footer
 *  composes them instead of repeating the chip markup. Markup is identical
 *  across every footer that renders the same action. */

const CHIP_CLASS = 'h-auto min-h-[44px] flex-1 whitespace-normal px-2 py-2 text-xs leading-tight';

interface MilestoneChipProps {
  busy: boolean;
  pending: boolean;
  done: boolean;
  onClick: () => void;
}

/** Delivered — the CCR handed the vehicle to the customer. */
export function DeliveredChip({ busy, pending, done, onClick }: MilestoneChipProps) {
  return (
    <Button
      type="button"
      variant="secondary"
      loading={pending}
      disabled={busy || done}
      title={done ? 'Vehicle delivered on this visit' : 'Mark the vehicle as delivered to the customer'}
      className={`chip-info ${CHIP_CLASS}`}
      onClick={onClick}
    >
      {pending ? 'Marking…' : done ? 'Delivered ✓' : 'Delivered'}
    </Button>
  );
}

/** Collected — the CCR physically collected the vehicle for this visit. */
export function CollectedChip({ busy, pending, done, onClick }: MilestoneChipProps) {
  return (
    <Button
      type="button"
      variant="secondary"
      loading={pending}
      disabled={busy || done}
      title={done ? 'Vehicle collected for this visit' : 'Mark the vehicle as collected'}
      className={`chip-info ${CHIP_CLASS}`}
      onClick={onClick}
    >
      {pending ? 'Marking…' : done ? 'Collected ✓' : 'Collected'}
    </Button>
  );
}

/** Completed Job — marks only THIS CCR's workshop scope done. */
export function CompletedChip({ busy, pending, done, onClick }: MilestoneChipProps) {
  return (
    <Button
      type="button"
      variant="secondary"
      loading={pending}
      disabled={busy || done}
      className={`chip-success ${CHIP_CLASS}`}
      onClick={onClick}
    >
      {pending ? 'Marking…' : done ? 'Completed ✓' : 'Completed Job'}
    </Button>
  );
}

function returnTitle(returned: boolean, collected: boolean): string {
  if (returned) return 'Vehicle returned on this visit';
  return collected
    ? 'Mark the vehicle as returned to the customer'
    : 'Mark the vehicle collected before returning it';
}

/** Return — the CCR handed the vehicle back. Locked until Collected (the
 *  server enforces the same order). */
export function ReturnChip({
  busy,
  pending,
  done,
  collected,
  onClick,
}: MilestoneChipProps & { collected: boolean }) {
  return (
    <Button
      type="button"
      variant="secondary"
      loading={pending}
      disabled={busy || done || !collected}
      title={returnTitle(done, collected)}
      className={`chip-info ${CHIP_CLASS}`}
      onClick={onClick}
    >
      {pending ? 'Returning…' : done ? 'Returned ✓' : 'Return'}
    </Button>
  );
}

interface SaveButtonProps {
  busy: boolean;
  saving: boolean;
  savedFlash: boolean;
  onSave: () => void;
}

/** Save — keeps mid-job edits (photos, expenses, notes) without submitting. */
export function SaveButton({ busy, saving, savedFlash, onSave }: SaveButtonProps) {
  return (
    <Button
      type="button"
      size="lg"
      variant="secondary"
      loading={saving}
      disabled={busy}
      className="flex-1"
      onClick={onSave}
    >
      {saving ? 'Saving…' : savedFlash ? 'Saved ✓' : 'Save'}
    </Button>
  );
}

interface SubmitButtonProps {
  busy: boolean;
  submitting: boolean;
  /** Any workshop pair still open — Submit stays locked until the CCE flags
   *  Ready To Return. */
  locked: boolean;
  className: string;
  onSubmit: (e: FormEvent) => void;
}

/** Submit Job — files the report and completes the visit / job. */
export function SubmitButton({ busy, submitting, locked, className, onSubmit }: SubmitButtonProps) {
  return (
    <Button
      type="submit"
      size="lg"
      loading={submitting}
      disabled={busy || locked}
      title={locked ? 'Workshop jobs still active — Submit unlocks when the CCE flags Ready To Return' : undefined}
      className={className}
      onClick={onSubmit}
    >
      {submitting ? 'Submitting…' : 'Submit Job'}
    </Button>
  );
}
