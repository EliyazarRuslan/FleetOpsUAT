// The watermarked draft PDF (GET …/preview) — never stored, never sendable;
// shown to the customer before they sign a stage.
import { getMobileToken, MobileApiError } from '@/lib/mobile/client';

export const PREVIEW_LIMIT_MESSAGE = 'Too many previews — try again later.';
export const PREVIEW_OFFLINE_MESSAGE = 'Connect to preview the PDF.';

/** The preview route's refusal in the CCR's words: a fixed line for the hourly limit, else the server's. */
export function previewErrorMessage(err: unknown): string {
  if (err instanceof MobileApiError) return err.status === 429 ? PREVIEW_LIMIT_MESSAGE : err.message;
  return 'Could not prepare the preview.';
}

export async function fetchPreviewPdf(voucherId: number, voucherNo: string): Promise<File> {
  const token = getMobileToken();
  const res = await fetch(`/api/mobile/voucher-forms/${voucherId}/preview`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new MobileApiError(body?.error ?? 'Could not prepare the preview.', res.status, body?.code);
  }
  return new File([await res.blob()], `${voucherNo}-draft.pdf`, { type: 'application/pdf' });
}
