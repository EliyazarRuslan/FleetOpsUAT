'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import { PlateCell, RowActions } from '@/components/ui/table';
import { fmtDateTime } from '@/lib/format/date';
import type { Intake } from './types';

interface IntakeRowProps {
  intake: Intake;
  busy: boolean;
  onClassify: () => void;
  onRoute: () => void;
  onCloseIntake: () => void;
}

function outcomeLabel(intake: Intake): string | null {
  if (intake.outcome_breakdown_id) return `Breakdown ${intake.outcome_breakdown_id.slice(0, 8)}…`;
  if (intake.outcome_job_id) return `Job ${intake.outcome_job_id.slice(0, 8)}…`;
  return null;
}

function Actions({ intake, busy, onClassify, onRoute, onCloseIntake }: IntakeRowProps) {
  if (intake.status !== 'OPEN') return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button variant="outline" size="sm" onClick={onClassify} disabled={busy}>
        {intake.classification ? 'Reclassify' : 'Classify'}
      </Button>
      {intake.classification && (
        <Button size="sm" onClick={onRoute} disabled={busy}>
          Route
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={onCloseIntake} disabled={busy}>
        Close
      </Button>
    </div>
  );
}

/** Table row: classify (or route, once classified) stays visible; the rest sit behind "⋮". */
function IntakeRowActions({ intake, busy, onClassify, onRoute, onCloseIntake }: IntakeRowProps) {
  if (intake.status !== 'OPEN') return null;
  const classify = { label: intake.classification ? 'Reclassify' : 'Classify', onClick: onClassify, disabled: busy };
  const close = { label: 'Close intake', onClick: onCloseIntake, disabled: busy, separated: true };
  const route = { label: 'Route', onClick: onRoute, disabled: busy };
  return (
    <RowActions
      ariaLabel={`Actions for intake from ${intake.customer_name ?? 'unknown customer'}`}
      primary={intake.classification ? route : classify}
      items={intake.classification ? [classify, close] : [close]}
    />
  );
}

export function IntakeRow(props: IntakeRowProps) {
  const { intake } = props;
  const outcome = outcomeLabel(intake);
  return (
    <tr className="border-b border-neutral-50 last:border-0 hover:bg-neutral-50/60">
      <td className="px-4 py-3 whitespace-nowrap tabular-nums text-neutral-600">
        {fmtDateTime(intake.received_at, '—')}
      </td>
      <td className="px-4 py-3">{intake.channel ? <StatusBadge status={intake.channel} /> : '—'}</td>
      <td className="px-4 py-3">
        <div className="font-medium text-charcoal">{intake.customer_name ?? '—'}</div>
        <div className="text-xs text-neutral-400">
          {[intake.customer_code, intake.customer_phone].filter(Boolean).join(' · ') || ''}
        </div>
      </td>
      <td className="px-4 py-3"><PlateCell plate={intake.vehicle_number} /></td>
      <td className="px-4 py-3">
        {intake.classification ? (
          <div className="space-y-1">
            <StatusBadge status={intake.classification.replaceAll('_', ' ')} />
            {intake.urgency && (
              <div>
                <StatusBadge status={intake.urgency.replaceAll('_', ' ')} />
              </div>
            )}
          </div>
        ) : (
          <span className="text-xs text-neutral-400">Unclassified</span>
        )}
      </td>
      <td className="px-4 py-3">
        <StatusBadge status={intake.status} />
        {outcome && <div className="mt-1 text-xs text-neutral-400">{outcome}</div>}
      </td>
      <td className="px-4 py-3 max-w-[240px]">
        <p className="text-xs text-neutral-500 line-clamp-2">{intake.summary ?? ''}</p>
      </td>
      <td className="px-4 py-3">
        <IntakeRowActions {...props} />
      </td>
    </tr>
  );
}

export function IntakeCard(props: IntakeRowProps) {
  const { intake } = props;
  const outcome = outcomeLabel(intake);
  return (
    <div className="card p-4 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium text-charcoal">{intake.customer_name ?? 'Unknown customer'}</p>
          <p className="text-xs text-neutral-400">
            {fmtDateTime(intake.received_at, '—')}
            {intake.vehicle_number ? ` · ${intake.vehicle_number}` : ''}
          </p>
        </div>
        <StatusBadge status={intake.status} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {intake.channel && <StatusBadge status={intake.channel} />}
        {intake.classification && (
          <StatusBadge status={intake.classification.replaceAll('_', ' ')} />
        )}
        {intake.urgency && <StatusBadge status={intake.urgency.replaceAll('_', ' ')} />}
      </div>
      {intake.summary && <p className="text-xs text-neutral-500">{intake.summary}</p>}
      {outcome && <p className="text-xs text-neutral-400">{outcome}</p>}
      <Actions {...props} />
    </div>
  );
}
