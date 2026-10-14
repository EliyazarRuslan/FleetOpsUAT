import Button from '@/components/ui/Button';

/** Secondary milestone chips for the visit action bar — one component per
 *  action so the bar composes them instead of repeating the chip markup. */

const CHIP_CLASS = 'h-auto min-h-12 flex-1 whitespace-normal px-2 py-2 text-mobile-support leading-tight';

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

/** Submit Job as a secondary chip — Ready To Return keeps it reachable
 *  while Collected / Return lead. */
export function SubmitChip({ busy, pending, onClick }: Omit<MilestoneChipProps, 'done'>) {
  return (
    <Button
      type="button"
      variant="secondary"
      loading={pending}
      disabled={busy}
      className={`chip-info ${CHIP_CLASS}`}
      onClick={onClick}
    >
      {pending ? 'Submitting…' : 'Submit Job'}
    </Button>
  );
}

/** Start Job as a chip — an undeparted Early Job leads with Depart, but
 *  Start without Depart stays allowed (the server holds the $25). */
export function StartChip({ busy, pending, blocked, onClick }: Omit<MilestoneChipProps, 'done'> & { blocked: boolean }) {
  return (
    <Button
      type="button"
      variant="secondary"
      loading={pending}
      disabled={busy || blocked}
      className={`chip-info ${CHIP_CLASS}`}
      onClick={onClick}
    >
      {pending ? 'Starting…' : 'Start Job'}
    </Button>
  );
}

/** Depart as a chip — optional on a job that is not a scheduled Early Job. */
export function DepartChip({ busy, pending, blocked, onClick }: Omit<MilestoneChipProps, 'done'> & { blocked: boolean }) {
  return (
    <Button
      type="button"
      variant="secondary"
      loading={pending}
      disabled={busy || blocked}
      className={`chip-info ${CHIP_CLASS}`}
      onClick={onClick}
    >
      {pending ? 'Saving Depart…' : 'Depart'}
    </Button>
  );
}
