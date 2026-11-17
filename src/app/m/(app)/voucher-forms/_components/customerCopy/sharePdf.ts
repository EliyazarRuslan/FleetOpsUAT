// Share the signed PDF from the phone: fetch it through the authenticated
// mobile PDF route, then hand the file to the OS share sheet (Web Share API
// level 2). Where files can't be shared, the same file is saved as a
// download. This never sends anything anywhere itself — the CCR picks the app.
import { getMobileToken, MobileApiError } from '@/lib/mobile/client';

export type ShareOutcome = 'shared' | 'cancelled' | 'downloaded';

/**
 * The stored PDF for the customer — asked with `current=1`, so a draft whose
 * PDF is behind its signatures is refused (409 PDF_OUT_OF_DATE, code kept on
 * the error) instead of handing the customer a copy missing a signed stage.
 */
export async function fetchVoucherPdf(voucherId: number, voucherNo: string): Promise<File> {
  const token = getMobileToken();
  const res = await fetch(`/api/mobile/voucher-forms/${voucherId}/pdf?current=1`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new MobileApiError(body?.error ?? 'Could not load the voucher PDF.', res.status, body?.code);
  }
  return new File([await res.blob()], `${voucherNo}.pdf`, { type: 'application/pdf' });
}

/** True when this browser can put a file on the share sheet. */
export function canShareFile(file: File): boolean {
  return typeof navigator !== 'undefined'
    && typeof navigator.share === 'function'
    && typeof navigator.canShare === 'function'
    && navigator.canShare({ files: [file] });
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function shareOrDownload(file: File, title: string): Promise<ShareOutcome> {
  if (!canShareFile(file)) {
    download(file);
    return 'downloaded';
  }
  try {
    await navigator.share({ files: [file], title });
    return 'shared';
  } catch (err) {
    // The CCR closed the share sheet — not an error.
    if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    throw err;
  }
}
