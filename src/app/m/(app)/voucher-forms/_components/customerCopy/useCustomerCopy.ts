'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { genId, mobileApi, MobileApiError } from '@/lib/mobile/client';
import { fetchPrefillSections, prefillQueryKey } from '../condition/useVoucherConditions';
import { MAX_RECIPIENTS, recipients, sendErrorMessage, type SkipReason } from './customerCopyModel';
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

/**
 * State for the customer copy step: recipients (prefilled from the job's
 * customer email until the CCR types), send, share, skip.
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

  const setEmail = (i: number, v: string) => setTyped(rows.map((r, j) => (j === i ? { ...r, value: v } : r)));
  const addEmail = () => setTyped(rows.length < MAX_RECIPIENTS ? [...rows, { key: genId(), value: '' }] : rows);
  const removeEmail = (i: number) => setTyped(rows.filter((_, j) => j !== i));

  async function send() {
    setSending(true);
    setError('');
    try {
      const body = { to: recipients(emails), ...(note.trim() ? { note: note.trim() } : {}) };
      const data = await mobileApi.post<{ sentTo: string[]; sentAt?: string }>(`/api/mobile/voucher-forms/${voucherId}/send`, body);
      setSent({ sentTo: data.sentTo, sentAt: data.sentAt ?? new Date().toISOString() });
      setEditing(false);
      setSkipped(null);
      void queryClient.invalidateQueries({ queryKey: ['mobile-voucher-form', String(voucherId)] });
    } catch (err) {
      setError(err instanceof MobileApiError ? sendErrorMessage(err.status) : sendErrorMessage(0));
      if (!(err instanceof MobileApiError)) console.error('[voucher-forms] send copy failed', err);
    } finally {
      setSending(false);
    }
  }

  async function share() {
    setShareNote('');
    try {
      const file = await fetchVoucherPdf(voucherId, voucherNo);
      const outcome = await shareOrDownload(file, voucherNo);
      if (outcome === 'downloaded') setShareNote('Sharing isn’t available here — the PDF was downloaded instead.');
    } catch (err) {
      console.error('[voucher-forms] share failed', err);
      setShareNote(err instanceof MobileApiError ? err.message : 'Could not share the PDF.');
    }
  }

  return {
    rows, emails, setEmail, addEmail, removeEmail, note, setNote,
    sending, error, send, share, shareNote,
    sent, editing, setEditing, skipped, setSkipped,
  };
}

export type CustomerCopyState = ReturnType<typeof useCustomerCopy>;
