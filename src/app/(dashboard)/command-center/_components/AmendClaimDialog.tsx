'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import { toast } from '@/components/ui/Toast';
import type { ClaimReport } from '@/lib/claims/claimCardTypes';

const MIN_REASON = 10;
const MAX_REASON = 500;
const MAX_DETAILS = 20;
const DETAIL_OPTIONS = Array.from({ length: MAX_DETAILS }, (_, i) => i + 1);

const plural = (n: number) => `${n} detail${n === 1 ? '' : 's'}`;
const visitLabel = (seq: number | null) => (seq == null ? '' : ` -${String(seq).padStart(2, '0')}`);

type AmendResponse = {
  success: boolean;
  error?: string;
  data?: { previous: { numberOfDetail: number }; current: { numberOfDetail: number } };
};

async function postAmend(reportId: string, numberOfDetail: number, changeReason: string): Promise<AmendResponse> {
  const res = await fetch(`/api/detailing/reports/${encodeURIComponent(reportId)}/amend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ numberOfDetail, changeReason }),
  });
  if (!res.ok) {
    // 4xx carry { success:false, error } from the route; anything else gets a generic line.
    const body = (await res.json().catch(() => null)) as AmendResponse | null;
    return { success: false, error: body?.error ?? `Amendment failed (${res.status})` };
  }
  return (await res.json()) as AmendResponse;
}

/**
 * CCE amends a CCR's filed detailing claim (No. of Detail) from the Command
 * Center. The reason is mandatory and travels with the amendment chain, so
 * Finance can see why the figure moved. The parent keys this on the report id
 * so the draft resets on every open.
 */
export default function AmendClaimDialog({
  jobId,
  jobLabel,
  report,
  onClose,
  onSaved,
}: {
  jobId: string;
  /** Job reference shown in the header; falls back to the id. */
  jobLabel?: string;
  report: ClaimReport | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const queryClient = useQueryClient();
  const current = report?.numberOfDetail ?? 1;
  const [count, setCount] = useState(current);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const trimmed = reason.trim();
  const canSave = !saving && count !== current && trimmed.length >= MIN_REASON && trimmed.length <= MAX_REASON;

  const handleSave = async () => {
    if (!report || !canSave) return;
    setSaving(true);
    setError(null);
    try {
      const body = await postAmend(report.id, count, trimmed);
      if (!body.success) {
        setError(body.error ?? 'Amendment failed');
        return;
      }
      const prev = body.data?.previous.numberOfDetail ?? current;
      const next = body.data?.current.numberOfDetail ?? count;
      toast(`Claim updated · ${prev} → ${next} details`, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['job-claims', jobId] }),
        queryClient.invalidateQueries({ queryKey: ['timesheet-day'] }),
      ]);
      onSaved?.();
      onClose();
    } catch (err) {
      console.error('[amend claim] failed:', err);
      setError('Amendment failed — check your connection and try again');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      isOpen={report != null}
      onClose={onClose}
      variant="modal"
      size="sm"
      blockBackdropClose={trimmed.length > 0}
      header={
        <div className="min-w-0">
          <p className="text-[length:var(--text-3xs)] font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-neutral-400">Amend claim</p>
          <h2 className="truncate text-base font-semibold text-ink">
            {`${jobLabel ?? jobId}${visitLabel(report?.visitSeq ?? null)} · ${plural(current)}`}
          </h2>
        </div>
      }
    >
      <div className="space-y-4 px-6 py-5">
        <label className="flex flex-col gap-1.5">
          <span className="label-th">No. of Detail</span>
          <select
            aria-label="No. of Detail"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="h-9 w-32 rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm tabular-nums"
          >
            {DETAIL_OPTIONS.map((n) => (
              <option key={n} value={n}>{n}{n === current ? ' (current)' : ''}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label-th">Reason for change <span className="text-[var(--status-danger-fg)]">*</span></span>
          <textarea
            aria-label="Reason for change"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            maxLength={MAX_REASON}
            placeholder="e.g. Customer added a second car on site — confirmed with CCR."
            className="w-full resize-y rounded-md border border-[var(--color-warm-border)] bg-surface-raised p-3 text-sm"
          />
          <span className={`text-right text-2xs tabular-nums ${trimmed.length < MIN_REASON ? 'text-neutral-400' : 'text-neutral-500'}`}>
            {trimmed.length < MIN_REASON ? `${MIN_REASON - trimmed.length} more to go · ` : ''}{reason.length}/{MAX_REASON}
          </span>
        </label>
        {error && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button loading={saving} disabled={!canSave} onClick={handleSave} aria-label="Save amendment">
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
