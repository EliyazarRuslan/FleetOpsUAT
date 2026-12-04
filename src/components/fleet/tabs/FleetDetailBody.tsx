'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import RecordSection from '@/components/ui/record/RecordSection';
import { RecordFieldGrid } from '@/components/ui/record/RecordField';
import { EditDate } from './FleetInlineEditors';
import { AreaField, EditField, InfoField } from './FleetDetailFields';
import FleetKeysSection from './FleetKeysSection';
import LastServicingField from './LastServicingField';
import { daysLeftNumber, fixKnownTypos, fmtDaysLeft } from './fleetDisplay';
import { s, servicingBadge } from './fleetListing.helpers';
import type { FleetSaveFn, FleetVehicle } from './fleetListingTypes';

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
  const p = { v, onSave: handleSave, canEdit };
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

        {/* Sections — one column so the panel never scrolls sideways. Shared
            record pieces: label above value, a confirmed "#N/A" reads as
            missing, dates as "2 Nov 2026"; editors and gates unchanged. */}
        <div>
          <RecordSection flat title="Operations">
            <RecordFieldGrid>
              <EditField {...p} label="Workshop" field="workshop" />
              <EditField {...p} label="Accident To" field="accidentTo" gated={false} />
              <EditField {...p} label="Towing Vendor" field="towingVendor" gated={false} />
              <EditField {...p} label="Tow Phone" field="towPhone" gated={false} />
            </RecordFieldGrid>
          </RecordSection>

          <RecordSection flat title="Servicing" bodyClassName="space-y-3">
            <RecordFieldGrid cols={3}>
              <InfoField label="Interval" value={s(v.servicingIntervalMonths) ? `${s(v.servicingIntervalMonths)} mo / ${s(v.servicingIntervalKm)} km` : ''} />
              <LastServicingField v={v} />
              <InfoField label="Next SVC" value={s(v.nextServicingDate) ? `${s(v.nextServicingDate)} (${s(v.nextServicingMileage)} km)` : ''} />
            </RecordFieldGrid>
            <RecordFieldGrid cols={3}>
              <EditField {...p} label="App Booked" field="servicingAppBooked" />
              <EditField {...p} label="Cannot Miss" field="servicingCannotMiss" gated={false} />
              <EditField {...p} label="FMP" field="dpsFmp" />
            </RecordFieldGrid>
            <RecordFieldGrid cols={3}>
              <InfoField label="Due Month" value={s(v.servicingDueMonth) ? `${s(v.servicingDueMonth)} ${s(v.servicingDueYear)}`.trim() : ''} />
              <InfoField label="Work Week" value={v.workWeek} />
            </RecordFieldGrid>
          </RecordSection>

          <RecordSection flat title="Inspections & Compliance">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
              <EditDate label="LTA Open" value={s(v.ltaOpenDate)} rowId={v.id} field="ltaOpenDate" onSave={handleSave} />
              <EditDate label="LTA Due" value={s(v.ltaDueDate)} rowId={v.id} field="ltaDueDate" onSave={handleSave} />
              <EditDate label="AVP Due" value={s(v.avpDueDate)} rowId={v.id} field="avpDueDate" onSave={handleSave} />
            </div>
            <RecordFieldGrid cols={3} className="mt-3">
              <EditField {...p} label="LTA Arranged" field="ltaArranged" />
              <EditField {...p} label="VEP Install" field="vepInstall" />
              <InfoField label="Accident Repair" value={fixKnownTypos(v.accidentRepair)} />
              <InfoField label="Vehicle Recall" value={v.vehicleRecall} />
              <InfoField label="Car Track" value={v.withCarTrack} />
              <InfoField label="OBU By" value={v.obuInstallBy} />
              <InfoField label="OBU Number" value={v.obuNumber} />
            </RecordFieldGrid>
          </RecordSection>

          <RecordSection flat title="Registration & Contract">
            <RecordFieldGrid cols={3}>
              <InfoField label="Reg Date" value={v.regDate} kind="date" />
              <InfoField label="Type" value={v.typeOfVehicle} />
              <InfoField label="Fuel Type" value={v.fuelType} />
              <InfoField label="Age" value={v.ageOfVehicle ? `${Number(Number(v.ageOfVehicle).toFixed(1))} yrs` : ''} />
              <InfoField label="Contract Start" value={v.contractStartDate} kind="date" />
              <InfoField label="Contract End" value={v.contractEndDate} kind="date" />
              <InfoField label="COE End" value={v.coeEnd} kind="date" />
              <InfoField label="No Repl Clause" value={v.noReplClause} />
              <EditField {...p} label="Transport Charges" field="transportCharges" />
              <EditField {...p} label="PIC Contract" field="picContract" />
            </RecordFieldGrid>
          </RecordSection>

          <FleetKeysSection v={v} onSave={handleSave} canEdit={canEdit} />

          <RecordSection flat title="Remarks">
            <RecordFieldGrid>
              <AreaField {...p} label="Warranty" field="warrantyRemarks" span="full" />
              <AreaField {...p} label="Internal Remarks" field="remarks1" />
              <AreaField {...p} label="Remarks 2" field="remarks2" gated={false} />
              <AreaField {...p} label="User Remarks" field="userRemarks" span="full" />
            </RecordFieldGrid>
          </RecordSection>
        </div>
      </div>
  );
}
