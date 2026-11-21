'use client';

import { useId } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import type { JobStage } from '@/lib/jobMarking/jobVoucher';
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';
import SectionCondition from '@/app/m/(app)/voucher-forms/_components/condition/SectionCondition';
import type { VoucherConditions } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';

interface JobConditionSheetProps {
  voucherId: string;
  stage: JobStage;
  spec: SectionConditionSpec;
  /** Plate shown under the stage name. */
  vehicleNumber: string;
  /** The block's condition data — the same record the voucher editor opens. */
  data: VoucherConditions;
  readOnly: boolean;
  onClose: () => void;
}

/**
 * The marking sheet: one stage of the job's voucher, full height, with the
 * voucher editor's own condition card inside (drawing, pins, readings,
 * photos). Escape, the backdrop and Done close it; focus returns to the
 * button that opened it (the shared Dialog's focus trap).
 */
export default function JobConditionSheet({ voucherId, stage, spec, vehicleNumber, data, readOnly, onClose }: JobConditionSheetProps) {
  const titleId = useId();
  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="sheet-bottom"
      size="lg"
      ariaLabelledBy={titleId}
      className="h-dvh max-h-dvh rounded-none sm:h-[90dvh] sm:rounded-2xl"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-[var(--color-warm-border)] bg-white px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-mobile-label font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
              Vehicle condition
            </p>
            <h2 id={titleId} className="m-0 break-words text-mobile-body font-semibold text-[var(--color-charcoal)]">
              {stage.label}
            </h2>
            <p className="m-0 flex flex-wrap items-center gap-2 text-mobile-support text-neutral-600">
              <span className="font-semibold tabular-nums">{vehicleNumber || 'No plate'}</span>
              {readOnly && <StatusBadge tone="neutral" size="sm">Read only</StatusBadge>}
            </p>
          </div>
          <Button type="button" variant="command" onClick={onClose} data-autofocus className="shrink-0">
            Done
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--color-surface)] p-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="card overflow-hidden">
            <SectionCondition voucherId={voucherId} sectionKey={stage.sectionKey} spec={spec} data={data} readOnly={readOnly} />
          </div>
        </div>
      </div>
    </Dialog>
  );
}
