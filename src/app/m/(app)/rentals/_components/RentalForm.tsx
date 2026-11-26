'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobilePhotoPicker, { type PickedPhoto } from '@/components/mobile/MobilePhotoPicker';
import FormSection from '@/components/mobile/kit/FormSection';
import ModeBanner from '@/components/mobile/kit/ModeBanner';
import SectionJumpList from '@/components/mobile/kit/SectionJumpList';
import StickyActionBar from '@/components/mobile/kit/StickyActionBar';
import Textarea from '@/components/ui/textarea';
import { mobileApi, MobileApiError, getMobileToken } from '@/lib/mobile/client';
import AccidentHoldBlockedCard from '@/components/mobile/AccidentHoldBlockedCard';
import { mobileHoldBlock } from '@/lib/accidents/holdClient';
import { showReceipt } from '@/lib/mobile/receiptStore';
import type { CompletionReceipt } from '@/lib/mobile/receipt';
import {
  EMPTY_CHECKLIST,
  RENTAL_MODE,
  rentalSections,
  type ChecklistKey,
  type ChecklistState,
  type RentalMode,
} from '../_lib/rentalModes';
import { ConditionChecklist, CustomerConfirmation, FormError, ReadingsFields, VehicleStep } from './RentalSections';

// ── Photo upload (no report id — generic /uploads/ endpoint) ───────────────────

async function uploadRentalPhotos(
  photos: PickedPhoto[],
  token: string,
  vehicleNumber: string,
): Promise<string[]> {
  const results = await Promise.all(
    photos.map(async (p) => {
      const form = new FormData();
      form.append('photo', p.file);
      const plate = vehicleNumber.trim().toUpperCase();
      if (plate) form.append('vehicleNumber', plate);
      const res = await fetch('/api/mobile/photos', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!res.ok) return null;
      const json = await res.json().catch(() => null);
      return json?.success ? (json.data as string) : null;
    }),
  );
  return results.filter((u): u is string => u !== null);
}

// ── Receipt ─────────────────────────────────────────────────────────────────────

/**
 * Online-only flow: a photo that failed to upload was not kept — the receipt
 * says so rather than implying every picked photo arrived.
 */
function rentalReceipt(title: string, plate: string, detailNo: string, picked: number, uploaded: number): CompletionReceipt {
  return {
    title,
    plate: plate.trim().toUpperCase() || null,
    jobRef: detailNo || null,
    visit: null,
    submittedAt: Date.now(),
    work: 'submitted',
    evidence: { received: uploaded, onPhone: 0, needsRetry: 0, lost: Math.max(0, picked - uploaded) },
    evidenceMatch: [],
    job: null,
    claim: null,
    showOn: '/m/rentals',
  };
}

// ── Props ──────────────────────────────────────────────────────────────────────

interface RentalFormProps {
  mode: RentalMode;
}

// ── Component ───────────────────────────────────────────────────────────────────

export default function RentalForm({ mode }: RentalFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const copy = RENTAL_MODE[mode];

  const presetVehicle = searchParams.get('vehicle')?.trim().toUpperCase() ?? '';
  const presetDetailNo = searchParams.get('detailNo')?.trim() ?? '';
  const presetJobId = searchParams.get('jobId')?.trim() ?? '';

  const [vehicleNumber, setVehicleNumber] = useState(presetVehicle);
  const [mileage, setMileage] = useState('');
  const [fuelLevel, setFuelLevel] = useState('');
  const [checklist, setChecklist] = useState<ChecklistState>(EMPTY_CHECKLIST);
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [customerConfirmed, setCustomerConfirmed] = useState(false);
  const [customerName, setCustomerName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [vehicleError, setVehicleError] = useState('');
  // Accident booking guard refused the hand-out (no override on the phone).
  const [holdBlock, setHoldBlock] = useState<string | null>(null);

  function toggleChecklist(key: ChecklistKey) {
    setChecklist((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    if (!vehicleNumber.trim()) {
      setVehicleError('Vehicle number is required.');
      return;
    }
    setVehicleError('');
    setError('');
    setHoldBlock(null);
    setSubmitting(true);

    try {
      const token = getMobileToken();
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadRentalPhotos(photos, token, vehicleNumber);
      }

      const parsedMileage = mileage.trim() ? parseInt(mileage, 10) : undefined;

      await mobileApi.post<{ eventId: string }>(copy.endpoint, {
        vehicleNumber: vehicleNumber.trim(),
        bookingId: presetJobId || undefined,
        mileage: Number.isFinite(parsedMileage) ? parsedMileage : undefined,
        fuelLevel: fuelLevel || undefined,
        checklist,
        notes: notes.trim() || undefined,
        photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
        customerConfirmed,
        customerName: customerName.trim() || undefined,
        ...(mode === 'check-in' && presetJobId
          ? { moveToIdle: true, detailingJobId: presetJobId }
          : {}),
      });

      showReceipt(rentalReceipt(copy.title, vehicleNumber, presetDetailNo, photos.length, photoUrls.length));
      router.replace(presetJobId ? `/m/rentals?jobId=${encodeURIComponent(presetJobId)}` : '/m/rentals');
    } catch (err) {
      const blocked = mobileHoldBlock(err);
      if (blocked) setHoldBlock(blocked);
      else setError(err instanceof MobileApiError ? err.message : 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const sections = rentalSections({
    vehicleNumber,
    mileage,
    fuelLevel,
    checklist,
    photos: photos.length,
    customerName,
    customerConfirmed,
  });
  const section = (id: string) => sections.find((x) => x.id === id) ?? sections[0];
  // Shown beside the confirm button, where the CCR is looking when it is refused.
  const barStatus = holdBlock ? <AccidentHoldBlockedCard message={holdBlock} /> : error ? <FormError message={error} /> : null;

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title={copy.title}
        subtitle={copy.direction}
        leading={<MobileBackButton onClick={() => router.back()} label="Go back" />}
      />

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto" noValidate>
        <div className="mx-auto flex max-w-lg md:max-w-none flex-col gap-3 px-4 py-4">
          <ModeBanner title={copy.banner} tone={mode === 'check-out' ? 'info' : 'success'}>
            {copy.bannerDetail}
          </ModeBanner>
          <SectionJumpList sections={sections} />

          <FormSection {...section('rental-vehicle')} defaultOpen summary={vehicleNumber || null}>
            <VehicleStep
              presetVehicle={presetVehicle}
              presetDetailNo={presetDetailNo}
              vehicleNumber={vehicleNumber}
              vehicleError={vehicleError}
              onChange={(v) => {
                setVehicleNumber(v);
                setHoldBlock(null);
                if (vehicleError) setVehicleError('');
              }}
            />
          </FormSection>

          <FormSection {...section('rental-readings')} defaultOpen>
            <ReadingsFields mileage={mileage} fuelLevel={fuelLevel} onMileage={setMileage} onFuel={setFuelLevel} />
          </FormSection>

          <FormSection {...section('rental-condition')} defaultOpen>
            <ConditionChecklist checklist={checklist} onToggle={toggleChecklist} />
          </FormSection>

          <FormSection id="rental-notes" title="Notes" status={notes.trim() ? 'complete' : 'optional'} defaultOpen>
            <Textarea
              label="Remarks"
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Damage, missing items or handover notes…"
            />
          </FormSection>

          <FormSection {...section('rental-photos')} defaultOpen>
            <MobilePhotoPicker label="Vehicle photos" value={photos} onChange={setPhotos} disabled={submitting} />
          </FormSection>

          <FormSection {...section('rental-customer')} defaultOpen>
            <CustomerConfirmation
              prompt={copy.confirmPrompt}
              customerName={customerName}
              customerConfirmed={customerConfirmed}
              onName={setCustomerName}
              onConfirmed={setCustomerConfirmed}
            />
          </FormSection>
        </div>

        <StickyActionBar
          status={barStatus}
          primary={{
            label: submitting ? 'Recording…' : copy.submitLabel,
            onClick: handleSubmit,
            loading: submitting,
            disabled: submitting,
            effect: `${copy.direction}. Needs a connection — photos upload when you confirm.`,
          }}
        />
      </form>
    </div>
  );
}
