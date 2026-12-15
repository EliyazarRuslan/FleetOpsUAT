'use client';

import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import type { Energy, ReadingInput } from '@/lib/vehicleReadings';
import type { MarkedReading } from '../../_lib/markedReading';
import OdometerReadout from './OdometerReadout';
import ServiceGauge from './ServiceGauge';
import FuelGauge from './FuelGauge';
import BatteryLevel from './BatteryLevel';
import DashboardPhotoField from './DashboardPhotoField';
import { MileageInput, ReadingContext, Step } from './DashboardCheckParts';
import { useDashboardCheckForm } from './useDashboardCheckForm';
import { BACK_TO_BACK_ACTION_LABEL } from '@/lib/backToBack/copy';

/** Back-To-Back on the replacement RETURN check: the third way out. */
export interface BackToBackChoice {
  /** Why it cannot be chosen now (offline: "Back-To-Back needs signal"); null = it can. */
  disabledReason: string | null;
  onChoose: () => void;
}

/** What the sheet hands back: the reading (API body) and the photo to upload. */
export interface DashboardCheck {
  reading: ReadingInput;
  photo: PickedPhoto;
}

interface DashboardCheckSheetProps {
  isOpen: boolean;
  onClose: () => void;
  /** Band eyebrow, e.g. "Start visit · Customer vehicle". */
  eyebrow: string;
  vehicleNumber: string;
  energy: Energy;
  prefill?: MarkedReading | null;
  /** Odometer floor and what it is ("the last servicing mileage" / "the handover reading"). */
  floorKm: number | null;
  floorLabel?: string;
  lastServiceKm: number | null;
  lastServiceDate: string | null;
  nextServiceKm: number | null;
  /** Context tile: an earlier reading (previous visit / at handover). */
  previousKm: number | null;
  previousLabel: string;
  confirmLabel: string;
  busyLabel: string;
  busy: boolean;
  serverError: string;
  onSubmit: (check: DashboardCheck) => void;
  /** Replacement RETURN only: the CCR brought back just the customer's vehicle
   *  — waives this check for the visit. Absent on every other check. */
  onSkipReturn?: () => void;
  /** Replacement RETURN only, when Back-To-Back is allowed: "Replacement not available – Back-To-Back job". */
  backToBack?: BackToBackChoice;
}

/**
 * The dashboard check: odometer, fuel/battery level and a dashboard photo —
 * all three required before the confirm button goes through. Used at visit
 * Start (customer vehicle) and at replacement handover / return. The odometer
 * rolls onto the mechanical readout and the service gauge places it against
 * the fleet service interval.
 */
export default function DashboardCheckSheet(p: DashboardCheckSheetProps) {
  // The held check keeps its prefill while Back-To-Back hides the sheet.
  return <DashboardCheckForm key={p.prefill ? 'marked' : 'manual'} {...p} />;
}

interface CheckSectionProps {
  sheet: DashboardCheckSheetProps;
  form: ReturnType<typeof useDashboardCheckForm>;
}

function DashboardCheckForm(p: DashboardCheckSheetProps) {
  const f = useDashboardCheckForm(p);
  const showMissing = f.attempted && f.missing.length > 0;

  return (
    <Dialog
      isOpen={p.isOpen}
      onClose={p.onClose}
      variant="sheet-bottom"
      // Capped on phones so the body scrolls and the confirm button stays in view.
      className="max-h-[92dvh]"
      ariaLabel={`${p.eyebrow} — dashboard check for ${p.vehicleNumber || 'this vehicle'}`}
      blockBackdropClose={p.busy}
      footer={
        <div className="flex flex-col gap-2">
          {showMissing && (
            <p className="text-center text-xs text-[var(--color-gb-alert)]">Still needed: {f.missing.join(', ')}</p>
          )}
          <div className="flex gap-3">
            <Button type="button" variant="command" size="lg" className="flex-1" onClick={p.onClose} disabled={p.busy}>
              Not now
            </Button>
            <Button type="button" size="lg" className="flex-[2]" onClick={f.submit} disabled={p.busy} loading={p.busy}>
              {p.busy ? p.busyLabel : p.confirmLabel}
            </Button>
          </div>
        </div>
      }
    >
      <div className="relative overflow-hidden border-b-[3px] border-[var(--color-primary)] bg-[var(--color-charcoal)] px-5 pb-5 pt-6 text-[var(--color-surface-raised)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-[radial-gradient(circle,var(--color-primary)_0%,transparent_70%)] opacity-20"
        />
        <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">{p.eyebrow}</p>
        <h2 className="mt-1 font-mono text-2xl font-semibold tracking-tight">{p.vehicleNumber || '—'}</h2>
        <div className="mt-4 flex justify-center">
          <OdometerReadout km={f.km} tone={f.showError ? 'alert' : 'default'} />
        </div>
      </div>

      <CheckDetails sheet={p} form={f} />
    </Dialog>
  );
}

function CheckDetails({ sheet: p, form: f }: CheckSectionProps) {
  return (
    <div className="flex flex-col gap-6 px-5 py-5">
      {/* With Back-To-Back offered, both ways out lead the sheet: at phone
          height the readings would push them below the fold. */}
      {p.backToBack && (
        <div className="flex flex-col gap-4 border-b border-dashed border-[var(--color-warm-border)] pb-5">
          {p.onSkipReturn && <SkipReturnOption onSkip={p.onSkipReturn} busy={p.busy} />}
          <BackToBackOption choice={p.backToBack} busy={p.busy} />
        </div>
      )}

      <CheckSteps sheet={p} form={f} />

      <ReadingContext
        lastServiceKm={p.lastServiceKm}
        lastServiceDate={p.lastServiceDate}
        previousKm={p.previousKm}
        previousLabel={p.previousLabel}
      />

      <ServiceGauge currentKm={f.mileageDone ? f.km : null} lastServiceKm={p.lastServiceKm} nextServiceKm={p.nextServiceKm} />

      {p.serverError && (
        <p role="alert" className="rounded-md border border-[var(--color-gb-alert)]/30 bg-[var(--color-gb-alert-soft)] px-3 py-2 text-xs text-[var(--color-gb-alert)]">
          {p.serverError}
        </p>
      )}

      {p.onSkipReturn && !p.backToBack && (
        <div className="border-t border-dashed border-[var(--color-warm-border)] pt-4">
          <SkipReturnOption onSkip={p.onSkipReturn} busy={p.busy} />
        </div>
      )}
    </div>
  );
}

function CheckSteps({ sheet: p, form: f }: CheckSectionProps) {
  return (
    <>
      {p.prefill && (
        <p className="text-mobile-support text-charcoal">
          Mileage and {f.isEv ? 'battery' : 'fuel'} are from the vehicle marking. Take the dashboard photo to finish.
        </p>
      )}

      <Step n={1} title="Mileage" done={f.mileageDone}>
        <MileageInput
          value={f.input}
          onChange={f.setInput}
          showError={f.showError}
          error={f.mileageError}
          floorKm={p.floorKm}
          floorLabel={p.floorLabel}
        />
      </Step>

      <Step n={2} title={f.isEv ? 'Battery level' : 'Fuel level'} done={f.energyDone}>
        {f.isEv
          ? <BatteryLevel value={f.batteryPct} onChange={f.setBatteryPct} disabled={p.busy} />
          : <FuelGauge value={f.fuelEighths} onChange={f.setFuelEighths} disabled={p.busy} />}
      </Step>

      <Step n={3} title="Dashboard photo" done={f.photo != null}>
        <DashboardPhotoField photo={f.photo} onChange={f.setPhoto} disabled={p.busy} />
      </Step>
    </>
  );
}

/** Replacement RETURN: the CCR brought back only the customer's vehicle. */
function SkipReturnOption({ onSkip, busy }: { onSkip: () => void; busy: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs leading-relaxed text-neutral-500">
        Use this when you brought back only the customer&apos;s vehicle. The return check will be asked on the visit that brings the replacement back.
      </p>
      <Button type="button" variant="secondary" size="md" onClick={onSkip} disabled={busy}>
        Replacement stays with customer
      </Button>
    </div>
  );
}

/** The third way out of the RETURN check: collect the customer's other leased car instead. */
function BackToBackOption({ choice, busy }: { choice: BackToBackChoice; busy: boolean }) {
  const reasonId = 'back-to-back-choice-reason';
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs leading-relaxed text-neutral-500">
        Use this when the replacement is not here. You collect the customer&apos;s other leased car instead.
      </p>
      <Button
        type="button"
        variant="secondary"
        size="md"
        className="min-h-11"
        onClick={choice.onChoose}
        disabled={busy || choice.disabledReason !== null}
        aria-describedby={choice.disabledReason ? reasonId : undefined}
      >
        {BACK_TO_BACK_ACTION_LABEL}
      </Button>
      {choice.disabledReason && (
        <p id={reasonId} className="text-xs font-medium text-[var(--status-warning-fg)]">{choice.disabledReason}</p>
      )}
    </div>
  );
}
