'use client';

import RecordHeader, { type RecordHeaderMetric } from '@/components/ui/record/RecordHeader';
import RecordSection from '@/components/ui/record/RecordSection';
import { RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import { FLEET_MISSING_TOKENS, joinParts } from '@/lib/display';
import { EditDate } from './FleetInlineEditors';
import { AreaField, EditField, InfoField, SubHeading } from './FleetDetailFields';
import FleetKeysSection from './FleetKeysSection';
import LastServicingField from './LastServicingField';
import { dateWithKm, daysToDueMetric, fleetMissing, s, servicingBadge, servicingIntervalText, vehicleAgeText } from './fleetListing.helpers';
import type { FleetSaveFn, FleetVehicle } from './fleetListingTypes';

interface SectionProps {
  v: FleetVehicle;
  onSave: FleetSaveFn;
  canEdit: (field: string) => boolean;
}

// `gated={false}` marks the editors that have never carried a permission
// gate (spec F1 / R2). This is a presentation change, so their behaviour is
// kept; greying them is a separate, product-approved follow-up.

function DateField({ label, field, v, onSave }: Omit<SectionProps, 'canEdit'> & { label: string; field: string }) {
  return (
    <RecordField label={label}>
      <EditDate label={label} value={s(v[field])} rowId={v.id} field={field} onSave={onSave} showLabel={false} />
    </RecordField>
  );
}

function headerMetrics(v: FleetVehicle): RecordHeaderMetric[] {
  return [
    daysToDueMetric('SVC', v.servicingDaysToDue),
    daysToDueMetric('LTA', v.ltaDaysToDue),
    daysToDueMetric('AVP', v.avpDaysToDue),
  ].filter((m): m is RecordHeaderMetric => m !== null);
}

function OperationsSection({ v, onSave, canEdit, compact = false }: SectionProps & { compact?: boolean }) {
  return (
    <RecordSection title="Operations" bodyClassName={compact ? 'px-3 py-2' : undefined}>
      <RecordFieldGrid cols={2}>
        <EditField label="Workshop" field="workshop" v={v} onSave={onSave} canEdit={canEdit} />
        <EditField label="Accident To" field="accidentTo" v={v} onSave={onSave} canEdit={canEdit} gated={false} />
        <EditField label="Towing Vendor" field="towingVendor" v={v} onSave={onSave} canEdit={canEdit} gated={false} />
        <EditField label="Tow Phone" field="towPhone" v={v} onSave={onSave} canEdit={canEdit} gated={false} />
      </RecordFieldGrid>
    </RecordSection>
  );
}

function ServicingSection({ v, onSave, canEdit }: SectionProps) {
  return (
    <RecordSection title="Servicing" bodyClassName="space-y-4">
      <div>
        <SubHeading>Schedule</SubHeading>
        <RecordFieldGrid cols={3}>
          <InfoField label="Interval" value={servicingIntervalText(v.servicingIntervalMonths, v.servicingIntervalKm)} />
          <LastServicingField v={v} />
          <InfoField label="Next SVC" value={dateWithKm(v.nextServicingDate, v.nextServicingMileage)} />
          <InfoField label="Due Month" value={joinParts([{ value: v.servicingDueMonth }, { value: v.servicingDueYear }], ' ', FLEET_MISSING_TOKENS)} />
          <InfoField label="Work Week" value={v.workWeek} />
        </RecordFieldGrid>
      </div>
      <div>
        <SubHeading>Booking</SubHeading>
        <RecordFieldGrid cols={3}>
          <EditField label="App Booked" field="servicingAppBooked" v={v} onSave={onSave} canEdit={canEdit} />
          <EditField label="Cannot Miss" field="servicingCannotMiss" v={v} onSave={onSave} canEdit={canEdit} gated={false} />
          <EditField label="FMP" field="dpsFmp" v={v} onSave={onSave} canEdit={canEdit} />
        </RecordFieldGrid>
      </div>
    </RecordSection>
  );
}

function InspectionsSection({ v, onSave, canEdit }: SectionProps) {
  return (
    <RecordSection title="Inspections & Compliance">
      <RecordFieldGrid cols={3}>
        <DateField label="LTA Open" field="ltaOpenDate" v={v} onSave={onSave} />
        <DateField label="LTA Due" field="ltaDueDate" v={v} onSave={onSave} />
        <EditField label="LTA Arranged" field="ltaArranged" v={v} onSave={onSave} canEdit={canEdit} />
        <DateField label="AVP Due" field="avpDueDate" v={v} onSave={onSave} />
        <EditField label="VEP Install" field="vepInstall" v={v} onSave={onSave} canEdit={canEdit} />
        <InfoField label="Accident Repair" value={v.accidentRepair} />
        <InfoField label="Vehicle Recall" value={v.vehicleRecall} />
        <InfoField label="Car Track" value={v.withCarTrack} />
        <InfoField label="OBU By" value={v.obuInstallBy} />
        <InfoField label="OBU Number" value={v.obuNumber} />
      </RecordFieldGrid>
    </RecordSection>
  );
}

function RegistrationSection({ v, onSave, canEdit }: SectionProps) {
  return (
    <RecordSection title="Registration & Contract">
      <RecordFieldGrid cols={3}>
        <InfoField label="Reg Date" value={v.regDate} kind="date" />
        <InfoField label="Type" value={v.typeOfVehicle} />
        <InfoField label="Fuel Type" value={v.fuelType} />
        <InfoField label="Age" value={vehicleAgeText(v.ageOfVehicle)} />
        <InfoField label="Contract Start" value={v.contractStartDate} kind="date" />
        <InfoField label="Contract End" value={v.contractEndDate} kind="date" />
        <InfoField label="COE End" value={v.coeEnd} kind="date" />
        <InfoField label="No Repl Clause" value={v.noReplClause} />
        <EditField label="Transport Charges" field="transportCharges" v={v} onSave={onSave} canEdit={canEdit} />
        <EditField label="PIC Contract" field="picContract" v={v} onSave={onSave} canEdit={canEdit} />
      </RecordFieldGrid>
    </RecordSection>
  );
}

function RemarksSection({ v, onSave, canEdit, compact = false }: SectionProps & { compact?: boolean }) {
  return (
    <RecordSection title="Remarks" bodyClassName={compact ? 'px-3 py-2' : undefined}>
      <RecordFieldGrid cols={2}>
        <AreaField label="Warranty" field="warrantyRemarks" v={v} onSave={onSave} canEdit={canEdit} span="full" />
        {!compact && <AreaField label="Internal Remarks" field="remarks1" v={v} onSave={onSave} canEdit={canEdit} />}
        {!compact && <AreaField label="Remarks 2" field="remarks2" v={v} onSave={onSave} canEdit={canEdit} gated={false} />}
        <AreaField label="User Remarks" field="userRemarks" v={v} onSave={onSave} canEdit={canEdit} span="full" />
      </RecordFieldGrid>
    </RecordSection>
  );
}

/**
 * Mobile card expansion — the same sections, kept to the subset the card
 * always showed (Operations; Last/Next SVC, App Booked, FMP; Warranty and
 * User remarks). Identity stays in the card head right above it.
 */
export function FleetMobileDetail({ v, onSave, canEdit }: SectionProps) {
  return (
    <>
      <OperationsSection v={v} onSave={onSave} canEdit={canEdit} compact />
      <RecordSection title="Servicing" bodyClassName="space-y-3 px-3 py-2">
        <RecordFieldGrid cols={2}>
          <LastServicingField v={v} />
          <InfoField label="Next SVC" value={v.nextServicingDate} kind="date" />
        </RecordFieldGrid>
        <RecordFieldGrid cols={2}>
          <EditField label="App Booked" field="servicingAppBooked" v={v} onSave={onSave} canEdit={canEdit} />
          <EditField label="FMP" field="dpsFmp" v={v} onSave={onSave} canEdit={canEdit} />
        </RecordFieldGrid>
      </RecordSection>
      <RemarksSection v={v} onSave={onSave} canEdit={canEdit} compact />
    </>
  );
}

interface FleetDetailBodyProps {
  v: FleetVehicle;
  svcBadge: ReturnType<typeof servicingBadge>;
  handleSave: FleetSaveFn;
  canEdit: (field: string) => boolean;
}

/**
 * Expanded fleet-vehicle detail: identity header, then the six record
 * sections in two columns at `lg`. Presentation only — every editor keeps its
 * field key, permission gate and onSave payload.
 */
export default function FleetDetailBody({ v, svcBadge, handleSave, canEdit }: FleetDetailBodyProps) {
  const plate = s(v.vehicleNumber);
  const props = { v, onSave: handleSave, canEdit };
  return (
    <div className="border-t border-b-2 border-neutral-200 bg-surface-raised px-4 py-5 sm:px-6">
      <RecordHeader
        eyebrow="Vehicle"
        title={plate}
        context={[fleetMissing(v.model) ? null : s(v.model), fleetMissing(v.customerName) ? null : s(v.customerName)]}
        statuses={svcBadge ? [{ label: svcBadge.text, tone: svcBadge.tone, title: 'Servicing status' }] : []}
        metrics={headerMetrics(v)}
        related={plate ? [{ label: 'Vehicle history', href: `/vehicle-history?vehicle=${encodeURIComponent(plate)}` }] : []}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <OperationsSection {...props} />
          <ServicingSection {...props} />
          <InspectionsSection {...props} />
        </div>
        <div className="min-w-0 space-y-4">
          <RegistrationSection {...props} />
          <FleetKeysSection v={v} onSave={handleSave} canEdit={canEdit} />
          <RemarksSection {...props} />
        </div>
      </div>
    </div>
  );
}
