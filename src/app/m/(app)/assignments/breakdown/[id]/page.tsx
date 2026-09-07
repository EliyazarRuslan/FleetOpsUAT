'use client';

import { use, useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobileCheckInGate from '@/components/mobile/MobileCheckInGate';
import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import { type PickedPhoto } from '@/lib/mobile/photoUpload';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import { useLocationStream } from '@/lib/mobile/useLocationStream';
import { useBreakdownCard } from './useBreakdownCard';
import { useBreakdownReport } from './useBreakdownReport';
import { isFormLocked } from './formLock';
import { FormTopNotices, SubmitErrorNotice, SubmitFooter } from './_components/FormChrome';
import BreakdownSection from '@/components/mobile/breakdown/BreakdownSection';
import WorkshopSection from '@/components/mobile/breakdown/WorkshopSection';
import ServiceInfoSection from '@/components/mobile/breakdown/ServiceInfoSection';
import OvertimeSection from '@/components/mobile/breakdown/OvertimeSection';
import {
  INITIAL_BREAKDOWN_STATE,
  sanitizePrefill,
  validateBreakdown,
  type BreakdownFormState,
  type ValidationErrors,
} from '@/components/mobile/breakdown/types';

/**
 * Mobile-web Breakdown / Accident report form.
 *
 * Field-for-field mirror of the native Android `BreakdownFormScreen` (the
 * source of truth). Four sections — Breakdown/Accident, Workshop Information,
 * Service Info, Photos — backed by the 27-field `BreakdownFormState`.
 *
 * Submit flow (mirrors native, adapted for online-only mobile-web):
 *   1. Validate required fields client-side (same set as native `validate`).
 *   2. POST the sparse wire shape to `/api/mobile/assignments/[id]/report`,
 *      stuffing the rich 27-field payload into `notes` as JSON.
 *   3. With the returned report `id`, upload any picked photos.
 *   4. Navigate back to the assignments list.
 *
 * NOTE: the native form runs a debounced live vehicle lookup against
 * `/api/fleet/vehicle-lookup` to auto-fill model/company/CCE. There is no
 * equivalent mobile API endpoint, so the live lookup is intentionally omitted
 * here — we prefill from the assignment card and leave fields editable, except
 * the customer identity (Caller Name / Caller Phone) which is read-only.
 */

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function BreakdownFormPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();

  const [checkedIn, setCheckedIn] = useState(false);
  // Stable client report id for idempotent retry/offline replay — persisted
  // per assignment so a remount (e.g. Android killing the tab after a queued
  // offline submit) reuses the same id instead of minting a new one, which
  // would let a second submit enqueue a second item. Cleared once the report
  // is actually SENT — see useBreakdownReport's onSuccess.
  const clientReportId = useStableClientId(`breakdown:${id}`);
  const [state, setState] = useState<BreakdownFormState>(INITIAL_BREAKDOWN_STATE);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [prefilled, setPrefilled] = useState(false);

  // ── Prefill from the matching assignment card ─────────────────────────
  // Card source: dispatch queue first, shared-pool case fallback second — see
  // useBreakdownCard for the pool rule.
  const cardState = useBreakdownCard(id);
  const { loadingAssignment, breakdownCard } = cardState;
  const vehicleNumber = breakdownCard?.vehicleNumber;

  // Set when the server rejected a submit with 409 (report already exists —
  // the case an offline replay hits). See isFormLocked for the full rule.
  const [serverLocked, setServerLocked] = useState(false);
  const locked = isFormLocked(serverLocked, cardState);

  // Passive location sharing while the breakdown form is open (no Start
  // button here — stream for the page's lifetime; silently no-ops if denied).
  useLocationStream({
    enabled: true,
    vehicle: vehicleNumber ?? null,
    jobId: id,
  });

  // Seed blank fields from the card once it resolves. Adjusting state during
  // render (React's documented prefill pattern) instead of a setState-in-effect
  // — only fills blanks, so it never clobbers anything the user typed (mirrors
  // native `prefillFromAssignment`).
  // Precedence: CCE-entered SRT form (card.prefill, keyed on the desktop
  // Recoveries page before the runner link was sent) → case-level facts.
  if (!prefilled && breakdownCard) {
    setPrefilled(true);
    const cce = sanitizePrefill(breakdownCard.prefill);
    setState((prev) => {
      const merged = { ...prev, ...cce };
      return {
        ...merged,
        vehicleNumber: merged.vehicleNumber || breakdownCard.vehicleNumber,
        model: merged.model || breakdownCard.vehicleModel,
        company: merged.company || (breakdownCard.customerName ?? ''),
        callerName: merged.callerName || (breakdownCard.customerName ?? ''),
        callerPhone: merged.callerPhone || (breakdownCard.customerPhone ?? ''),
        location: merged.location || (breakdownCard.location ?? ''),
        jobType: merged.jobType || breakdownCard.category,
      };
    });
  }

  const handleChange = useCallback(
    <K extends keyof BreakdownFormState>(key: K, value: BreakdownFormState[K]) => {
      setState((prev) => ({ ...prev, [key]: value }));
      // Clear this field's validation error as the user edits it.
      setErrors((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key as keyof ValidationErrors];
        return next;
      });
    },
    [],
  );

  // ── Submit ────────────────────────────────────────────────────────────
  const mutation = useBreakdownReport({
    assignmentId: id,
    clientReportId,
    state,
    photos,
    onLocked: () => setServerLocked(true),
    onSubmitError: setSubmitError,
    onPhotosRejected: (rejected) => {
      setPhotos(rejected.map((r) => r.photo));
      setSubmitError(
        `${rejected.length} photo${rejected.length === 1 ? ' was' : 's were'} refused by the server (too large?). The report was saved; retry or remove the photo${rejected.length === 1 ? '' : 's'}.`,
      );
    },
  });

  const handleSubmit = useCallback(() => {
    if (locked) return;
    if (mutation.isPending) return;
    setSubmitError(null);
    const found = validateBreakdown(state);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setSubmitError('Please complete the required fields.');
      return;
    }
    setErrors({});
    mutation.mutate();
  }, [locked, mutation, state]);

  const submitting = mutation.isPending;
  // Every control on the form reads this — busy OR closed both mean hands off.
  const inputsDisabled = submitting || locked;

  const backButton = (
    <MobileBackButton onClick={() => router.back()} disabled={submitting} />
  );

  // ── Check-in gate ───────────────────────────────────────────────────────
  // Once the prefill query resolves, require a runner check-in before the form.
  // A finished job skips the gate — there is nothing left to check in to; the
  // form renders read-only so the runner can still read what they filed.
  if (!loadingAssignment && !checkedIn && !locked) {
    return (
      <div className="flex flex-1 flex-col bg-[var(--color-cream)]">
        <MobileHeader
          title="Report Breakdown"
          subtitle={vehicleNumber}
          leading={backButton}
        />
        <MobileCheckInGate
          jobId={id}
          jobLabel={vehicleNumber}
          onCheckedIn={() => setCheckedIn(true)}
        />
      </div>
    );
  }

  const showSpinner = loadingAssignment && !prefilled;

  return (
    <div className="flex flex-1 flex-col bg-[var(--color-cream)]">
      <MobileHeader
        title="Report Breakdown"
        subtitle={vehicleNumber}
        leading={backButton}
      />

      {/* Body */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 pb-28">
        <FormTopNotices showSpinner={showSpinner} locked={locked} />

        <section className="card flex flex-col gap-3 p-4">
          <h2 className="label-section text-neutral-600">Breakdown / Accident</h2>
          <BreakdownSection state={state} errors={errors} onChange={handleChange} disabled={inputsDisabled} />
        </section>

        <section className="card flex flex-col gap-3 p-4">
          <h2 className="label-section text-neutral-600">Workshop Information</h2>
          <WorkshopSection state={state} onChange={handleChange} disabled={inputsDisabled} />
        </section>

        <section className="card flex flex-col gap-3 p-4">
          <h2 className="label-section text-neutral-600">Service Info</h2>
          <ServiceInfoSection state={state} onChange={handleChange} disabled={inputsDisabled} />
        </section>

        <OvertimeSection
          state={state}
          errors={errors}
          onChange={handleChange}
          disabled={inputsDisabled}
        />

        {!locked && (
          <section className="card flex flex-col gap-3 p-4">
            <MobilePhotoPicker
              label="Photos"
              value={photos}
              onChange={setPhotos}
              disabled={submitting}
            />
          </section>
        )}

        <SubmitErrorNotice message={submitError} />
      </div>

      {/* Sticky submit footer */}
      <SubmitFooter locked={locked} submitting={submitting} onSubmit={handleSubmit} />
    </div>
  );
}
