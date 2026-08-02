'use client';

import { use, useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileCheckInGate from '@/components/mobile/MobileCheckInGate';
import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import {
  uploadBreakdownPhotos,
  uploadOrQueuePhotos,
  type PickedPhoto,
} from '@/lib/mobile/photoUpload';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError, getMobileToken, genId } from '@/lib/mobile/client';
import { enqueue } from '@/lib/offline/queue';
import { todaySg, fmtSgTime } from '@/lib/sgTime';
import { useLocationStream } from '@/lib/mobile/useLocationStream';
import type { AssignmentCard, BreakdownCard } from '@/lib/mobile/types';
import { cn } from '@/lib/utils';
import BreakdownSection from '@/components/mobile/breakdown/BreakdownSection';
import WorkshopSection from '@/components/mobile/breakdown/WorkshopSection';
import ServiceInfoSection from '@/components/mobile/breakdown/ServiceInfoSection';
import {
  INITIAL_BREAKDOWN_STATE,
  sanitizePrefill,
  toRichNotes,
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

interface ReportResponse {
  id: string;
  assignmentId: string;
  status: string;
  createdAt: string;
}

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function BreakdownFormPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();

  const [checkedIn, setCheckedIn] = useState(false);
  // Stable client report id for idempotent retry/offline replay — generated
  // once on mount; the server dedupes on it so a queued replay can't double-post.
  const [clientReportId] = useState<string>(() => genId());
  const [state, setState] = useState<BreakdownFormState>(INITIAL_BREAKDOWN_STATE);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [prefilled, setPrefilled] = useState(false);

  // ── Prefill from the matching assignment card ─────────────────────────
  const { data: assignments, isLoading: loadingAssignment } = useQuery<AssignmentCard[], Error>({
    queryKey: ['mobile-assignments'],
    queryFn: ({ signal }) => mobileApi.get<AssignmentCard[]>('/api/mobile/assignments', signal),
    staleTime: 30_000,
    retry: (count, err) => {
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });

  const breakdownCard = useMemo<BreakdownCard | null>(() => {
    const match = assignments?.find((a) => a.id === id);
    return match && match.type === 'BREAKDOWN' ? match : null;
  }, [assignments, id]);

  // Once the report is filed the job is done and the form closes to this
  // runner. Two ways we learn that:
  //  - the queue loaded and this job is no longer on it (submitting the report
  //    completes the dispatch, which drops the card) — positive knowledge, so
  //    an offline load with no queue data at all leaves the form open; and
  //  - the server rejected a submit with 409 because a report already exists
  //    (the case an offline replay hits).
  const [serverLocked, setServerLocked] = useState(false);
  const locked = serverLocked || (assignments != null && !breakdownCard);

  // Passive location sharing while the breakdown form is open (no Start
  // button here — stream for the page's lifetime; silently no-ops if denied).
  useLocationStream({
    enabled: true,
    vehicle: breakdownCard?.vehicleNumber ?? null,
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
  const mutation = useMutation<ReportResponse, Error>({
    mutationFn: async () => {
      const rich = toRichNotes(state, id);
      const reportUrl = `/api/mobile/assignments/${id}/report`;
      const reportPayload = {
        assignmentId: id,
        clientReportId,
        summary: state.breakdownDetails.trim() || state.remarks.trim(),
        severity: state.jobType,
        reportedAt: buildReportedAt(state.activationDate, state.activationTime),
        photoIds: [],
        notes: JSON.stringify(rich),
      };

      // Offline: queue the report (clientReportId dedupes server-side) and the
      // photos (keyed to the eventual report via reportId once it exists is not
      // possible here — they upload standalone and sync independently), then
      // resolve with a synthetic success so onSuccess navigates away.
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueue({
          id: clientReportId,
          url: reportUrl,
          method: 'POST',
          kind: 'breakdown-report',
          createdAt: Date.now(),
          body: reportPayload,
        });
        // Queue any photos too, tagged with the shared clientReportId. No
        // server report id exists yet, so on replay they hit /api/mobile/photos
        // carrying clientReportId: the endpoint stores each tagged-but-unattached
        // (under `unlinked/`), and the report-create reconcile links them once
        // the queued report POST lands — closing the offline unlinking gap.
        if (photos.length > 0) {
          const token = getMobileToken();
          await uploadOrQueuePhotos(photos, token ?? '', { clientReportId });
        }
        return {
          id: clientReportId,
          assignmentId: id,
          status: 'QUEUED_OFFLINE',
          createdAt: new Date().toISOString(),
        } satisfies ReportResponse;
      }

      const report = await mobileApi.post<ReportResponse>(reportUrl, reportPayload);

      // Upload photos against the returned report id (optional). Offline-tolerant:
      // a mid-flight drop queues the photo instead of losing it.
      if (photos.length > 0) {
        const token = getMobileToken();
        if (token) await uploadBreakdownPhotos(photos, report.id, token);
      }
      return report;
    },
    onSuccess: () => {
      // The report marks the dispatch COMPLETED server-side, which moves the
      // assignment out of the active list and into the completed tab — drop
      // both ['mobile-assignments'] and ['mobile-assignments', 'completed'].
      void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] });
      router.replace('/m/assignments');
    },
    onError: (err) => {
      // 409 = the server already holds a report for this job from this runner.
      // Lock the form rather than inviting another attempt.
      if (err instanceof MobileApiError && err.status === 409) setServerLocked(true);
      setSubmitError(err.message || 'Failed to submit report. Please try again.');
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
    <button
      type="button"
      onClick={() => router.back()}
      disabled={submitting}
      aria-label="Back"
      className="-ml-1 flex size-10 items-center justify-center rounded-lg text-neutral-700 transition-colors hover:bg-[var(--color-primary-50)] disabled:opacity-50"
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
    </button>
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
          subtitle={breakdownCard?.vehicleNumber}
          leading={backButton}
        />
        <MobileCheckInGate
          jobId={id}
          jobLabel={breakdownCard?.vehicleNumber}
          onCheckedIn={() => setCheckedIn(true)}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col bg-[var(--color-cream)]">
      <MobileHeader
        title="Report Breakdown"
        subtitle={breakdownCard?.vehicleNumber}
        leading={backButton}
      />

      {/* Body */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 pb-28">
        {loadingAssignment && !prefilled ? (
          <div className="flex items-center justify-center py-10">
            <Spinner size="lg" />
          </div>
        ) : null}

        {locked && (
          <p
            role="status"
            className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2.5 text-sm font-medium text-[#15803D]"
          >
            This job is completed — the form is read-only. Ask the CCE to reopen it if
            anything needs to change.
          </p>
        )}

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

        {submitError && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
            {submitError}
          </p>
        )}
      </div>

      {/* Sticky submit footer */}
      <div
        className={cn(
          'sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur',
        )}
      >
        {locked ? (
          <output className="flex min-h-[48px] w-full items-center justify-center rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 text-sm font-medium text-[#15803D]">
            Report submitted
          </output>
        ) : (
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            loading={submitting}
            disabled={submitting}
            onClick={handleSubmit}
          >
            Submit Report
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Compose an ISO-8601 reported-at timestamp from the activation date/time,
 * defaulting either component to "now" — mirrors native `buildReportedAt`.
 */
function buildReportedAt(date: string, time: string): string {
  const now = new Date();
  const day = date || todaySg(now);
  const clock = time || fmtSgTime(now);
  // The runner enters Singapore wall-clock time, so the offset is stated
  // rather than left to whatever zone the device happens to be in.
  const composed = new Date(`${day}T${clock}:00+08:00`);
  return Number.isNaN(composed.getTime()) ? now.toISOString() : composed.toISOString();
}
