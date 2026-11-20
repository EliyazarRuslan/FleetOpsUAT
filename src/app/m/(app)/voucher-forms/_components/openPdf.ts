import { getMobileToken, MobileApiError } from '@/lib/mobile/client';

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

/** Open a voucher's latest issued PDF (the final one, or a draft's interim one). */
export function openVoucherPdf(voucherId: number): Promise<void> {
  return openPdfFrom(async () => {
    const token = getMobileToken();
    const res = await fetch(`/api/mobile/voucher-forms/${voucherId}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new MobileApiError(body?.error ?? 'Could not load the voucher PDF.', res.status);
    }
    return res.blob();
  });
}
