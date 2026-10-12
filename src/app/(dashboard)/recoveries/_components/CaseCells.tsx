'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { RowActions, TruncCell } from '@/components/ui/table';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import RecoveryTermLabel from '@/components/recoveries/RecoveryTermLabel';
import { caseCce, incidentTone, incidentTypeLabel, severityNote, urgencyLabel, urgencyTone } from '../_lib/caseView';
import { caseStatus, caseStatusMeta } from '../_lib/caseStatus';
import type { BreakdownCase } from '../_lib/types';

/** Close is the one visible action; the exchange voucher sits behind "⋮".
 *  Stops propagation so neither (nor the portaled menu) toggles the row. */
export function CaseActions({ breakdownCase: c, onCloseCase, closing }: {
  breakdownCase: BreakdownCase;
  onCloseCase: (c: BreakdownCase) => void;
  closing: boolean;
}) {
  const plate = c.vehicle.vehicleNumber;
  return (
    // Not a control itself — it shields the actions inside from the row's
    // expand toggle, which the keyboard reaches through those buttons anyway.
    <span className="inline-flex items-center" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <RowActions
        ariaLabel={`Actions for ${plate}`}
        primary={{ label: closing ? 'Closing…' : 'Close', ariaLabel: `Close case for ${plate}`, onClick: () => onCloseCase(c), disabled: closing }}
        items={[
          {
            label: 'Exchange voucher',
            onClick: () => window.open(`/api/vouchers/${c.id}`, '_blank', 'noopener,noreferrer'),
          },
        ]}
      />
    </span>
  );
}

/** Chevron + plate + model; the chevron hints that the row opens the case drawer. */
export function VehicleCell({ breakdownCase: c }: { breakdownCase: BreakdownCase }) {
  return (
    <span className="flex items-start gap-1.5">
      <svg className="mt-1 size-3 shrink-0 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
      <span className="min-w-0">
        <span className="block whitespace-nowrap font-semibold tabular-nums text-charcoal">{c.vehicle.vehicleNumber}</span>
        {c.vehicle.model && <span className="block max-w-[5.5rem] truncate text-xs font-normal text-neutral-500 xl:max-w-[7rem] 2xl:max-w-[8rem]" title={c.vehicle.model}>{c.vehicle.model}</span>}
      </span>
    </span>
  );
}

/** Incident type plus a Tow badge when the case needs towing. */
export function CategoryBadges({ breakdownCase: c }: { breakdownCase: BreakdownCase }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <StatusBadge tone={incidentTone(c.incidentType)}>{incidentTypeLabel(c.incidentType)}</StatusBadge>
      {c.towRequired && <StatusBadge status="TOW" />}
    </span>
  );
}

export function UrgencyBadge({ breakdownCase: c, withSeverity = false }: { breakdownCase: BreakdownCase; withSeverity?: boolean }) {
  const note = withSeverity ? severityNote(c.urgency, c.severity) : null;
  return (
    <>
      <StatusBadge tone={urgencyTone(c.urgency, c.severity)}>{urgencyLabel(c.urgency, c.severity)}</StatusBadge>
      {note && <span className="mt-1 block text-xs text-neutral-500">{note}</span>}
    </>
  );
}

/** The case's one status (see caseStatus) as a badge. */
export function CaseStatusBadge({ breakdownCase: c }: { breakdownCase: BreakdownCase }) {
  const { label, tone } = caseStatusMeta(caseStatus(c));
  return <StatusBadge tone={tone} size="sm">{label}</StatusBadge>;
}

/** SRT column: the holder's name (when someone holds the case) above the
 *  case's one status — Unclaimed, Dispatched, On site, Recovered, … */
export function SrtPoolCell({ breakdownCase: c }: { breakdownCase: BreakdownCase }) {
  return (
    <span className="inline-flex flex-col items-start gap-1 whitespace-nowrap">
      {c.holderName?.trim() && <span className="block max-w-[5.5rem] truncate font-medium text-neutral-700 xl:max-w-[7rem]" title={c.holderName}>{c.holderName}</span>}
      <CaseStatusBadge breakdownCase={c} />
    </span>
  );
}

/** The case's CCE (case, else vehicle owner) as the person's name, not the roster code. */
export function CceCell({ breakdownCase: c, className }: { breakdownCase: BreakdownCase; className?: string }) {
  const { name } = usePeopleDirectory();
  const code = caseCce(c);
  return <TruncCell text={code ? name(code) : null} className={className} />;
}

/** "SRT: name" — the holder, with the SRT definition as a tooltip. */
export function SrtHolder({ name }: { name: string | null }) {
  if (!name?.trim()) return null;
  return (
    <span className="text-xs text-neutral-600">
      <RecoveryTermLabel term="SRT" />: {name}
    </span>
  );
}
