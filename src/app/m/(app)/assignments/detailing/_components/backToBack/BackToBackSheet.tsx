'use client';

import Dialog from '@/components/ui/Dialog';
import { BACK_TO_BACK_NEEDS_SIGNAL, backToBackConfirmSentence } from '@/lib/backToBack/copy';
import type { BackToBackConfirmed } from './backToBackApi';
import ConfirmStep from './ConfirmStep';
import ReasonStep from './ReasonStep';
import VehiclePicker from './VehiclePicker';
import { useBackToBackFlow, type BackToBackStep } from './useBackToBackFlow';

export interface BackToBackSheetProps {
  isOpen: boolean;
  /** Back to the replacement check sheet (its other choices stay). */
  onClose: () => void;
  jobId: string;
  /** R — the customer car handed over now. */
  customerVehicle: string;
  /** A — the replacement that stays with the customer. */
  replacementVehicle: string;
  /** The card's company — the fallback when the eligible list sent none. */
  company: string | null;
  online: boolean;
  /** The Return press's major-job claim stamp, sent with the confirm. */
  extraBody: () => { numberOfDetail?: number; majorJobClaim?: string };
  onConfirmed: (result: BackToBackConfirmed & { plate: string }) => void;
}

const ignoreClose = () => {};

const TITLE: Record<BackToBackStep, string> = {
  pick: 'Pick Vehicle B',
  reason: 'Why Back-To-Back',
  confirm: 'Confirm',
};

/**
 * Back-To-Back on the Returning of Vehicle visit: the replacement is not here,
 * so the CCR hands over the customer's car and collects their other leased car
 * instead. Pick Vehicle B → why → confirm. Needs signal throughout.
 */
export default function BackToBackSheet(p: BackToBackSheetProps) {
  const flow = useBackToBackFlow({
    jobId: p.jobId, customerVehicle: p.customerVehicle, extraBody: p.extraBody, onConfirmed: p.onConfirmed,
  });
  return (
    <Dialog
      isOpen={p.isOpen}
      // While the confirm is in flight, Escape / backdrop / Back do nothing: the result decides.
      onClose={flow.submitting ? ignoreClose : p.onClose}
      variant="sheet-bottom"
      className="max-h-[92dvh]"
      ariaLabelledBy="back-to-back-title"
      blockBackdropClose={flow.submitting}
    >
      <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-charcoal)] px-5 pb-5 pt-6 text-[var(--color-surface-raised)]">
        <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">Back-To-Back</p>
        <h2 id="back-to-back-title" className="mt-1 text-2xl font-semibold tracking-tight">{TITLE[flow.step]}</h2>
      </div>
      <div className="px-5 py-5">
        {flow.step === 'pick' && <VehiclePicker jobId={p.jobId} online={p.online} onPick={flow.pick} onBack={p.onClose} />}
        {flow.step === 'reason' && flow.vehicle && (
          <ReasonStep
            plate={flow.vehicle.plate}
            draft={flow.draft}
            onChange={flow.setDraft}
            error={flow.reasonError}
            onBack={flow.back}
            onNext={flow.toConfirm}
          />
        )}
        {flow.step === 'confirm' && flow.vehicle && (
          <ConfirmStep
            sentence={backToBackConfirmSentence({
              customerVehicle: p.customerVehicle,
              actualVehicle: flow.vehicle.plate,
              plannedVehicle: p.replacementVehicle,
              company: flow.company || p.company,
            })}
            submitting={flow.submitting}
            error={p.online ? flow.error : flow.error || BACK_TO_BACK_NEEDS_SIGNAL}
            onBack={flow.back}
            onConfirm={flow.submit}
          />
        )}
      </div>
    </Dialog>
  );
}
