/**
 * Sends picked files to the job's attachments route and turns the answer into
 * toasts. The route answers 201 even when signing could not start (the files
 * are still attached), so `signing.error` and `warning` are read on success.
 */
export type UploadNotice = { tone: 'success' | 'warning'; message: string };
export type UploadOutcome = { added: number; signingStarted: boolean; signingId?: string; notices: UploadNotice[] };

type UploadResponse = {
  success?: boolean;
  error?: string;
  data?: { added?: number };
  signing?: { id: string; status: string } | { error: { code: string; message: string } };
  warning?: string;
};

export const DELIVERED_WARNING = 'The car is already handed over — the CCR can still sign while the visit is open.';

export function uploadNotices(json: UploadResponse, sent: number): UploadOutcome {
  const added = json.data?.added ?? sent;
  const uploaded = `Uploaded ${added} attachment${added === 1 ? '' : 's'}`;
  const signing = json.signing;
  if (signing && 'error' in signing) {
    return {
      added, signingStarted: false,
      notices: [{ tone: 'success', message: uploaded }, { tone: 'warning', message: `Signing not started: ${signing.error.message}` }],
    };
  }
  if (!signing) return { added, signingStarted: false, notices: [{ tone: 'success', message: uploaded }] };
  const notices: UploadNotice[] = [
    { tone: 'success', message: `${uploaded}. Place the signature box to send it to the CCR phone.` },
  ];
  if (json.warning === 'LEG_ALREADY_DELIVERED') notices.push({ tone: 'warning', message: DELIVERED_WARNING });
  return { added, signingStarted: true, signingId: signing.id, notices };
}

/** Throws with the route's message on failure. `signIndex` marks the one PDF the customer signs. */
export async function uploadJobAttachments(
  jobId: string, files: readonly File[], signIndex: number | null,
): Promise<UploadOutcome> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  if (signIndex !== null) form.append('signFlags', JSON.stringify([signIndex]));
  const res = await fetch(`/api/detailing/${encodeURIComponent(jobId)}/attachments`, { method: 'POST', body: form });
  const json = (await res.json().catch(() => ({}))) as UploadResponse;
  if (!res.ok || !json.success) throw new Error(json.error ?? 'Upload failed');
  return uploadNotices(json, files.length);
}
