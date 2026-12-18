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
import PreOpenBlockedCard, { PreOpenWarningNotice } from '@/components/mobile/PreOpenBlockedCard';
import { mobileHoldBlock } from '@/lib/accidents/holdClient';
import { mobilePreOpenBlock, mobilePreOpenWarning } from '@/lib/preopen/holdClient';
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
import RentalAgreementNotice from './RentalAgreementNotice';
import { useRentalAgreement } from '../_lib/useRentalAgreement';
import { AGREEMENT_UPLOADING_MESSAGE } from '../../assignments/detailing/_components/AgreementLinks';
import { AGREEMENT_SIGN_REASON } from '../../assignments/detailing/_lib/nextAction';

/** The hand-out answered 409: the customer must sign the rental agreement first. */
const SIGN_REQUIRED_CODE = 'AGREEMENT_SIGN_REQUIRED';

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

// ── Action bar status ───────────────────────────────────────────────────────────

interface RentalBarStatusInput {
  holdBlock: string | null;
  preOpenBlock: string | null;
  preOpenWarning: string | null;
  error: string;
}

/** Shown beside the confirm button, where the CCR is looking when it is refused. */
function rentalBarStatus({ holdBlock, preOpenBlock, preOpenWarning, error }: RentalBarStatusInput) {
  if (holdBlock) return <AccidentHoldBlockedCard message={holdBlock} />;
  if (preOpenBlock) return <PreOpenBlockedCard message={preOpenBlock} />;
  if (preOpenWarning) return <PreOpenWarningNotice message={preOpenWarning} />;
  if (error) return <FormError message={error} />;
  return null;
}

interface PreOpenWarned {
  message: string;
  next: () => void;
}

interface SubmitAction {
  label: string;
  onClick: (e: React.FormEvent) => void;
  submitting: boolean;
  effect: string;
  /** Held for the rental agreement: the button stays off and says why. */
  heldFor?: string;
}

/** Warn mode swaps the confirm button for Continue once the hand-out is recorded. */
function rentalPrimaryAction(warned: PreOpenWarned | null, submit: SubmitAction) {
  if (warned) return { label: 'Continue', onClick: warned.next, effect: 'The hand-out is recorded.' };
  return {
    label: submit.label,
    onClick: submit.onClick,
    loading: submit.submitting,
    disabled: submit.submitting || submit.heldFor !== undefined,
    effect: submit.heldFor ?? submit.effect,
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
  // Pre-open guard refused the hand-out (block mode; no override on the phone).
  const [preOpenBlock, setPreOpenBlock] = useState<string | null>(null);
  // Warn mode: the hand-out is recorded, the CCR reads the notice, then continues.
  const [preOpenWarned, setPreOpenWarned] = useState<PreOpenWarned | null>(null);
  // Rentals lane: the hand-out is the handover, so the agreement is signed first (D5/D13).
  const agreementJobId = mode === 'check-out' ? presetJobId : '';
  const agreement = useRentalAgreement(agreementJobId);
  const [agreementRequired, setAgreementRequired] = useState(false);
  const agreementHeld = agreementRequired || agreement.toSign;

  function toggleChecklist(key: ChecklistKey) {
    setChecklist((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || preOpenWarned) return;

    if (!vehicleNumber.trim()) {
      setVehicleError('Vehicle number is required.');
      return;
    }
    setVehicleError('');
    setError('');
    setHoldBlock(null);
    setPreOpenBlock(null);
    setSubmitting(true);

    try {
      if (agreementJobId && (await agreement.beforeHandOut()) === 'pending') {
        setError(`${AGREEMENT_UPLOADING_MESSAGE} — check your signal, then try again.`);
        return;
      }
      const token = getMobileToken();
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadRentalPhotos(photos, token, vehicleNumber);
      }

      const parsedMileage = mileage.trim() ? parseInt(mileage, 10) : undefined;

      const res = await mobileApi.post<{ eventId: string; preOpenWarning?: unknown }>(copy.endpoint, {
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

      const receipt = rentalReceipt(copy.title, vehicleNumber, presetDetailNo, photos.length, photoUrls.length);
      const next = () => {
        showReceipt(receipt);
        router.replace(presetJobId ? `/m/rentals?jobId=${encodeURIComponent(presetJobId)}` : '/m/rentals');
      };
      const warning = mobilePreOpenWarning(res);
      if (warning) setPreOpenWarned({ message: warning, next });
      else next();
    } catch (err) {
      if (err instanceof MobileApiError && err.code === SIGN_REQUIRED_CODE) {
        setAgreementRequired(true);
        agreement.recheck();
        return;
      }
      const blocked = mobileHoldBlock(err);
      const preOpenBlocked = mobilePreOpenBlock(err);
      if (blocked) setHoldBlock(blocked);
      else if (preOpenBlocked) setPreOpenBlock(preOpenBlocked);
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
  const barStatus = rentalBarStatus({
    holdBlock,
    preOpenBlock,
    preOpenWarning: preOpenWarned?.message ?? null,
    error,
  });
  const primary = rentalPrimaryAction(preOpenWarned, {
    label: submitting ? 'Recording…' : copy.submitLabel,
    onClick: handleSubmit,
    submitting,
    effect: `${copy.direction}. Needs a connection — photos upload when you confirm.`,
    heldFor: agreementHeld ? AGREEMENT_SIGN_REASON : undefined,
  });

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
          <RentalAgreementNotice jobId={agreementJobId} agreement={agreement} required={agreementRequired} />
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
                setPreOpenBlock(null);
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

        <StickyActionBar status={barStatus} primary={primary} />
      </form>
    </div>
  );
}
