'use client';

import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  uploadBreakdownPhotos,
  uploadOrQueuePhotos,
  type PickedPhoto,
} from '@/lib/mobile/photoUpload';
import { mobileApi, MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { enqueue } from '@/lib/offline/queue';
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
 * Online: POST the sparse wire shape (rich 27-field payload JSON-stuffed into
 * `notes`), then upload photos against the returned report id. Offline: queue
 * the report + photos keyed on the shared `clientReportId` (the server dedupes
 * on it, so a queued replay can't double-post) and resolve with a synthetic
 * success so the caller navigates away.
 */
export function useBreakdownReport({
  assignmentId,
  clientReportId,
  state,
  photos,
  onLocked,
  onSubmitError,
}: {
  assignmentId: string;
  clientReportId: string;
  state: BreakdownFormState;
  photos: PickedPhoto[];
  /** Server already holds a report for this job (409) — lock the form. */
  onLocked: () => void;
  onSubmitError: (message: string) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  return useMutation<ReportResponse, Error>({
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
          const plate = state.vehicleNumber.trim().toUpperCase();
          await uploadOrQueuePhotos(photos, token ?? '', {
            clientReportId,
            ...(plate ? { vehicleNumber: plate } : {}),
          });
        }
        return {
          id: clientReportId,
          assignmentId,
          status: 'QUEUED_OFFLINE',
          createdAt: new Date().toISOString(),
        } satisfies ReportResponse;
      }

      const report = await mobileApi.post<ReportResponse>(reportUrl, reportPayload);

      // Upload photos against the returned report id (optional). Offline-tolerant:
      // a mid-flight drop queues the photo instead of losing it.
      if (photos.length > 0) {
        const token = getMobileToken();
        if (token) {
          const plate = state.vehicleNumber.trim().toUpperCase();
          await uploadBreakdownPhotos(
            photos,
            report.id,
            token,
            plate ? { vehicleNumber: plate } : undefined,
          );
        }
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
