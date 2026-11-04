'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { modalTitle } from '@/components/ui/dialogClose';
import { toast } from '@/components/ui/Toast';
import type { ClaimReport } from '@/lib/claims/claimCardTypes';

const MIN_REASON = 10;
const MAX_REASON = 500;
const MAX_DETAILS = 20;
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
  const detailOptions = Array.from({ length: MAX_DETAILS }, (_, i) => ({
    value: String(i + 1),
    label: i + 1 === current ? `${i + 1} (current)` : String(i + 1),
  }));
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

  const title = `${modalTitle('Amend claim', jobLabel ?? jobId)}${visitLabel(report?.visitSeq ?? null)}`;
  return (
    <Modal
      open={report != null}
      onClose={saving ? () => {} : onClose}
      size="sm"
      title={title}
      description={`Filed: ${plural(current)}`}
      dirty={trimmed.length > 0 || count !== current}
      footer={
        <ModalFooter
          primaryLabel="Save"
          onPrimary={handleSave}
          loading={saving}
          disabled={!canSave}
          primaryTitle={canSave ? undefined : 'Change the count and give a reason first'}
          hint={error ? <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{error}</p> : undefined}
        />
      }
    >
      <div className="space-y-4">
        <Select
          id="amend-claim-count"
          label="No. of Detail"
          value={String(count)}
          onChange={(e) => setCount(Number(e.target.value))}
          options={detailOptions}
          className="w-40"
        />
        <div className="flex flex-col gap-1">
          <Textarea
            id="amend-claim-reason"
            label="Reason for change"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            maxLength={MAX_REASON}
            placeholder="e.g. Customer added a second car on site — confirmed with CCR."

          />
          <span className={`text-right text-xs tabular-nums ${trimmed.length < MIN_REASON ? 'text-neutral-400' : 'text-neutral-500'}`}>
            {trimmed.length < MIN_REASON ? `${MIN_REASON - trimmed.length} more to go · ` : ''}{reason.length}/{MAX_REASON}
          </span>

        </div>
      </div>
    </Modal>
  );
}
