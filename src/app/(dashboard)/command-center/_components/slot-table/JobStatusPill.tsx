'use client';

import { statusLabel } from '@/lib/status/statusTone';
import { jobStatusTone } from '../../_lib/plannerDisplay';

/** Job status as a pill with a dot in one of the six v2 tones (Pending neutral,
 *  In progress info, Workshop / Ready to return warning, Completed success,
 *  Failed danger, Cancelled muted). */
export default function JobStatusPill({ status }: { status: string | null | undefined }) {
  return (
    <span className="cc-pill" data-tone={jobStatusTone(status)}>
      <span aria-hidden="true" className="cc-pill-dot" />
      {status ? statusLabel(status) : '—'}
    </span>
  );
}
