'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { genId, mobileApi, MobileApiError } from '@/lib/mobile/client';
import { fetchPrefillSections, prefillQueryKey } from '../condition/useVoucherConditions';
import {
  MAX_RECIPIENTS, PDF_OUT_OF_DATE_CODE, recipients, sendErrorMessage, SHARE_DOWNLOADED_MESSAGE, sharedLine, type SkipReason,
} from './customerCopyModel';
import { fetchVoucherPdf, shareOrDownload } from './sharePdf';

/** One recipient field; `key` keeps React state with the right row when one is removed. */
export interface RecipientRow {
  key: string;
  value: string;
}

export interface SentState {
  sentTo: string[];
  sentAt: string | null;
}

interface Options {
  voucherId: number;
  voucherNo: string;
  /** From the voucher GET (reopening a voucher already sent). */
  initialSent: SentState | null;
}

interface SendBody {
  to: string[];
  note?: string;
}
type SendResponse = { sentTo: string[]; sentAt?: string };
type Delivery = { ok: true; data: SendResponse } | { ok: false; message: string };

const voucherPath = (voucherId: number) => `/api/mobile/voucher-forms/${voucherId}`;

/** A first send's refusal in plain words (an unexpected error is logged). */
function firstFailure(err: unknown): string {
  if (err instanceof MobileApiError) return sendErrorMessage(err.status, err.message);
  console.error('[voucher-forms] send copy failed', err);
  return sendErrorMessage(0);
}

/**
 * Email the copy. A draft whose stored PDF predates its newest signature
 * (409 PDF_OUT_OF_DATE) is re-issued once and sent once more; if either of
 * those fails, its own server message is shown. Never loops.
 */
async function deliver(voucherId: number, body: SendBody): Promise<Delivery> {
  try {
    return { ok: true, data: await mobileApi.post<SendResponse>(`${voucherPath(voucherId)}/send`, body) };
  } catch (err) {
    if (!(err instanceof MobileApiError && err.code === PDF_OUT_OF_DATE_CODE)) return { ok: false, message: firstFailure(err) };
  }
  try {
    await mobileApi.post(`${voucherPath(voucherId)}/generate`, {});
    return { ok: true, data: await mobileApi.post<SendResponse>(`${voucherPath(voucherId)}/send`, body) };
  } catch (err) {
    if (err instanceof MobileApiError) return { ok: false, message: err.message };
    return { ok: false, message: firstFailure(err) };
  }
}

/**
 * State for the customer copy step: recipients (prefilled from the job's
 * customer email until the CCR types), Email, WhatsApp (the share sheet), skip.
 */
export function useCustomerCopy({ voucherId, voucherNo, initialSent }: Options) {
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
  // A send made here wins; otherwise what the voucher GET says was sent.
  const [sentHere, setSent] = useState<SentState | null>(null);
  const sent = sentHere ?? (initialSent && initialSent.sentTo.length > 0 ? initialSent : null);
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

  /** WhatsApp: the stored PDF onto the share sheet — or downloaded where files can't be shared. */
  async function share() {
    setShareNote('');
    setSharing(true);
    try {
      const file = await fetchVoucherPdf(voucherId, voucherNo);
      const outcome = await shareOrDownload(file, voucherNo);
      if (outcome === 'shared') setSharedAt(new Date().toISOString());
      if (outcome === 'downloaded') setShareNote(SHARE_DOWNLOADED_MESSAGE);
    } catch (err) {
      console.error('[voucher-forms] share failed', err);
      setShareNote(err instanceof MobileApiError ? err.message : 'Could not share the PDF.');
    } finally {
      setSharing(false);
    }
  }

  return {
    rows, emails, setEmail, addEmail, removeEmail, note, setNote,
    sending, error, send, share, sharing, shareNote, shared: sharedLine(sharedAt),
    sent, editing, setEditing, skipped, setSkipped,
  };
}

export type CustomerCopyState = ReturnType<typeof useCustomerCopy>;
