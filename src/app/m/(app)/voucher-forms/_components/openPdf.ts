import { getMobileToken, MobileApiError } from '@/lib/mobile/client';

/**
 * Open a signed voucher's PDF from mobile.
 *
 * The PDF route needs the Bearer token, which a plain `<a href>` can't carry,
 * so: open a stub tab synchronously (inside the tap gesture — popup blockers
 * kill anything opened after an await), fetch the bytes with auth, then point
 * the tab at a blob URL the built-in PDF viewer can render.
 */
export async function openVoucherPdf(voucherId: number): Promise<void> {
  const stub = typeof window !== 'undefined' ? window.open('', '_blank') : null;

  try {
    const token = getMobileToken();
    const res = await fetch(`/api/mobile/voucher-forms/${voucherId}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new MobileApiError(body?.error ?? 'Could not load the voucher PDF.', res.status);
    }

    const blob = await res.blob();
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
