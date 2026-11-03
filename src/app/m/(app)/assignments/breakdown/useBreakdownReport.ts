'use client';

import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  rejectedPhotoMessage,
  uploadBreakdownPhotosDetailed,
  uploadOrQueuePhotosDetailed,
  type PhotoUploadResult,
  type PickedPhoto,
} from '@/lib/mobile/photoUpload';
import { breakdownReceipt } from './_lib/breakdownReceipt';
import { showReceipt } from '@/lib/mobile/receiptStore';
import { MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { setFlash } from '@/lib/mobile/flash';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { clearStableClientId } from '@/lib/offline/clientId';
import { todaySg, fmtSgTime } from '@/lib/sgTime';
import { toRichNotes, type BreakdownFormState } from '@/components/mobile/breakdown/types';

export interface ReportResponse {
  id: string;
  assignmentId: string;
  status: string;
  createdAt: string;
  /** Set when a photo for this report was durably parked under Sync — read once by `onSuccess` to flash the destination screen, then discarded. */
  rejectedPhotoFlash?: string;
  /** Photo outcome of this submit — read once by `onSuccess` for the receipt. */
  photoTally?: PhotoUploadResult;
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
 * A photo the server permanently refuses is durably parked under `/m/sync`
 * (see `photoUpload.ts`) rather than held in this form's state — a tab kill
 * would otherwise lose it — so the submit still navigates away as normal; a
 * `console.warn` notes the refusal for diagnostics.
 */
export function useBreakdownReport({
  assignmentId,
  clientReportId,
  jobRef = null,
  state,
  photos,
  onLocked,
  onSubmitError,
}: {
  assignmentId: string;
  /** Card job number, for the receipt only. */
  jobRef?: string | null;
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

      if (outcome.status === 'queued') {
        // No server report id exists yet, so photos go up tagged with the
        // shared clientReportId: the photo endpoint stores them unattached and
        // the report-create reconcile links them once the queued POST lands.
        let rejectedFlash: string | undefined;
        let photoTally: PhotoUploadResult | undefined;
        if (photos.length > 0) {
          const result = await uploadOrQueuePhotosDetailed(photos, token ?? '', {
            clientReportId,
            ...(plate ? { vehicleNumber: plate } : {}),
          });
          photoTally = result;
          if (result.rejected.length > 0) {
            console.warn(
              `[breakdown report] ${result.rejected.length} photo(s) refused — parked under Sync (needs attention)`,
            );
            rejectedFlash = rejectedPhotoMessage(result.rejected);
          }
        }
        // Synthetic success so onSuccess navigates away.
        return {
          id: clientReportId,
          assignmentId,
          status: 'QUEUED_OFFLINE',
          createdAt: new Date().toISOString(),
          rejectedPhotoFlash: rejectedFlash,
          photoTally,
        } satisfies ReportResponse;
      }

      if (outcome.status === 'conflict') {
        // Unreachable in practice — this submit never sets `conflictOn409`
        // — but `SubmitOutcome` carries the variant regardless, so this
        // narrows the type before `.data` below and gives a clear failure
        // if that assumption is ever wrong.
        throw new MobileApiError('Report submission conflict — please retry', 409);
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
          console.warn(
            `[breakdown report] ${result.rejected.length} photo(s) refused — parked under Sync (needs attention)`,
          );
          return { ...report, rejectedPhotoFlash: rejectedPhotoMessage(result.rejected), photoTally: result } satisfies ReportResponse;
        }
        return { ...report, photoTally: result } satisfies ReportResponse;
      }
      return report;
    },
    onSuccess: (data) => {
      // Only clear the stable client id once the report is actually SENT — a
      // queued (offline) outcome must keep it so a later flush attempt still
      // dedupes against the same id.
      if (data.status !== 'QUEUED_OFFLINE') clearStableClientId(`breakdown:${assignmentId}`);
      // The report marks the dispatch COMPLETED server-side, which moves the
      // assignment out of the active list and into the completed tab — drop
      // both ['mobile-assignments'] and ['mobile-assignments', 'completed'].
      void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] });
      if (data.rejectedPhotoFlash) setFlash(data.rejectedPhotoFlash, 'warning');
      showReceipt(breakdownReceipt({ data, clientReportId, jobRef, plate: state.vehicleNumber, picked: photos.length, submittedAt: Date.now() }));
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
