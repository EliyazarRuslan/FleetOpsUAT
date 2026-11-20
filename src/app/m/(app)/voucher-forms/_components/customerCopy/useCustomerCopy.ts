'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { genId, mobileApi, MobileApiError } from '@/lib/mobile/client';
import { fetchPrefillSections, prefillQueryKey } from '../condition/useVoucherConditions';
import {
  MAX_RECIPIENTS, PDF_OUT_OF_DATE_CODE, recipients, sendErrorMessage, SHARE_DOWNLOADED_MESSAGE, sentStampState, sharedLine,
  type SentStamp, type SkipReason,
} from './customerCopyModel';
import { fetchVoucherPdf, shareOrDownload } from './sharePdf';

/** One recipient field; `key` keeps React state with the right row when one is removed. */
export interface RecipientRow {
  key: string;
  value: string;
}

export type SentState = SentStamp;

interface Options {
  voucherId: number;
  voucherNo: string;
  /** From the voucher GET (reopening a voucher already sent). */
  initialSent: SentState | null;
  /** The voucher's signatures (syncing ones included) — a stage signed after the email makes it an earlier copy. */
  signatures?: readonly { signedAt: string }[];
}

interface SendBody {
  to: string[];
  note?: string;
}
type SendResponse = { sentTo: string[]; sentAt?: string };
type Outcome<T> = { ok: true; data: T } | { ok: false; message: string };

const voucherPath = (voucherId: number) => `/api/mobile/voucher-forms/${voucherId}`;

/** A first send's refusal in plain words (an unexpected error is logged). */
function firstFailure(err: unknown): string {
  if (err instanceof MobileApiError) return sendErrorMessage(err.status, err.message);
  console.error('[voucher-forms] send copy failed', err);
  return sendErrorMessage(0);
}

/** A share's failure in plain words (an unexpected error is logged). */
function shareFailure(err: unknown): string {
  if (err instanceof MobileApiError) return err.message;
  console.error('[voucher-forms] share failed', err);
  return 'Could not share the PDF.';
}

/**
 * Run `attempt` (send the email, or fetch the PDF to share). A draft whose
 * stored PDF predates its newest signature (409 PDF_OUT_OF_DATE) is re-issued
 * once and `attempt` runs once more; if either of those fails, its own server
 * message is shown. Never loops.
 */
async function withReissue<T>(voucherId: number, attempt: () => Promise<T>, failure: (err: unknown) => string): Promise<Outcome<T>> {
  try {
    return { ok: true, data: await attempt() };
  } catch (err) {
    if (!(err instanceof MobileApiError && err.code === PDF_OUT_OF_DATE_CODE)) return { ok: false, message: failure(err) };
  }
  try {
    await mobileApi.post(`${voucherPath(voucherId)}/generate`, {});
    return { ok: true, data: await attempt() };
  } catch (err) {
    if (err instanceof MobileApiError) return { ok: false, message: err.message };
    return { ok: false, message: failure(err) };
  }
}

/** Email the copy (re-issuing a PDF that is behind once — see {@link withReissue}). */
function deliver(voucherId: number, body: SendBody): Promise<Outcome<SendResponse>> {
  return withReissue(voucherId, () => mobileApi.post<SendResponse>(`${voucherPath(voucherId)}/send`, body), firstFailure);
}

/**
 * State for the customer copy step: recipients (prefilled from the job's
 * customer email until the CCR types), Email, WhatsApp (the share sheet), skip.
 */
export function useCustomerCopy({ voucherId, voucherNo, initialSent, signatures = [] }: Options) {
  const queryClient = useQueryClient();
  const prefill = useQuery({ queryKey: prefillQueryKey(String(voucherId)), queryFn: () => fetchPrefillSections(String(voucherId)) });
  const prefillEmail = prefill.data?.find((s) => s.vehicle === 'PRIMARY' && s.customerEmail)?.customerEmail ?? '';

  // null = untouched, so the prefill can land after the first render.
  const [typed, setTyped] = useState<RecipientRow[] | null>(null);
  const rows = typed ?? [{ key: 'first', value: prefillEmail }];
  const emails = rows.map((r) => r.value);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  // A send made here wins; otherwise what the voucher GET says was sent —
  // and only while no stage has been signed since (else it is an earlier copy).
  const [sentHere, setSent] = useState<SentState | null>(null);
  const { sent, earlier } = sentStampState(sentHere ?? initialSent, signatures);
  const [editing, setEditing] = useState(false);
  const [skipped, setSkipped] = useState<SkipReason | null>(null);
  const [shareNote, setShareNote] = useState('');
  const [sharing, setSharing] = useState(false);
  const [sharedAt, setSharedAt] = useState<string | null>(null);

  const setEmail = (i: number, v: string) => setTyped(rows.map((r, j) => (j === i ? { ...r, value: v } : r)));
  const addEmail = () => setTyped(rows.length < MAX_RECIPIENTS ? [...rows, { key: genId(), value: '' }] : rows);
  const removeEmail = (i: number) => setTyped(rows.filter((_, j) => j !== i));

  async function send() {
    setSending(true);
    setError('');
    const body: SendBody = { to: recipients(emails), ...(note.trim() ? { note: note.trim() } : {}) };
    try {
      const result = await deliver(voucherId, body);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setSent({ sentTo: result.data.sentTo, sentAt: result.data.sentAt ?? new Date().toISOString() });
      setEditing(false);
      setSkipped(null);
      void queryClient.invalidateQueries({ queryKey: ['mobile-voucher-form', String(voucherId)] });
    } finally {
      setSending(false);
    }
  }

  /**
   * WhatsApp: the stored PDF onto the share sheet — or downloaded where files
   * can't be shared. Only a PDF showing every signature is shared: one behind
   * is re-issued once first (see {@link withReissue}); otherwise nothing goes.
   */
  async function share() {
    setShareNote('');
    setSharing(true);
    try {
      const fetched = await withReissue(voucherId, () => fetchVoucherPdf(voucherId, voucherNo), shareFailure);
      if (!fetched.ok) {
        setShareNote(fetched.message);
        return;
      }
      const outcome = await shareOrDownload(fetched.data, voucherNo);
      if (outcome === 'shared') setSharedAt(new Date().toISOString());
      if (outcome === 'downloaded') setShareNote(SHARE_DOWNLOADED_MESSAGE);
    } catch (err) {
      setShareNote(shareFailure(err));
    } finally {
      setSharing(false);
    }
  }

  return {
    rows, emails, setEmail, addEmail, removeEmail, note, setNote,
    sending, error, send, share, sharing, shareNote, shared: sharedLine(sharedAt),
    sent, earlier, editing, setEditing, skipped, setSkipped,
  };
}

export type CustomerCopyState = ReturnType<typeof useCustomerCopy>;
