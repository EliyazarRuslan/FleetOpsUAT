'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import { mobileApi, MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { mobilePreOpenBlock, mobilePreOpenWarning } from '@/lib/preopen/holdClient';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import type { GuardedActionOptions } from './useReplacementChecks';
import { uploadDetailingPhotos } from './uploadDetailingPhotos';
import { patchCurrentPair } from './visitPairs';

/** Request-body flag for Return / Completed Job: the replacement stays with
 *  the customer on this visit (card said so, or the CCR just declared it on
 *  the RETURN sheet — the guard hands the final value to the action). */
export function replacementStaysOutBody(o?: GuardedActionOptions): { replacementStaysOut?: true } {
  return o?.replacementStaysOut ? { replacementStaysOut: true } : {};
}

const errorText = (err: unknown, fallback: string) => (err instanceof MobileApiError ? err.message : fallback);

/** Delivered held for the rental agreement: its signature is still on the phone, or the server wants one. */
export type AgreementHold = 'uploading' | 'required';

const AGREEMENT_HOLD_CODES: Readonly<Record<string, AgreementHold>> = {
  SIGNATURE_PENDING: 'uploading',
  AGREEMENT_SIGN_REQUIRED: 'required',
};

/** A Delivered refusal that is about the agreement, or null. A queued sign makes either code "still uploading". */
export function agreementHoldOf(err: unknown, signQueued: boolean): AgreementHold | null {
  if (!(err instanceof MobileApiError) || err.status !== 409 || !err.code) return null;
  const hold = Object.prototype.hasOwnProperty.call(AGREEMENT_HOLD_CODES, err.code) ? AGREEMENT_HOLD_CODES[err.code] : null;
  return hold && signQueued ? 'uploading' : hold;
}

export interface MilestoneDeps {
  assignmentId: string;
  homePath: string;
  replace: (path: string) => void;
  form: { vehicleNumber: string; remarks: string; actionTaken: string };
  photos: PickedPhoto[];
  setPhotos: Dispatch<SetStateAction<PickedPhoto[]>>;
  workshopPairs: MobileWorkshopPair[];
  setWorkshopPairs: Dispatch<SetStateAction<MobileWorkshopPair[]>>;
  visit: { collected: boolean | null; returned: boolean | null; delivered: boolean | null };
  setVisitCollected: Dispatch<SetStateAction<boolean | null>>;
  setVisitReturned: Dispatch<SetStateAction<boolean | null>>;
  setVisitDelivered: Dispatch<SetStateAction<boolean | null>>;
  setReopenStatus: Dispatch<SetStateAction<string | null>>;
  setScopeCompleted: Dispatch<SetStateAction<boolean>>;
  setSubmitError: Dispatch<SetStateAction<string>>;
  /** Mirror the next open visit after the current one closed. */
  applyNextVisit: (updated: MobileWorkshopPair[]) => void;
  openCloseVisit: boolean;
  scopeCompleted: boolean;
  majorClaimStamp: () => { majorJobClaim?: string; numberOfDetail?: number };
  /** Rental agreement: send this job's queued sign first; absent = no agreement step. */
  agreement?: { pending: 'sign' | 'unable' | null; beforeDelivered: () => Promise<'clear' | 'pending'> };
}

/**
 * The visit milestone presses — Delivered, Collected, Return, Reopen and
 * Failed Job — moved verbatim out of the form page. Each posts to its
 * existing endpoint and mirrors the result onto the local pair state.
 */
export function useVisitMilestones(d: MilestoneDeps) {
  const [delivering, setDelivering] = useState(false);
  const [failing, setFailing] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [returning, setReturning] = useState(false);
  const [reopening, setReopening] = useState(false);
  // Delivered vs the pre-open guard: a block (no override on the phone) or a warn-mode notice.
  const [preOpenBlock, setPreOpenBlock] = useState<string | null>(null);
  const [preOpenWarning, setPreOpenWarning] = useState<string | null>(null);
  // Scoped to its job: an in-place move to another ?id= never shows the old hold.
  const [hold, setHold] = useState<{ id: string; hold: AgreementHold } | null>(null);
  const agreementHold = hold && hold.id === d.assignmentId ? hold.hold : null;
  const setAgreementHold = (h: AgreementHold | null) => setHold(h ? { id: d.assignmentId, hold: h } : null);

  /** Delivered: the CCR handed the vehicle over — records the milestone
   *  (photos optional; they attach when present). On the Open-Close leg the
   *  same press also collects the close-rental vehicle back. */
  async function handleDelivered() {
    if (delivering || d.visit.delivered || d.scopeCompleted) return;
    d.setSubmitError('');
    setPreOpenBlock(null);
    setPreOpenWarning(null);
    setAgreementHold(null);
    setDelivering(true);
    try {
      // The queued agreement sign goes before Delivered, or the server refuses it.
      if (d.agreement && (await d.agreement.beforeDelivered()) === 'pending') {
        setAgreementHold('uploading');
        return;
      }
      const token = getMobileToken();
      const photoUrls = d.photos.length > 0 && token
        ? await uploadDetailingPhotos(d.photos, token, d.form.vehicleNumber, d.assignmentId, 'visit')
        : [];
      const res = await mobileApi.post<{ delivered: boolean; visitCompleted?: boolean; preOpenWarning?: unknown }>(
        `/api/mobile/assignments/${d.assignmentId}/delivered`,
        photoUrls.length > 0 ? { photoUrls } : {},
      );
      await saveRemarksAfterDelivery(photoUrls);
      if (d.photos.length > 0 && photoUrls.length > 0) d.setPhotos([]);
      d.setVisitDelivered(true);
      if (d.openCloseVisit) d.setVisitCollected(true);
      mirrorDelivery(res?.visitCompleted === true, photoUrls);
      setPreOpenWarning(mobilePreOpenWarning(res));
    } catch (err) {
      console.error('[mobile delivered] failed:', err);
      const blocked = mobilePreOpenBlock(err);
      // Past the flush nothing of this job is queued (a sign set aside on a conflict is not), so a
      // 409 AGREEMENT_SIGN_REQUIRED means a signature is needed, not one still uploading.
      const hold = agreementHoldOf(err, false);
      if (hold) setAgreementHold(hold);
      else if (blocked) setPreOpenBlock(blocked);
      else d.setSubmitError(errorText(err, 'Failed to mark the vehicle delivered. Please try again.'));
    } finally {
      setDelivering(false);
    }
  }

  /** Delivered used to be the only Open Rental action — persist remarks here
   *  so notes are not lost when the CCR never sees a Save button. */
  async function saveRemarksAfterDelivery(photoUrls: string[]) {
    try {
      await mobileApi.post(`/api/mobile/assignments/${d.assignmentId}/save`, {
        remarks: d.form.remarks,
        actionTaken: d.form.actionTaken,
        ...(photoUrls.length > 0 ? { photoUrls } : {}),
      });
    } catch (saveErr) {
      console.error('[mobile delivered] remarks save failed:', saveErr);
    }
  }

  /** Mirror locally onto the current pair; an Open Rental delivery also
   *  closes the visit and advances to the next outstanding one. */
  function mirrorDelivery(completesVisit: boolean, photoUrls: string[]) {
    const { idx, pairs: updated } = patchCurrentPair(d.workshopPairs, (p) => ({
      delivered: true,
      ...(d.openCloseVisit ? { collected: true } : {}),
      ...(completesVisit ? { completed: true } : {}),
      photos: [...new Set([...p.photos, ...photoUrls])],
    }));
    if (idx >= 0) {
      d.setWorkshopPairs(updated);
      if (completesVisit) d.applyNextVisit(updated);
    } else if (completesVisit) {
      d.setScopeCompleted(true);
    }
  }

  /** Failed Job (Open Rental only): the handover could not happen — marks the
   *  visit FAILED, closes this CCR's dispatch and leaves the page. */
  async function handleFailedJob(reason: string) {
    if (failing) return;
    d.setSubmitError('');
    setFailing(true);
    try {
      await mobileApi.post<{ failed: boolean }>(
        `/api/mobile/assignments/${d.assignmentId}/failed`,
        reason ? { reason } : {},
      );
      d.replace(d.homePath);
    } catch (err) {
      d.setSubmitError(errorText(err, 'Failed to mark the job as failed. Please try again.'));
      setFailing(false);
    }
  }

  /** Collected: the CCR physically collected the vehicle for this visit. A
   *  Close Rental collection also completes the visit and advances. */
  async function handleCollected() {
    if (collecting || d.visit.collected) return;
    d.setSubmitError('');
    setCollecting(true);
    try {
      const res = await mobileApi.post<{ visitCompleted?: boolean }>(
        `/api/mobile/assignments/${d.assignmentId}/collected`,
        {},
      );
      d.setVisitCollected(true);
      const completesVisit = res?.visitCompleted === true;
      const { idx, pairs: updated } = patchCurrentPair(d.workshopPairs, () => ({
        collected: true,
        ...(completesVisit ? { completed: true } : {}),
      }));
      if (idx >= 0) {
        d.setWorkshopPairs(updated);
        if (completesVisit) d.applyNextVisit(updated);
      }
    } catch (err) {
      d.setSubmitError(errorText(err, 'Failed to mark the vehicle collected. Please try again.'));
    } finally {
      setCollecting(false);
    }
  }

  /** Return: the CCR handed the vehicle back on this visit (Ready-To-Return
   *  leg). The server rejects a return before the visit was collected. */
  async function handleReturn(o?: GuardedActionOptions) {
    if (returning || d.visit.returned) return;
    d.setSubmitError('');
    setReturning(true);
    try {
      await mobileApi.post(`/api/mobile/assignments/${d.assignmentId}/return`, {
        ...replacementStaysOutBody(o),
        ...d.majorClaimStamp(),
      });
      d.setVisitReturned(true);
      d.setWorkshopPairs((prev) => {
        const r = patchCurrentPair(prev, () => ({ returned: true }));
        return r.idx < 0 ? prev : r.pairs;
      });
    } catch (err) {
      d.setSubmitError(errorText(err, 'Failed to mark the vehicle returned. Please try again.'));
    } finally {
      setReturning(false);
    }
  }

  /** Reopen: request approval to reopen a completed job. */
  async function handleReopen() {
    if (reopening) return;
    d.setSubmitError('');
    setReopening(true);
    try {
      await mobileApi.post<{ reopenStatus: string }>(`/api/mobile/assignments/${d.assignmentId}/reopen`, {});
      d.setReopenStatus('PENDING');
    } catch (err) {
      d.setSubmitError(errorText(err, 'Failed to request reopen. Please try again.'));
    } finally {
      setReopening(false);
    }
  }

  return {
    busy: { delivering, failing, collecting, returning, reopening },
    /** Delivered refused by the pre-open guard (block) or let through with a warning. */
    preOpen: { block: preOpenBlock, warning: preOpenWarning },
    /** Delivered held for the rental agreement (shown with Retry / the sign screen link). */
    agreementHold,
    handleDelivered,
    handleFailedJob,
    handleCollected,
    handleReturn,
    handleReopen,
  };
}
