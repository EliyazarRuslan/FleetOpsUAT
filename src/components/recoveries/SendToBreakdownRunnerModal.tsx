'use client';

import { useMemo, useRef, useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import { modalTitle } from '@/components/ui/dialogClose';
import { statusLabel } from '@/lib/status/statusTone';
import { useQuery } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { normalizePhone } from '@/lib/runnerHelpers';

interface Props {
  breakdownCaseId: number | string;
  vehicleNumber: string | null;
  customerName: string | null;
  severity: string | null;
  onClose: () => void;
}

interface LinkResponse {
  success: boolean;
  data?: { token: string; url: string; jobRef?: string };
  error?: string;
}

interface PickupRunner {
  id: number;
  name: string;
  phone?: string | null;
}

interface PickupRunnersResponse {
  success: boolean;
  data?: PickupRunner[];
  error?: string;
}

/**
 * Modal that creates a one-time SRT link for a BREAKDOWN case and opens a
 * pre-filled WhatsApp handoff message (no recipient — WhatsApp's chat picker
 * lets the dispatcher choose a person or group). Mirrors
 * `src/components/command-center/SendToRunnerModal.tsx` (detailing flow).
 *
 * The critical difference: we send `jobType: 'BREAKDOWN'` so the backend issues
 * a CRBDxxxxx jobRef and the runner page renders the BreakdownForm. PIN has
 * been phased out — the token alone verifies the link.
 */
export default function SendToBreakdownRunnerModal({
  breakdownCaseId,
  vehicleNumber,
  customerName,
  severity,
  onClose,
}: Props) {
  // react-doctor-disable-next-line react-doctor/prefer-useReducer -- modal form with independent slices (runner fields, link, UI flags); reducer would not improve cohesion
  const [runnerName, setRunnerName] = useState<string>('');
  const [runnerPhone, setRunnerPhone] = useState<string>('');
  // Web users.id of the picked CCR/SRT — scopes the breakdown to them in the
  // mobile webapp (fc_mobile_dispatches). null when free-typed. Held in a ref,
  // not state: it is only written in the select handler and read at submit,
  // never during render, so it needs no re-render.
  const runnerUserIdRef = useRef<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>('');
  const { data: runnersData, isLoading: runnersLoading } = useQuery<PickupRunnersResponse>({
    queryKey: ['pickup-runners'],
    queryFn: async () => {
      const res = await fetch('/api/settings/pickup-runners');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    staleTime: 60_000,
  });
  const runners = runnersData?.data ?? [];

  function handleRunnerSelect(name: string) {
    setRunnerName(name);
    const runner = runners.find((r) => r.name === name);
    runnerUserIdRef.current = runner?.id ?? null;
    if (runner?.phone) setRunnerPhone(runner.phone);
  }

  const phoneDigits = useMemo(() => normalizePhone(runnerPhone), [runnerPhone]);
  const nameValid = runnerName.trim().length > 0;
  const phoneValid = phoneDigits.length >= 8;
  const canSubmit = nameValid && phoneValid && !submitting;

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/runner/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobType: 'BREAKDOWN',
          jobId: String(breakdownCaseId),
          runnerName: runnerName.trim(),
          runnerPhone: runnerPhone.trim(),
          ...(runnerUserIdRef.current ? { runnerUserId: runnerUserIdRef.current } : {}),
        }),
      });
      if (!res.ok) {
        const errBody: LinkResponse = await res.json().catch(() => ({ success: false }));
        throw new Error(errBody.error || 'Could not create SRT link');
      }
      const json: LinkResponse = await res.json().catch(() => ({ success: false }));
      if (!json.success || !json.data) {
        throw new Error(json.error || 'Could not create SRT link');
      }

      const { url, jobRef } = json.data;
      const lines = [
        `GOLDBELL CAR RENTAL — URGENT · BREAKDOWN & RECOVERY ${jobRef ?? ''}`.trim(),
        '',
        `Vehicle: ${vehicleNumber ?? '—'}`,
        `Customer: ${customerName ?? '—'}`,
        `Severity: ${severity ?? '—'}`,
        '',
        `Open task: ${url}`,
        '(Expires in 48h)',
      ];
      const message = lines.join('\n');
      // No recipient phone — opens WhatsApp's chat picker so the dispatcher
      // can send to a person OR a group.
      const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');

      toast.success(`Breakdown link sent to ${runnerName.trim()}`);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send SRT link';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  const runnerOptions = runners.map((r) => ({ value: r.name, label: r.name }));
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={modalTitle('Send to SRT', vehicleNumber)}
      description={customerName ? `Customer: ${customerName}${severity ? ` · Urgency: ${statusLabel(severity)}` : ''}` : undefined}
      dirty={(runnerName !== '' || runnerPhone !== '') && !submitting}
      footer={
        <ModalFooter
          primaryLabel={submitting ? 'Sending…' : 'Send via WhatsApp'}
          onPrimary={() => void handleSubmit()}
          loading={submitting}
          disabled={!canSubmit}
        />
      }
    >
      <div className="space-y-4">
        <Select
          id="breakdown-runner-name"
          label="SRT"
          required
          value={runnerName}
          onChange={(e) => handleRunnerSelect(e.target.value)}
          options={runnerOptions}
          placeholder={runnersLoading ? 'Loading SRTs…' : 'Select SRT'}
          disabled={submitting || runnersLoading}
        />
        <Input
          id="breakdown-runner-phone"
          label="SRT phone"
          required
          type="tel"
          inputMode="tel"
          value={runnerPhone}
          onChange={(e) => setRunnerPhone(e.target.value)}
          placeholder="+65 8123 4567"
          autoComplete="off"
          disabled={submitting}
          error={runnerPhone && !phoneValid ? 'Enter at least 8 digits (country code + number).' : undefined}
        />
        {error && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
      </div>
    </Modal>
  );
}
