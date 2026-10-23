import type { ReactNode } from 'react';
import Button from '@/components/ui/Button';
import { ClipboardIcon, TicketIcon, TruckIcon, UserIcon } from './icons';

interface RecoveryActionsProps {
  onDispatchTow: () => void;
  onIssueVoucher: () => void;
  onAssignSrt: () => void;
  /** Opens the Recoveries Form (source detailing job) — claims / trip
   *  allowance / the SRT incentive live there. Absent = no source job. */
  onOpenForm?: () => void;
  /** Accident report entry (ACCIDENT recoveries, flag on). */
  accident?: ReactNode;
}

function Action({ label, hint, icon, onClick, primary = false }: { label: string; hint: string; icon: ReactNode; onClick: () => void; primary?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <Button variant={primary ? 'primary' : 'command'} size="lg" className="w-full" onClick={onClick} icon={icon}>
        {label}
      </Button>
      <p className="px-1 text-mobile-support text-neutral-600">{hint}</p>
    </div>
  );
}

/**
 * Case actions, each with what it does. Permission checks stay on the
 * server — a role that may not use one is told when it tries.
 */
export default function RecoveryActions({ onDispatchTow, onIssueVoucher, onAssignSrt, onOpenForm, accident }: RecoveryActionsProps) {
  return (
    <section aria-label="Actions" className="flex flex-col gap-3">
      <h2 className="m-0 px-1 text-mobile-label font-semibold uppercase tracking-label text-neutral-500">Actions</h2>
      {onOpenForm && (
        <Action
          primary
          label="Recoveries Form"
          hint="File the details, photos and claims for this job."
          icon={<ClipboardIcon />}
          onClick={onOpenForm}
        />
      )}
      <Action label="Dispatch Tow" hint="Request a tow vendor for this vehicle." icon={<TruckIcon />} onClick={onDispatchTow} />
      <Action label="Issue Voucher" hint="Give the customer a recovery / exchange voucher." icon={<TicketIcon />} onClick={onIssueVoucher} />
      <Action label="Assign SRT" hint="Hand this job to another SRT." icon={<UserIcon />} onClick={onAssignSrt} />
      {accident}
    </section>
  );
}
