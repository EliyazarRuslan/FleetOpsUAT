'use client';

import { useState } from 'react';
import type { CheckStatus } from '@/lib/preopen/types';
import type { PreopenCheckDetail } from '../_lib/api';
import ActionsPanel from './ActionsPanel';
import PreopenVehicleStatusCard from './PreopenVehicleStatusCard';
import QcPanel from './QcPanel';
import Stage1Evidence from './Stage1Evidence';
import WorkshopSend from './WorkshopSend';

interface PreopenPanelProps {
  view: PreopenCheckDetail;
}

/** The QC card shows while a QC Lead decides, and once the vehicle is signed off. */
const QC_STATUSES: ReadonlySet<CheckStatus> = new Set(['READY_FOR_QC', 'QC_PASSED']);

/**
 * Drawer body: the prep and QC work first, then the Stage 1 evidence (stacked
 * under lg, so a phone reaches the work without scrolling past the evidence).
 * At lg the evidence moves to the left column and the work sits right; the DOM
 * keeps the work first, so keyboard order leads with what the user acts on.
 * It only composes; each card gates itself on permissions and status. The
 * workshop picks live here so the actions panel and the workshop card share
 * them; the drawer remounts this on every new rowVersion, which clears them.
 */
export default function PreopenPanel({ view }: PreopenPanelProps) {
  const [selected, setSelected] = useState<string[]>([]);

  return (
    <div data-testid="preopen-body" className="grid grid-cols-1 gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
      <div data-testid="preopen-work" className="flex flex-col gap-4">
        <ActionsPanel view={view} selected={selected} onSelectionChange={setSelected} />
        <WorkshopSend view={view} selected={selected} onSent={() => setSelected([])} />
        <PreopenVehicleStatusCard view={view} />
        {QC_STATUSES.has(view.status) && <QcPanel view={view} />}
      </div>
      <div data-testid="preopen-evidence" className="min-w-0 lg:order-first">
        <Stage1Evidence view={view} />
      </div>
    </div>
  );
}
