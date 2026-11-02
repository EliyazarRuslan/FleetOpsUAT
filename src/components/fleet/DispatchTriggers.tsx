'use client';

import StatusMenu from '@/components/ui/StatusMenu';

export type ActiveModal = null | 'detailing' | 'recovery' | 'return' | 'rental' | 'register';

/** Stop a row-level click/keypress from bubbling to the table row handler. */
function stopBubble(e: React.MouseEvent | React.KeyboardEvent): void {
  e.stopPropagation();
}

const SECONDARY_BUTTON =
  'interactive inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-xs font-medium text-neutral-600 hover:bg-[var(--color-muted-bg)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink';

interface Props {
  vehicleNumber: string;
  mode: 'fleet' | 'idle';
  pending: boolean;
  canReturn: boolean;
  onOpen: (modal: Exclude<ActiveModal, null>) => void;
}

/** The row's dispatch controls — Fleet: Dispatch menu + Vehicle Return; Idle: Open Rental + register. */
export default function DispatchTriggers({ vehicleNumber, mode, pending, canReturn, onOpen }: Props) {
  const open = (modal: Exclude<ActiveModal, null>) => (e: React.MouseEvent) => {
    stopBubble(e);
    if (!pending) onOpen(modal);
  };
  return (
    <div className="flex items-center gap-1.5" onClick={stopBubble} onKeyDown={stopBubble} role="presentation">
      {mode === 'fleet' && (
        <>
          <StatusMenu
            value=""
            ariaLabel={`Dispatch ${vehicleNumber}`}
            disabled={pending}
            trigger={<span className="inline-flex min-h-9 items-center rounded-md border border-[var(--color-warm-border)] bg-[var(--color-primary-50)] px-2.5 text-xs font-semibold text-ink">Dispatch</span>}
            options={[
              { value: 'recovery', label: 'Recovery' },
              { value: 'detailing', label: 'Non-Recovery' },
              { value: 'register', label: 'Availability / Replacement' },
            ]}
            onSelect={(value) => {
              if (!pending && (value === 'recovery' || value === 'detailing' || value === 'register')) onOpen(value);
            }}
          />
          <button
            type="button"
            onClick={open('return')}
            disabled={pending || !canReturn}
            className={SECONDARY_BUTTON}
            title={canReturn ? 'Mark vehicle returned → customer set to IDLE' : 'Not permitted for your role'}
          >
            Vehicle Return
          </button>
        </>
      )}
      {mode === 'idle' && (
        <>
          <button
            type="button"
            onClick={open('rental')}
            disabled={pending}
            className="interactive inline-flex items-center gap-1 rounded-md border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-2 py-1 text-xs font-semibold text-[var(--status-info-fg)] hover:bg-[var(--status-info-border)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            title="Assign to a customer → Open Rental in Command Center"
          >
            <span className="size-1.5 rounded-full bg-sky-500" aria-hidden />
            Open Rental
          </button>
          <button
            type="button"
            onClick={open('register')}
            disabled={pending}
            className={SECONDARY_BUTTON}
            title="Add to a Vehicle Availability & Replacement register"
          >
            Availability / Replacement
          </button>
        </>
      )}
    </div>
  );
}
