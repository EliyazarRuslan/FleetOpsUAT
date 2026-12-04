'use client';

import type { ReactNode } from 'react';
import { ContractRecallRail, FleetSnapshotRail, type FleetInfo } from '../FleetRecordRails';
import type { FormLayout } from './sectionStyles';

interface JobFormBodyProps {
  /** Fleet record for the plate — shows the Contract & Recall / servicing rails. */
  fleetInfo: FleetInfo | null;
  plate: string;
  error?: string;
  children: ReactNode;
  /** 'flat' on Command Center (rule-split sections on white); unset keeps the tinted body with card sections. */
  layout?: FormLayout;
}

/** Shared body of Add job and Edit job: fleet rails either side of the sections. */
export default function JobFormBody({ fleetInfo, plate, error, children, layout }: JobFormBodyProps) {
  const flat = layout === 'flat';
  const alert = error && (
    // flat-allow: form error note, CC look unchanged
    <p role="alert" className={`${flat ? 'mt-4 ' : ''}rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]`}>{error}</p>
  );
  return (
    <div className={flat ? 'px-4 py-4 sm:px-6 sm:py-5' : 'bg-[var(--color-muted-bg)] px-4 py-4 sm:px-6 sm:py-5'}>
      <div className="flex items-start gap-4">
        {fleetInfo && <ContractRecallRail info={fleetInfo} layout={layout} />}
        {flat ? (
          <div className="min-w-0 flex-1">
            <div className="divide-y divide-[var(--color-warm-border)]">{children}</div>
            {alert}
          </div>
        ) : (
          <div className="min-w-0 flex-1 space-y-4">
            {children}
            {alert}
          </div>
        )}
        {fleetInfo && <FleetSnapshotRail info={fleetInfo} plate={plate} layout={layout} />}
      </div>
    </div>
  );
}
