'use client';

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
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

function InfoRow({ label, value, wrap = false }: { label: string; value: string; wrap?: boolean }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-label text-neutral-400">{label}</p>
      <p className={`mt-0.5 text-xs font-semibold text-charcoal${wrap ? ' whitespace-pre-wrap break-words' : ''}`}>{value}</p>
    </div>
  );
}

const CARD_CLS = 'rounded-2xl border border-[#E8E0D8] bg-white p-5';
const ASIDE_CLS = 'sticky top-0 hidden max-h-[80dvh] w-56 shrink-0 self-start overflow-y-auto overscroll-contain md:block';

/** Left rail — key contract/recall facts from the fleet record. */
export function ContractRecallRail({ info }: { info: FleetInfo }) {
  return (
    <aside className={ASIDE_CLS}>
      <section className={CARD_CLS} aria-labelledby="sec-contract-recall">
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

/** Right rail — servicing & compliance snapshot for the plate. */
export function FleetSnapshotRail({ info, plate }: { info: FleetInfo; plate: string }) {
  return (
    <aside className={ASIDE_CLS}>
      <div className={CARD_CLS}>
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
