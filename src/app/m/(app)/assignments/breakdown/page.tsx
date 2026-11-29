'use client';

import { useCallback, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobileCheckInGate from '@/components/mobile/MobileCheckInGate';
import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import { type PickedPhoto } from '@/lib/mobile/photoUpload';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import { useLocationStream } from '@/lib/mobile/useLocationStream';
import { useBreakdownCard } from './useBreakdownCard';
import { useBreakdownReport } from './useBreakdownReport';
import { useFormRules } from '@/lib/mobile/useFormRules';
import { useOnline } from '@/lib/mobile/useOnline';
import { useFleetPlates } from '../../recoveries/new/_components/useFleetPlates';
import { useBreakdownAutofill } from './_lib/useBreakdownAutofill';
import WorkshopInfoCard from '@/components/mobile/WorkshopInfoCard';
import { isFormLocked } from './formLock';
import { BreakdownActionBar, BreakdownHeader, BreakdownSection, FormTopNotices } from './_components/FormChrome';
import { breakdownRequiredHint, deriveBreakdownSections } from './_lib/breakdownSections';
import BreakdownFields from '@/components/mobile/breakdown/BreakdownSection';
import WorkshopSection from '@/components/mobile/breakdown/WorkshopSection';
import ServiceInfoSection from '@/components/mobile/breakdown/ServiceInfoSection';
import OvertimeFields, { type OvertimeField } from '@/components/mobile/OvertimeFields';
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
 * Fields prefill from the assignment card and stay editable, except the
 * customer identity (Caller Name / Caller Phone) which is read-only. Typing a
 * Vehicle Number also runs the debounced fleet lookup the New Recovery Job
 * form uses (`useBreakdownAutofill`): it fills an untouched Model and Company,
 * shows the read-only Workshop information under the plate (Workshop itself
 * is left for the SRT to pick), and shows the Replacement Vehicle's model
 * under its plate.
 */

/** Overtime field key → the BreakdownFormState key it writes. */
const OVERTIME_KEYS: Record<OvertimeField, keyof BreakdownFormState> = {
  start: 'overtimeStart',
  end: 'overtimeEnd',
  reason: 'overtimeReason',
};

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function BreakdownFormPage() {
  // Record id lives in the query string (?id=) so this route is a single
  // static page the service worker precaches — see src/lib/mobile/routes.ts.
  const id = useSearchParams().get('id') ?? '';
  const router = useRouter();
  const formRules = useFormRules();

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

  const online = useOnline();
  const { lookup: lookupFleetPlate } = useFleetPlates();
  const { replacementModel, workshopInfo, plateFound } = useBreakdownAutofill(state, setState, {
    online,
    lookupPlate: lookupFleetPlate,
    locked,
  });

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
    jobRef: breakdownCard?.jobRef ?? null,
    state,
    photos,
    onLocked: () => setServerLocked(true),
    onSubmitError: setSubmitError,
  });

  const handleSubmit = useCallback(() => {
    if (locked) return;
    if (mutation.isPending) return;
    setSubmitError(null);
    const found = validateBreakdown(state, formRules);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setSubmitError('Please complete the required fields.');
      return;
    }
    setErrors({});
    mutation.mutate();
  }, [locked, mutation, state, formRules]);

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
        <MobileHeader title="Report Breakdown" leading={backButton} />
        {breakdownCard && (
          <div className="px-4 pt-4">
            <BreakdownHeader state={state} card={breakdownCard} checkedIn={false} locked={false} />
          </div>
        )}
        <MobileCheckInGate
          jobId={id}
          jobLabel={vehicleNumber}
          onCheckedIn={() => setCheckedIn(true)}
        />
      </div>
    );
  }

  const showSpinner = loadingAssignment && !prefilled;
  const sectionInput = { state, errors, rules: formRules, locked, photosPicked: photos.length };
  const sections = deriveBreakdownSections(sectionInput);

  return (
    <div className="flex flex-1 flex-col bg-[var(--color-cream)]">
      <MobileHeader
        title="Report Breakdown"
        leading={backButton}
      />

      {/* Body — the immediate task first; workshop / service / overtime on demand. */}
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 pb-28">
        <BreakdownHeader state={state} card={breakdownCard} checkedIn={checkedIn} locked={locked} />
        <FormTopNotices showSpinner={showSpinner} locked={locked} />

        <BreakdownSection id="incident" view={sections.incident}>
          <div className="flex flex-col gap-3">
            <BreakdownFields
              state={state}
              errors={errors}
              rules={formRules}
              onChange={handleChange}
              disabled={inputsDisabled}
              replacementModel={replacementModel}
              vehicleInfo={<WorkshopInfoCard info={workshopInfo} plateFound={plateFound} online={online} />}
            />
          </div>
        </BreakdownSection>

        <BreakdownSection id="workshop" view={sections.workshop}>
          <div className="flex flex-col gap-3">
            <WorkshopSection state={state} errors={errors} rules={formRules} onChange={handleChange} disabled={inputsDisabled} />
          </div>
        </BreakdownSection>

        <BreakdownSection id="service" view={sections.service}>
          <div className="flex flex-col gap-3">
            <ServiceInfoSection state={state} onChange={handleChange} disabled={inputsDisabled} />
          </div>
        </BreakdownSection>

        <BreakdownSection id="overtime" view={sections.overtime}>
          <OvertimeFields
            start={state.overtimeStart}
            end={state.overtimeEnd}
            reason={state.overtimeReason}
            onChange={(field, value) => handleChange(OVERTIME_KEYS[field], value)}
            disabled={inputsDisabled}
            error={errors.overtimeStart}
          />
        </BreakdownSection>

        {!locked && (
          <BreakdownSection id="photos" view={sections.photos}>
            <MobilePhotoPicker
              label="Photos"
              value={photos}
              onChange={setPhotos}
              disabled={submitting}
            />
          </BreakdownSection>
        )}
      </div>

      <BreakdownActionBar
        locked={locked}
        submitting={submitting}
        submitError={submitError}
        requiredHint={breakdownRequiredHint(sectionInput)}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
