'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import SectionHeader from './SectionHeader';

// Custody of the replacement (loan) vehicle for this detailing job:
//   NONE      — sitting at HQ, not yet handed out
//   OUT       — driven out, currently with the CCR
//   RETURNED  — brought back to HQ (custody leg closed)
//   DELIVERED — handed over to the customer (custody leg closed)
export type ReplacementCustodyState = 'NONE' | 'OUT' | 'RETURNED' | 'DELIVERED';

const CHIP_LABEL: Record<ReplacementCustodyState, string> = {
  NONE: 'At HQ',
  OUT: 'Out with you',
  RETURNED: 'Returned',
  DELIVERED: 'With customer',
};

// Chip tones reuse the Button variant palettes so the status reads on the same
// scale as the actions below it (neutral → amber → green).
const CHIP_TONE: Record<ReplacementCustodyState, string> = {
  NONE: 'border-[var(--color-warm-border)] bg-[#FDFBF8] text-[#4b4540]',
  OUT: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
  RETURNED: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]',
  DELIVERED: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]',
};

interface ReplacementActionsSectionProps {
  jobId: string;
  /** Replacement plate — used as the return-body vehicleNo and status label. */
  vehicleNo: string;
  /** Custody state — owned by the page so its render guard stays in sync
   *  (a rejection clears the plate while the leg is still OUT). */
  state: ReplacementCustodyState;
  onStateChange: (s: ReplacementCustodyState) => void;
  /** Completed jobs render the status chip only, no actions. */
  completed: boolean;
  /** Called after a confirmed rejection so the page can clear its form fields. */
  onRejected: () => void;
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && !navigator.onLine;
}

function toMessage(err: unknown): string {
  return err instanceof MobileApiError ? err.message : 'Something went wrong. Please try again.';
}

/**
 * CCR mobile actions for the replacement-vehicle leg of a detailing job.
 *
 * Three online-only actions drive the custody trail (fc_vehicle_custody):
 *   Drive Out (NONE→OUT), Returned HQ (OUT→RETURNED), and Customer Rejected
 *   (releases the loan back to the wait list). Each posts to the mobile
 *   replacement endpoints; there is no offline queue — the custody trail must
 *   reflect the physical hand-off in real time, so we ask the driver to
 *   reconnect rather than silently deferring.
 */
export default function ReplacementActionsSection({
  jobId,
  vehicleNo,
  state,
  onStateChange,
  completed,
  onRejected,
}: ReplacementActionsSectionProps) {
  // Freeze the plate on mount so a rejection clearing the parent form field
  // can't blank the vehicleNo we still need for the Returned HQ call.
  const [plate] = useState(vehicleNo); // react-doctor-disable-line react-doctor/no-derived-useState -- deliberate mount-time freeze; the live prop is cleared by the rejection flow while this value must survive for replacement-return
  const [busy, setBusy] = useState<null | 'driveout' | 'return' | 'delivered' | 'rejected'>(null);
  const [error, setError] = useState('');
  const [savedFlash, setSavedFlash] = useState(false);
  const [confirmingReject, setConfirmingReject] = useState(false);
  const [rejectedNotice, setRejectedNotice] = useState(false);

  const base = `/api/mobile/assignments/${jobId}`;

  function flashSaved() {
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 2500);
  }

  async function handleDriveOut() {
    if (busy) return;
    setError('');
    if (isOffline()) {
      setError('Reconnect to update the replacement leg');
      return;
    }
    setBusy('driveout');
    try {
      await mobileApi.post<{ custodyState: 'OUT' }>(`${base}/replacement-driveout`, {});
      onStateChange('OUT');
      flashSaved();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(null);
    }
  }

  /** End the custody leg — outcome 'HQ' (Returned HQ) or 'DELIVERED'
   *  (handed over to the customer). */
  async function handleClose(outcome: 'HQ' | 'DELIVERED') {
    if (busy) return;
    setError('');
    if (isOffline()) {
      setError('Reconnect to update the replacement leg');
      return;
    }
    setBusy(outcome === 'DELIVERED' ? 'delivered' : 'return');
    try {
      await mobileApi.post<{ custodyState: 'RETURNED' | 'DELIVERED' }>(
        `${base}/replacement-return`,
        { vehicleNo: plate, outcome },
      );
      onStateChange(outcome === 'DELIVERED' ? 'DELIVERED' : 'RETURNED');
      flashSaved();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function handleRejected() {
    if (busy) return;
    setError('');
    if (isOffline()) {
      setError('Reconnect to update the replacement leg');
      return;
    }
    setBusy('rejected');
    try {
      await mobileApi.post<{ movedToWaitlist: boolean }>(`${base}/replacement-rejected`, {});
      setConfirmingReject(false);
      setRejectedNotice(true);
      onRejected();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const showRejectButton = !completed && !rejectedNotice && (state === 'NONE' || state === 'OUT');

  return (
    <>
      <SectionHeader title="Replacement Vehicle" />
      <div className="flex flex-col gap-3">
        {/* Status line — plate + custody chip */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-neutral-900">
            {plate || 'Replacement'}
          </span>
          <span
            className={
              'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ' +
              CHIP_TONE[state]
            }
          >
            {CHIP_LABEL[state]}
          </span>
        </div>

        {error && (
          <p role="alert" className="text-sm font-medium text-red-600">
            {error}
          </p>
        )}

        {savedFlash && (
          <p role="status" className="text-sm font-medium text-[#15803D]">
            Saved ✓
          </p>
        )}

        {rejectedNotice && (
          <p role="status" className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-sm text-[#92400E]">
            Replacement released — job moved to Wait List. Remember to tap Returned HQ when back.
          </p>
        )}

        {/* Actions — hidden on completed jobs (status chip stays visible). */}
        {!completed && (
          <div className="flex flex-col gap-2">
            {state === 'NONE' && (
              <Button
                type="button"
                size="lg"
                loading={busy === 'driveout'}
                disabled={busy !== null}
                className="w-full"
                onClick={handleDriveOut}
              >
                Drive Out
              </Button>
            )}

            {state === 'OUT' && (
              <>
                <Button
                  type="button"
                  size="lg"
                  loading={busy === 'delivered'}
                  disabled={busy !== null}
                  className="w-full"
                  onClick={() => handleClose('DELIVERED')}
                >
                  Delivered to Customer
                </Button>
                <Button
                  type="button"
                  size="lg"
                  variant="secondary"
                  loading={busy === 'return'}
                  disabled={busy !== null}
                  className="w-full"
                  onClick={() => handleClose('HQ')}
                >
                  Returned HQ
                </Button>
              </>
            )}

            {showRejectButton && !confirmingReject && (
              <Button
                type="button"
                size="lg"
                variant="danger"
                disabled={busy !== null}
                className="w-full"
                onClick={() => {
                  setError('');
                  setConfirmingReject(true);
                }}
              >
                Customer Rejected
              </Button>
            )}

            {showRejectButton && confirmingReject && (
              <div className="flex flex-col gap-2 rounded-lg border border-[#FECACA] bg-[#FFF5F5] px-3 py-3">
                <p className="text-sm text-[#991B1B]">
                  Customer rejected the replacement? Job moves to Wait List.
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="lg"
                    variant="secondary"
                    disabled={busy !== null}
                    className="flex-1"
                    onClick={() => setConfirmingReject(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="lg"
                    variant="danger"
                    loading={busy === 'rejected'}
                    disabled={busy !== null}
                    className="flex-1"
                    onClick={handleRejected}
                  >
                    Confirm
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
