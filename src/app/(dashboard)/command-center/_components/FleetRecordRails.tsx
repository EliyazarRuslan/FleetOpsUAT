'use client';

import { fmtDate } from '@/lib/format/date';
import type { FormLayout } from './create-job/sectionStyles';
// Fleet-record side rails shared by the Add New Job and Edit Job modals:
// left = Contract & Recall facts, right = servicing/compliance snapshot.
// Data comes from GET /api/detailing/vehicle-lookup (fc_fleet_listing).

/** Fleet servicing/compliance snapshot shown beside the form after plate lookup. */
export interface FleetInfo {
  intervalMonths: string | null;
  intervalKm: string | null;
  nextServicingDate: string | null;
  dueMonth: string | null;
  dueYear: string | null;
  ltaOpenDate: string | null;
  ltaDueDate: string | null;
  vepInstall: string | null;
  obuNumber: string | null;
  regDate: string | null;
  avpDueDate: string | null;
  dpsFmp: string | null;
  workshop: string | null;
  lastServicingDate: string | null;
  lastServicingMileage: string | null;
  nextServicingMileage: string | null;
  servicingAppBooked: string | null;
  warrantyRemarks: string | null;
  vehicleRecall: string | null;
  noReplClause: string | null;
  recallCampaign: string | null;
  dateOfRecall: string | null;
  picContract: string | null;
  company: string | null;
}

/** Render an ISO-ish date as en-SG, pass anything else through untouched. */
function fmtMaybeDate(v: string | null): string {
  return fmtDate(v, '—');
}

function InfoRow({ label, value, wrap = false }: { label: string; value: string; wrap?: boolean }) {
  return (
    <div>
      <p className="text-xs font-semibold text-neutral-500">{label}</p>
      <p className={`mt-0.5 text-xs font-semibold text-ink${wrap ? ' whitespace-pre-wrap break-words' : ''}`}>{value}</p>
    </div>
  );
}

// flat-allow: boxed rails for pages not on the flat layout (Recovery & Breakdown's Add job)
const CARD_CLS = 'card p-5';
const ASIDE_CLS = 'sticky top-0 hidden max-h-[80dvh] w-56 shrink-0 self-start overflow-y-auto overscroll-contain md:block';
const FLAT_EDGE = { left: 'border-r border-[var(--color-warm-border)] pr-4', right: 'border-l border-[var(--color-warm-border)] pl-4' };

/** Rail shell: a card by default; on flat, a column split from the form by one rule. */
function railClasses(layout: FormLayout, side: keyof typeof FLAT_EDGE) {
  return layout === 'flat'
    ? { aside: `${ASIDE_CLS} ${FLAT_EDGE[side]}`, box: undefined }
    : { aside: ASIDE_CLS, box: CARD_CLS };
}

/** Left rail — key contract/recall facts from the fleet record. Flat: a ruled column, not a card. */
export function ContractRecallRail({ info, layout }: { info: FleetInfo; layout?: FormLayout }) {
  const cls = railClasses(layout, 'left');
  return (
    <aside className={cls.aside}>
      <section className={cls.box} aria-labelledby="sec-contract-recall">
        <p className="crm-caption">Fleet Record</p>
        <h3 id="sec-contract-recall" className="crm-heading mt-1">Contract &amp; Recall</h3>
        <div className="mt-4 space-y-3">
          <InfoRow label="Customer Name" value={info.company || '—'} wrap />
          <InfoRow label="PIC Contract (Ops Remarks)" value={info.picContract || '—'} wrap />
          <InfoRow label="Vehicle Recall" value={info.vehicleRecall || '—'} wrap />
          <InfoRow label="No Repl/C&D/Termination Clause" value={info.noReplClause || '—'} wrap />
        </div>
      </section>
    </aside>
  );
}

/** Right rail — servicing & compliance snapshot for the plate. Flat: a ruled column, not a card. */
export function FleetSnapshotRail({ info, plate, layout }: { info: FleetInfo; plate: string; layout?: FormLayout }) {
  const cls = railClasses(layout, 'right');
  return (
    <aside className={cls.aside}>
      <div className={cls.box}>
        <p className="crm-caption">Fleet Record</p>
        <h3 className="crm-heading mt-1">{plate}</h3>
        <div className="mt-4 space-y-3">
          <InfoRow
            label="Interval"
            value={[
              info.intervalMonths ? `${info.intervalMonths} mth` : null,
              info.intervalKm ? `${info.intervalKm} km` : null,
            ].filter(Boolean).join(' / ') || '—'}
          />
          <InfoRow label="Next SVC" value={fmtMaybeDate(info.nextServicingDate)} />
          <InfoRow
            label="Due Month"
            value={[info.dueMonth, info.dueYear].filter(Boolean).join(' ') || '—'}
          />
          <InfoRow label="LTA Open" value={fmtMaybeDate(info.ltaOpenDate)} />
          <InfoRow label="LTA Due" value={fmtMaybeDate(info.ltaDueDate)} />
          <InfoRow label="VEP Install" value={info.vepInstall || '—'} />
          <InfoRow label="OBU Number" value={info.obuNumber || '—'} />
          <InfoRow label="Reg Date" value={fmtMaybeDate(info.regDate)} />
          <InfoRow label="AVP Due" value={fmtMaybeDate(info.avpDueDate)} />
          <InfoRow label="DPS FMP" value={info.dpsFmp || '—'} />
          <InfoRow label="Workshop" value={info.workshop || '—'} wrap />
          <InfoRow label="Last SVC" value={fmtMaybeDate(info.lastServicingDate)} />
          <InfoRow label="Last SVC KM" value={info.lastServicingMileage || '—'} />
          <InfoRow label="Next SVC KM" value={info.nextServicingMileage || '—'} />
          <InfoRow label="SVC App Booked" value={info.servicingAppBooked || '—'} wrap />
          <InfoRow label="Warranty" value={info.warrantyRemarks || '—'} wrap />
          <InfoRow label="Recall Campaign" value={info.recallCampaign || '—'} wrap />
          <InfoRow label="Date of Recall" value={fmtMaybeDate(info.dateOfRecall)} />
        </div>
      </div>
    </aside>
  );
}
