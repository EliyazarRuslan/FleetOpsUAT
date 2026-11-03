import type { ComboboxOption } from '@/components/ui/form/comboboxModel';
import type { Reason } from './types';

export const REASON_OPTIONS: { label: string; value: Reason }[] = [
  { label: 'Return vehicle', value: 'RETURN_VEHICLE' },
  { label: 'Claim bill', value: 'CLAIM_BILL' },
  { label: 'Voucher send', value: 'VOUCHER_SEND' },
  { label: 'Quote chase', value: 'QUOTE_CHASE' },
  { label: 'General', value: 'GENERAL' },
];

/** `datetime-local` value (browser wall time) → ISO, or null when blank/invalid. */
export function toIsoFromLocal(local: string): string | null {
  if (!local) return null;
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** ISO → `datetime-local` value in the browser's wall time ('' when invalid). */
export function toLocalDatetime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface FollowUpRefs { jobId: string; breakdownId: string; customerCode: string }
export interface CreateFollowUpForm extends FollowUpRefs { reason: Reason; dueAt: string; notes: string }

export function missingReference(refs: FollowUpRefs): boolean {
  return !refs.jobId.trim() && !refs.breakdownId.trim() && !refs.customerCode.trim();
}

export function createPayload(form: CreateFollowUpForm): Record<string, unknown> {
  const payload: Record<string, unknown> = { reason: form.reason, dueAt: toIsoFromLocal(form.dueAt) };
  for (const key of ['jobId', 'breakdownId', 'customerCode', 'notes'] as const) {
    const v = form[key].trim();
    if (v) payload[key] = v;
  }
  return payload;
}

/** Customer lookup options (value = name, hint = code) re-keyed so the stored value is the customer code. */
export function customerCodeOptions(options: readonly ComboboxOption[]): ComboboxOption[] {
  return options.flatMap((o) => (o.hint ? [{ value: o.hint, label: o.label, hint: o.hint }] : []));
}

/** POST/PATCH JSON; throws the server's error message on failure. */
export async function sendFollowUp(url: string, method: 'POST' | 'PATCH', body: unknown, fallback: string): Promise<void> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? `${fallback} (HTTP ${res.status})`);
  }
  const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
  if (!json?.success) throw new Error(json?.error ?? `${fallback} (HTTP ${res.status})`);
}
