'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { EditArea, EditCell, EditDate, InfoCell } from './FleetInlineEditors';
import LastServicingField from './LastServicingField';
import { daysLeftNumber, fixKnownTypos, fmtDaysLeft } from './fleetDisplay';
import { s, servicingBadge, toDateInput } from './fleetListing.helpers';
import type { FleetSaveFn, FleetVehicle } from './fleetListingTypes';

interface KeysCardProps {
  v: FleetVehicle;
  onSave: FleetSaveFn;
  canEdit: (field: string) => boolean;
}

function KeysCard({ v, onSave, canEdit }: KeysCardProps) {
  const keysTotal = v.keysTotal == null ? null : Number(v.keysTotal);
  const keysHanded = v.keysHanded == null ? null : Number(v.keysHanded);
  const onHand = Math.max(0, (keysTotal ?? 0) - (keysHanded ?? 0));

  return (
    <div className="rounded-lg border border-neutral-200 overflow-hidden">
      <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between">
        <h4 className="text-xs font-semibold text-ink">Keys</h4>
        <label className="flex items-center gap-1.5 text-xs font-medium text-neutral-600">
          <input
            type="checkbox"
            checked={Boolean(v.keysMissing)}
            onChange={(e) => onSave(String(v.id), 'keysMissing', e.target.checked ? '1' : '0')}
            disabled={!canEdit('keysMissing')}
            title={canEdit('keysMissing') ? undefined : 'Not permitted for your role'}
            className="size-3.5 accent-red-600 disabled:cursor-not-allowed disabled:opacity-50"
          />
          Missing
        </label>
      </div>
      <div className="px-4 py-3 grid grid-cols-2 gap-3">
        <div>
          <span className="label-th text-neutral-400">Total Keys</span>
          <input
            type="number"
            aria-label="Total keys"
            min={0}
            max={10}
            defaultValue={keysTotal ?? ''}
            onBlur={(e) => {
              const n = e.target.value.trim();
              if (n !== String(keysTotal ?? '')) onSave(String(v.id), 'keysTotal', n);
            }}
            disabled={!canEdit('keysTotal')}
            title={canEdit('keysTotal') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700 focus:border-[var(--status-warning-border)] focus:outline-none focus:ring-1 focus:ring-[var(--status-warning-border)] disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
        <div>
          <span className="label-th text-neutral-400">Handed To Customer</span>
          <input
            type="number"
            aria-label="Keys handed to customer"
            min={0}
            max={10}
            defaultValue={keysHanded ?? ''}
            onBlur={(e) => {
              const n = e.target.value.trim();
              if (n !== String(keysHanded ?? '')) onSave(String(v.id), 'keysHanded', n);
            }}
            disabled={!canEdit('keysHanded')}
            title={canEdit('keysHanded') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700 focus:border-[var(--status-warning-border)] focus:outline-none focus:ring-1 focus:ring-[var(--status-warning-border)] disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
        <div>
          <span className="label-th text-neutral-400">On Hand</span>
          {/* Computed (total − handed) — read-only grey box, matches InfoCell. */}
          <div className="mt-0.5 flex min-h-8 w-full items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 tabular-nums text-sm font-semibold text-ink">{onHand}</div>
        </div>
        <div />
        <div>
          <span className="label-th text-neutral-400">Date Pass Key</span>
          <input
            type="date"
            aria-label="Date pass key"
            defaultValue={toDateInput(v.datePassKey)}
            onBlur={(e) => {
              const val = e.target.value;
              if (val !== toDateInput(v.datePassKey)) onSave(String(v.id), 'datePassKey', val);
            }}
            disabled={!canEdit('datePassKey')}
            title={canEdit('datePassKey') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700 focus:border-[var(--status-warning-border)] focus:outline-none focus:ring-1 focus:ring-[var(--status-warning-border)] disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
        <div>
          <span className="label-th text-neutral-400">Date Return Key</span>
          <input
            type="date"
            aria-label="Date return key"
            defaultValue={toDateInput(v.dateReturnKey)}
            onBlur={(e) => {
              const val = e.target.value;
              if (val !== toDateInput(v.dateReturnKey)) onSave(String(v.id), 'dateReturnKey', val);
            }}
            disabled={!canEdit('dateReturnKey')}
            title={canEdit('dateReturnKey') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full rounded border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700 focus:border-[var(--status-warning-border)] focus:outline-none focus:ring-1 focus:ring-[var(--status-warning-border)] disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
        <div className="col-span-2">
          <span className="label-th text-neutral-400">Remarks</span>
          <textarea
            rows={2}
            aria-label="Key remarks"
            defaultValue={String(v.keyRemarks ?? '')}
            onBlur={(e) => {
              const val = e.target.value;
              if (val !== String(v.keyRemarks ?? '')) onSave(String(v.id), 'keyRemarks', val);
            }}
            disabled={!canEdit('keyRemarks')}
            title={canEdit('keyRemarks') ? undefined : 'Not permitted for your role'}
            className="mt-0.5 block w-full resize-y rounded border border-neutral-200 px-1.5 py-1 text-xs text-neutral-700 focus:border-[var(--status-warning-border)] focus:outline-none focus:ring-1 focus:ring-[var(--status-warning-border)] disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-400"
          />
        </div>
      </div>
    </div>
  );
}

/** "SVC 197d" — blank values hide; spreadsheet errors ("#N/A") read "—", never "#N/Ad". */
function DaysChip({ label, value, warnWhenNegative = false }: { label: string; value: unknown; warnWhenNegative?: boolean }) {
  if (value == null || String(value).trim() === '') return null;
  const n = daysLeftNumber(value);
  const overdue = warnWhenNegative && n != null && n < 0;
  return (
    <span className={`text-xs tabular-nums ${overdue ? 'font-semibold text-[var(--status-danger-fg)]' : 'text-neutral-600'}`}>
      {label} {fmtDaysLeft(value)}
    </span>
  );
}

interface FleetDetailBodyProps {
  v: FleetVehicle;
  svcBadge: ReturnType<typeof servicingBadge>;
  handleSave: FleetSaveFn;
  canEdit: (field: string) => boolean;
}

/**
 * Fleet-vehicle detail body, shown in the desktop detail drawer (FleetDetailDrawer).
 * Single column so it never needs to scroll sideways.
 */
export default function FleetDetailBody({ v, svcBadge, handleSave, canEdit }: FleetDetailBodyProps) {
  return (
      <div className="bg-surface-raised px-4 py-4 sm:px-6 sm:py-5">
        {/* Key metrics strip */}
        <div className="flex flex-wrap items-center gap-3 mb-5 pb-4 border-b border-neutral-100">
          <div className="flex flex-wrap items-center gap-3">
            {svcBadge && <StatusBadge tone={svcBadge.tone} size="sm">{svcBadge.text}</StatusBadge>}
            <DaysChip label="SVC" value={v.servicingDaysToDue} warnWhenNegative />
            <DaysChip label="LTA" value={v.ltaDaysToDue} />
            <DaysChip label="AVP" value={v.avpDaysToDue} />
          </div>
        </div>

        {/* Cards — one column so the panel never scrolls sideways */}
        <div className="grid gap-4">
          {/* Left column */}
          <div className="space-y-4">
            {/* Operations Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-ink">Operations</h4>
              </div>
              <div className="px-4 py-3 grid grid-cols-2 gap-3">
                <div><span className="text-xs text-neutral-500">Workshop</span><div className="mt-0.5"><EditCell value={s(v.workshop)} rowId={v.id} field="workshop" onSave={handleSave} disabled={!canEdit('workshop')} /></div></div>
                <div><span className="text-xs text-neutral-500">Accident To</span><div className="mt-0.5"><EditCell value={s(v.accidentTo)} rowId={v.id} field="accidentTo" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">Towing Vendor</span><div className="mt-0.5"><EditCell value={s(v.towingVendor)} rowId={v.id} field="towingVendor" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">Tow Phone</span><div className="mt-0.5"><EditCell value={s(v.towPhone)} rowId={v.id} field="towPhone" onSave={handleSave} /></div></div>
              </div>
            </div>

            {/* Servicing Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-ink">Servicing</h4>
              </div>
              <div className="px-4 py-3">
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <InfoCell label="Interval" value={s(v.servicingIntervalMonths) ? `${s(v.servicingIntervalMonths)} mo / ${s(v.servicingIntervalKm)} km` : ''} />
                  <LastServicingField v={v} />
                  <InfoCell label="Next SVC" value={s(v.nextServicingDate) ? `${s(v.nextServicingDate)} (${s(v.nextServicingMileage)} km)` : ''} />
                </div>
                <div className="grid grid-cols-3 gap-3 mt-3">
                  <div><span className="text-xs text-neutral-500">App Booked</span><div className="mt-0.5"><EditCell value={s(v.servicingAppBooked)} rowId={v.id} field="servicingAppBooked" onSave={handleSave} disabled={!canEdit('servicingAppBooked')} /></div></div>
                  <div><span className="text-xs text-neutral-500">Cannot Miss</span><div className="mt-0.5"><EditCell value={s(v.servicingCannotMiss)} rowId={v.id} field="servicingCannotMiss" onSave={handleSave} /></div></div>
                  <div><span className="text-xs text-neutral-500">FMP</span><div className="mt-0.5"><EditCell value={s(v.dpsFmp)} rowId={v.id} field="dpsFmp" onSave={handleSave} disabled={!canEdit('dpsFmp')} /></div></div>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-3 text-xs">
                  <InfoCell label="Due Month" value={s(v.servicingDueMonth) ? `${s(v.servicingDueMonth)} ${s(v.servicingDueYear)}`.trim() : ''} />
                  <InfoCell label="Work Week" value={v.workWeek} />
                </div>
              </div>
            </div>

            {/* Inspections Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-ink">Inspections & Compliance</h4>
              </div>
              <div className="px-4 py-3 grid grid-cols-3 gap-3">
                <EditDate label="LTA Open" value={s(v.ltaOpenDate)} rowId={v.id} field="ltaOpenDate" onSave={handleSave} />
                <EditDate label="LTA Due" value={s(v.ltaDueDate)} rowId={v.id} field="ltaDueDate" onSave={handleSave} />
                <div><span className="text-xs text-neutral-500">LTA Arranged</span><div className="mt-0.5"><EditCell value={s(v.ltaArranged)} rowId={v.id} field="ltaArranged" onSave={handleSave} disabled={!canEdit('ltaArranged')} /></div></div>
                <EditDate label="AVP Due" value={s(v.avpDueDate)} rowId={v.id} field="avpDueDate" onSave={handleSave} />
                <div><span className="text-xs text-neutral-500">VEP Install</span><div className="mt-0.5"><EditCell value={s(v.vepInstall)} rowId={v.id} field="vepInstall" onSave={handleSave} disabled={!canEdit('vepInstall')} /></div></div>
                <InfoCell label="Accident Repair" value={fixKnownTypos(v.accidentRepair)} />
                <InfoCell label="Vehicle Recall" value={v.vehicleRecall} />
                <InfoCell label="Car Track" value={v.withCarTrack} />
                <InfoCell label="OBU By" value={v.obuInstallBy} />
                <InfoCell label="OBU Number" value={v.obuNumber} />
              </div>
            </div>
          </div>

          {/* Right column */}
          <div className="space-y-4">
            {/* Registration Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-ink">Registration & Contract</h4>
              </div>
              <div className="px-4 py-3 grid grid-cols-3 gap-3">
                <InfoCell label="Reg Date" value={v.regDate} />
                <InfoCell label="Type" value={v.typeOfVehicle} />
                <InfoCell label="Fuel Type" value={v.fuelType} />
                <InfoCell label="Age" value={v.ageOfVehicle ? `${Number(Number(v.ageOfVehicle).toFixed(1))} yrs` : ''} />
                <InfoCell label="Contract Start" value={v.contractStartDate} />
                <InfoCell label="Contract End" value={v.contractEndDate} />
                <InfoCell label="COE End" value={v.coeEnd} />
                <InfoCell label="No Repl Clause" value={v.noReplClause} />
                <div><span className="text-xs text-neutral-500">Transport Charges</span><div className="mt-0.5"><EditCell value={s(v.transportCharges)} rowId={v.id} field="transportCharges" onSave={handleSave} disabled={!canEdit('transportCharges')} /></div></div>
                <div><span className="text-xs text-neutral-500">PIC Contract</span><div className="mt-0.5"><EditCell value={s(v.picContract)} rowId={v.id} field="picContract" onSave={handleSave} disabled={!canEdit('picContract')} /></div></div>
              </div>
            </div>

            {/* Keys Card (revamped) */}
            <KeysCard v={v} onSave={handleSave} canEdit={canEdit} />

            {/* Remarks Card */}
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                <h4 className="text-xs font-semibold text-ink">Remarks</h4>
              </div>
              <div className="px-4 py-3 space-y-3">
                <div><span className="text-xs text-neutral-500 block mb-1">Warranty</span><EditArea value={s(v.warrantyRemarks)} rowId={v.id} field="warrantyRemarks" onSave={handleSave} disabled={!canEdit('warrantyRemarks')} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><span className="text-xs text-neutral-500 block mb-1">Internal Remarks</span><EditArea value={s(v.remarks1)} rowId={v.id} field="remarks1" onSave={handleSave} disabled={!canEdit('remarks1')} /></div>
                  <div><span className="text-xs text-neutral-500 block mb-1">Remarks 2</span><EditArea value={s(v.remarks2)} rowId={v.id} field="remarks2" onSave={handleSave} /></div>
                </div>
                <div><span className="text-xs text-neutral-500 block mb-1">User Remarks</span><EditArea value={s(v.userRemarks)} rowId={v.id} field="userRemarks" onSave={handleSave} disabled={!canEdit('userRemarks')} /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
  );
}
