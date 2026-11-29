import { getMobileToken, mobileApi, MobileApiError } from '@/lib/mobile/client';

/**
 * Open a PDF the phone has to fetch with auth, in a new tab.
 *
 * The PDF routes need the Bearer token, which a plain `<a href>` can't carry,
 * so: open a stub tab synchronously (inside the tap gesture — popup blockers
 * kill anything opened after an await), load the bytes, then point the tab at
 * a blob URL the built-in PDF viewer can render. Call it straight from the tap
 * handler: everything before `load` runs synchronously.
 */
export async function openPdfFrom(load: () => Promise<Blob>): Promise<void> {
  const stub = typeof window !== 'undefined' ? window.open('', '_blank') : null;

  try {
    const blob = await load();
    const url = URL.createObjectURL(blob);
    if (stub) {
      stub.location.href = url;
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
    // Give the viewer time to take over the blob before revoking it.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    stub?.close();
    throw error;
  }
}

/**
 * Bring a draft's interim PDF up to date before it is opened: the issue call
 * re-renders only when its signatures or the job's photos changed since (else
 * it answers the stored PDF at once). A refusal (e.g. a stage still missing
 * readings) or no signal is not an error here — the stored PDF opens as is.
 */
async function refreshDraftPdf(voucherId: number): Promise<void> {
  try {
    await mobileApi.post(`/api/mobile/voucher-forms/${voucherId}/generate`, {});
  } catch (error) {
    console.error('[voucher-forms] could not refresh the draft PDF; opening the stored one', error);
  }
}

/**
 * Open a voucher's latest issued PDF (the final one, or a draft's interim
 * one). `refresh` (a DRAFT) re-issues first, so photos taken after the last
 * signature are on it.
 */
export function openVoucherPdf(voucherId: number, opts: { refresh?: boolean } = {}): Promise<void> {
  return openPdfFrom(async () => {
    if (opts.refresh) await refreshDraftPdf(voucherId);
    const token = getMobileToken();
    const res = await fetch(`/api/mobile/voucher-forms/${voucherId}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      cache: 'no-store',
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new MobileApiError(body?.error ?? 'Could not load the voucher PDF.', res.status);
    }
    return res.blob();
  });
}
