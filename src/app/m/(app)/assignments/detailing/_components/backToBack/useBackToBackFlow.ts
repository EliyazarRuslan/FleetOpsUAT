'use client';

import { useState } from 'react';
import { getMobileToken } from '@/lib/mobile/client';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import { clearStableClientId } from '@/lib/offline/clientId';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import { BACK_TO_BACK_REASON_TEXT_REQUIRED, reasonNeedsText } from '@/lib/backToBack/reasons';
import type { BackToBackReasonCode } from '@/lib/backToBack/types';
import { uploadDetailingPhotosDetailed } from '../../_lib/uploadDetailingPhotos';
import { backToBackErrorText, isExpectedFailure, postBackToBack, type BackToBackConfirmBody, type BackToBackConfirmed, type EligibleVehicle } from './backToBackApi';

export type BackToBackStep = 'pick' | 'reason' | 'confirm';

export const REASON_REQUIRED = 'Pick a reason.';
export const PHOTO_NOT_SENT = 'The photo could not be sent. Try again, or remove it.';
const CONFIRM_FAILED = 'Back-To-Back could not be saved. Try again.';

/** Stored file URLs must be ours (^/uploads/), never a path that climbs out. */
const UPLOAD_URL = /^\/uploads\/[A-Za-z0-9/_.-]+$/;
const isUploadUrl = (url: string | undefined): url is string => Boolean(url && UPLOAD_URL.test(url) && !url.includes('..'));

export interface ReasonDraft {
  reason: BackToBackReasonCode | '';
  reasonText: string;
  remark: string;
  photo: PickedPhoto | null;
}

export const EMPTY_REASON: ReasonDraft = { reason: '', reasonText: '', remark: '', photo: null };

/** Why the reason step cannot go on, or null. Other needs its text. */
export function reasonError(d: ReasonDraft): string | null {
  if (!d.reason) return REASON_REQUIRED;
  if (reasonNeedsText(d.reason) && !d.reasonText.trim()) return BACK_TO_BACK_REASON_TEXT_REQUIRED;
  return null;
}

export const backToBackClientScope = (jobId: string) => `back-to-back:${jobId}`;

interface FlowArgs {
  jobId: string;
  /** R's plate — the optional photo is filed under it. */
  customerVehicle: string;
  /** Extra confirm body: the Return press's major-job claim stamp. */
  extraBody: () => Pick<BackToBackConfirmBody, 'numberOfDetail' | 'majorJobClaim'>;
  /** `plate` = B as the server stored it (a replay may differ from this pick). */
  onConfirmed: (result: BackToBackConfirmed & { plate: string }) => void;
}

/** The optional photo, uploaded now (the confirm needs signal anyway). Only a live /uploads/ URL is sent. */
async function uploadedPhotoUrl(photo: PickedPhoto | null, a: FlowArgs): Promise<string | null | 'failed'> {
  if (!photo) return null;
  const token = getMobileToken();
  if (!token) return 'failed';
  const res = await uploadDetailingPhotosDetailed([photo], token, a.customerVehicle, a.jobId);
  const url = res.urls[0];
  return isUploadUrl(url) ? url : 'failed';
}

function confirmBody(vehicle: EligibleVehicle, d: ReasonDraft, photoUrl: string | null, clientRequestId: string, a: FlowArgs): BackToBackConfirmBody {
  const reasonText = d.reasonText.trim();
  const remark = d.remark.trim();
  return {
    plate: vehicle.plate,
    reason: d.reason as BackToBackReasonCode,
    ...(reasonNeedsText(d.reason as BackToBackReasonCode) && reasonText ? { reasonText } : {}),
    ...(remark ? { remark } : {}),
    ...(photoUrl ? { photoUrl } : {}),
    clientRequestId,
    ...a.extraBody(),
  };
}

/**
 * The Back-To-Back sheet's steps: pick Vehicle B → why → confirm. The confirm
 * carries a stable request id (a retry replays the same Back-To-Back) that is
 * cleared once it went through.
 */
export function useBackToBackFlow(a: FlowArgs) {
  const scope = backToBackClientScope(a.jobId);
  const clientRequestId = useStableClientId(scope);
  const [step, setStep] = useState<BackToBackStep>('pick');
  const [vehicle, setVehicle] = useState<EligibleVehicle | null>(null);
  /** Who A stays with, as the server will store it (from the eligible list). */
  const [company, setCompany] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReasonDraft>(EMPTY_REASON);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const pick = (v: EligibleVehicle, serverCompany: string | null = null) => {
    setVehicle(v);
    setCompany(serverCompany);
    setError('');
    setStep('reason');
  };
  const toConfirm = () => {
    setAttempted(true);
    if (!reasonError(draft)) setStep('confirm');
  };
  const back = () => {
    setError('');
    setStep((s) => (s === 'confirm' ? 'reason' : 'pick'));
  };

  async function submit() {
    if (!vehicle || submitting || reasonError(draft)) return;
    setSubmitting(true);
    setError('');
    try {
      const photoUrl = await uploadedPhotoUrl(draft.photo, a);
      if (photoUrl === 'failed') {
        setError(PHOTO_NOT_SENT);
        return;
      }
      const result = await postBackToBack(a.jobId, confirmBody(vehicle, draft, photoUrl, clientRequestId, a));
      clearStableClientId(scope);
      a.onConfirmed({ ...result, plate: result.actualVehicle?.trim() || vehicle.plate });
    } catch (err) {
      if (!isExpectedFailure(err)) console.error('[back-to-back] confirm failed', err);
      setError(backToBackErrorText(err, CONFIRM_FAILED));
    } finally {
      setSubmitting(false);
    }
  }

  return {
    step, vehicle, company, draft, setDraft, attempted, submitting, error,
    reasonError: attempted ? reasonError(draft) : null,
    pick, toConfirm, back, submit: () => void submit(),
  };
}
