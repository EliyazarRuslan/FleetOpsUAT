'use client';

import type { ReactNode } from 'react';
import { ContractRecallRail, FleetSnapshotRail, type FleetInfo } from '../FleetRecordRails';

interface JobFormBodyProps {
  /** Fleet record for the plate — shows the Contract & Recall / servicing rails. */
  fleetInfo: FleetInfo | null;
  plate: string;
  error?: string;
  children: ReactNode;
}

/** Shared body of Add job and Edit job: fleet rails either side of the sections. */
export default function JobFormBody({ fleetInfo, plate, error, children }: JobFormBodyProps) {
  return (
    <div className="bg-[var(--color-muted-bg)] px-4 py-4 sm:px-6 sm:py-5">
      <div className="flex items-start gap-4">
        {fleetInfo && <ContractRecallRail info={fleetInfo} />}
        <div className="min-w-0 flex-1 space-y-4">
          {children}
          {error && <p role="alert" className="rounded-lg bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">{error}</p>}
        </div>
        {fleetInfo && <FleetSnapshotRail info={fleetInfo} plate={plate} />}
      </div>
    </div>
  );
}
