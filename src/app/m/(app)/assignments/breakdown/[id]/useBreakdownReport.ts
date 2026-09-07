'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  uploadBreakdownPhotosDetailed,
  uploadOrQueuePhotosDetailed,
  type PickedPhoto,
  type RejectedPhoto,
} from '@/lib/mobile/photoUpload';
import { MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { clearStableClientId } from '@/lib/offline/clientId';
import { todaySg, fmtSgTime } from '@/lib/sgTime';
import { toRichNotes, type BreakdownFormState } from '@/components/mobile/breakdown/types';

export interface ReportResponse {
  id: string;
  assignmentId: string;
  status: string;
  createdAt: string;
}

/**
 * Submit mutation for the Breakdown / Accident report form.
 *
 * The report POST (sparse wire shape, rich 27-field payload JSON-stuffed into
 * `notes`) goes through `submitOrQueue`, which sends it now or queues it
 * (keyed on `clientReportId`, so a queued replay can't double-post) when
 * offline, the fetch fails, or the request times out.
 *
 * Photos follow whichever outcome that produced: if the report was queued,
 * photos are uploaded where possible and queued otherwise, tagged with the
 * shared `clientReportId` so the server links them once the report lands; if
 * the report was sent, photos upload against the returned report id (still
 * offline-tolerant — a mid-flight drop queues the photo instead of losing it).
 * A photo the server permanently refuses (a non-transient 4xx) is reported via
 * `onPhotosRejected` instead of being dropped — the report itself still
 * succeeds (or queues), but `onSuccess` stays on the form so the runner can
 * see the rejected photo and retry or remove it.
 */
export function useBreakdownReport({
  assignmentId,
  clientReportId,
  state,
  photos,
  onLocked,
  onSubmitError,
  onPhotosRejected,
}: {
  assignmentId: string;
  clientReportId: string;
  state: BreakdownFormState;
  photos: PickedPhoto[];
  /** Server already holds a report for this job (409) — lock the form. */
  onLocked: () => void;
  onSubmitError: (message: string) => void;
  /** The server permanently refused one or more photos — keep them in the form. */
  onPhotosRejected: (rejected: RejectedPhoto[]) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  // Set for the duration of onSuccess only when this submit's photo upload had
  // a rejection — the runner needs to see the message and act, so onSuccess
  // must not navigate away in that case.
  const rejectedRef = useRef(false);

  return useMutation<ReportResponse, Error>({
    // The mobile QueryClient leaves mutations in TanStack's default 'online'
    // mode (money-touching actions elsewhere rely on pause + auto-resume).
    // This one queues its own work, so its mutationFn must RUN while offline.
    networkMode: 'offlineFirst',
    mutationFn: async () => {
      const rich = toRichNotes(state, assignmentId);
      const reportUrl = `/api/mobile/assignments/${assignmentId}/report`;
      const reportPayload = {
        assignmentId,
        clientReportId,
        summary: state.breakdownDetails.trim() || state.remarks.trim(),
        severity: state.jobType,
        reportedAt: buildReportedAt(state.activationDate, state.activationTime),
        photoIds: [],
        notes: JSON.stringify(rich),
      };

      // One decision point: send now, or queue when the phone is offline, the
      // fetch fails, or our timeout fires. `clientReportId` is the queue id,
      // so a replay can never double-post.
      const outcome = await submitOrQueue<ReportResponse>({
        id: clientReportId,
        url: reportUrl,
        body: reportPayload,
        kind: 'breakdown-report',
        // If this queues, clear the client id once the queue actually drains
        // it (flushQueue) rather than only on a live send — otherwise a
        // background drain would leave the id stuck, and a fresh mount later
        // would dedupe a genuinely new report onto the now-drained one.
        scope: `breakdown:${assignmentId}`,
      });

      const token = getMobileToken();
      const plate = state.vehicleNumber.trim().toUpperCase();

      rejectedRef.current = false;

      if (outcome.status === 'queued') {
        // No server report id exists yet, so photos go up tagged with the
        // shared clientReportId: the photo endpoint stores them unattached and
        // the report-create reconcile links them once the queued POST lands.
        if (photos.length > 0) {
          const result = await uploadOrQueuePhotosDetailed(photos, token ?? '', {
            clientReportId,
            ...(plate ? { vehicleNumber: plate } : {}),
          });
          if (result.rejected.length > 0) {
            rejectedRef.current = true;
            onPhotosRejected(result.rejected);
          }
        }
        // Synthetic success so onSuccess navigates away.
        return {
          id: clientReportId,
          assignmentId,
          status: 'QUEUED_OFFLINE',
          createdAt: new Date().toISOString(),
        } satisfies ReportResponse;
      }

      const report = outcome.data;

      // Upload photos against the returned report id. Offline-tolerant: a
      // mid-flight drop queues the photo instead of losing it. Symmetric with
      // the queued path above — a missing token also queues rather than
      // dropping the photo (uploadOrQueuePhotosDetailed treats an empty token
      // like offline).
      if (photos.length > 0) {
        const result = await uploadBreakdownPhotosDetailed(
          photos,
          report.id,
          token ?? '',
          plate ? { vehicleNumber: plate } : undefined,
        );
        if (result.rejected.length > 0) {
          rejectedRef.current = true;
          onPhotosRejected(result.rejected);
        }
      }
      return report;
    },
    onSuccess: (data) => {
      // Only clear the stable client id once the report is actually SENT — a
      // queued (offline) outcome must keep it so a later flush attempt still
      // dedupes against the same id. The report exists server-side either
      // way (or is queued to be created), so this cascades from the SENT
      // check alone — a photo rejection alongside a sent report doesn't
      // change whether the id can be cleared.
      if (data.status !== 'QUEUED_OFFLINE') clearStableClientId(`breakdown:${assignmentId}`);
      // The report marks the dispatch COMPLETED server-side, which moves the
      // assignment out of the active list and into the completed tab — drop
      // both ['mobile-assignments'] and ['mobile-assignments', 'completed'].
      void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] });
      // A rejected photo needs the runner to see the message and act — stay
      // on the form instead of navigating away as if everything succeeded.
      if (rejectedRef.current) {
        rejectedRef.current = false;
        return;
      }
      router.replace('/m/assignments');
    },
    onError: (err) => {
      // 409 = the server already holds a report for this job from this runner.
      // Lock the form rather than inviting another attempt.
      if (err instanceof MobileApiError && err.status === 409) onLocked();
      onSubmitError(err.message || 'Failed to submit report. Please try again.');
    },
  });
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
