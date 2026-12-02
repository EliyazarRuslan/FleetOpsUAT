import MobileButton from '@/components/mobile/kit/MobileButton';

/** Secondary milestone chips for the visit action bar — one component per
 *  action so the bar composes them instead of repeating the chip markup.
 *  Phone v2: flat secondary buttons, at least 48px, wrapping labels. */

interface MilestoneChipProps {
  busy: boolean;
  pending: boolean;
  done: boolean;
  /** Not yet: a voucher stage is unsigned (the bar shows why beneath the chips). */
  blocked?: boolean;
  onClick: () => void;
}

/** Delivered — the CCR handed the vehicle to the customer. */
export function DeliveredChip({ busy, pending, done, blocked = false, onClick }: MilestoneChipProps) {
  return (
    <MobileButton
      variant="secondary"
      size="chip"
      loading={pending}
      disabled={busy || done || blocked}
      title={done ? 'Vehicle delivered on this visit' : 'Mark the vehicle as delivered to the customer'}
      className="flex-1"
      onClick={onClick}
    >
      {pending ? 'Marking…' : done ? 'Delivered ✓' : 'Delivered'}
    </MobileButton>
  );
}

/** Collected — the CCR physically collected the vehicle for this visit. */
export function CollectedChip({ busy, pending, done, blocked = false, onClick }: MilestoneChipProps) {
  return (
    <MobileButton
      variant="secondary"
      size="chip"
      loading={pending}
      disabled={busy || done || blocked}
      title={done ? 'Vehicle collected for this visit' : 'Mark the vehicle as collected'}
      className="flex-1"
      onClick={onClick}
    >
      {pending ? 'Marking…' : done ? 'Collected ✓' : 'Collected'}
    </MobileButton>
  );
}

/** Completed Job — marks only THIS CCR's workshop scope done. */
export function CompletedChip({ busy, pending, done, blocked = false, onClick }: MilestoneChipProps) {
  return (
    <MobileButton
      variant="secondary"
      size="chip"
      loading={pending}
      disabled={busy || done || blocked}
      className="flex-1"
      onClick={onClick}
    >
      {pending ? 'Marking…' : done ? 'Completed ✓' : 'Completed Job'}
    </MobileButton>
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
  blocked = false,
  onClick,
}: MilestoneChipProps & { collected: boolean }) {
  return (
    <MobileButton
      variant="secondary"
      size="chip"
      loading={pending}
      disabled={busy || done || !collected || blocked}
      title={returnTitle(done, collected)}
      className="flex-1"
      onClick={onClick}
    >
      {pending ? 'Returning…' : done ? 'Returned ✓' : 'Return'}
    </MobileButton>
  );
}

/** Submit Job as a secondary chip — Ready To Return keeps it reachable
 *  while Collected / Return lead. */
export function SubmitChip({ busy, pending, blocked = false, onClick }: Omit<MilestoneChipProps, 'done'>) {
  return (
    <MobileButton
      variant="secondary"
      size="chip"
      loading={pending}
      disabled={busy || blocked}
      className="flex-1"
      onClick={onClick}
    >
      {pending ? 'Submitting…' : 'Submit Job'}
    </MobileButton>
  );
}

/** Start Job as a chip — an undeparted Early Job leads with Depart, but
 *  Start without Depart stays allowed (the server holds the $25). */
export function StartChip({ busy, pending, blocked, onClick }: Omit<MilestoneChipProps, 'done'> & { blocked: boolean }) {
  return (
    <MobileButton
      variant="secondary"
      size="chip"
      loading={pending}
      disabled={busy || blocked}
      className="flex-1"
      onClick={onClick}
    >
      {pending ? 'Starting…' : 'Start Job'}
    </MobileButton>
  );
}

/** Depart as a chip — optional on a job that is not a scheduled Early Job. */
export function DepartChip({ busy, pending, blocked, onClick }: Omit<MilestoneChipProps, 'done'> & { blocked: boolean }) {
  return (
    <MobileButton
      variant="secondary"
      size="chip"
      loading={pending}
      disabled={busy || blocked}
      className="flex-1"
      onClick={onClick}
    >
      {pending ? 'Saving Depart…' : 'Depart'}
    </MobileButton>
  );
}
