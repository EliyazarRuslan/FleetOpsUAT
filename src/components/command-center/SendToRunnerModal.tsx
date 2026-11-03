'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Select from '@/components/ui/Select';
import { modalTitle } from '@/components/ui/dialogClose';
import { useRunnerPick, type PickupRunner } from './useRunnerPick';

interface Props {
  jobId: string;
  vehicleNumber: string | null;
  /** BREAKDOWN switches the handoff to the Recovery mobile app: the roster
   *  narrows to SRT-role users, labels read "SRT", and the runner link is
   *  minted against the job's breakdown case. Default DETAILING. */
  jobType?: 'DETAILING' | 'BREAKDOWN';
  defaultName?: string | null;
  defaultPhone?: string | null;
  defaultTimeSlot?: string | null;
  defaultAddress?: string | null;
  company?: string | null;
  jobScope?: string | null;
  /** Workshop visit number — the server pins the CCR onto this pair. */
  pairSeq?: number | null;
  onAssigned?: (runnerName: string, runnerEmail: string | null) => void;
  onClose: () => void;
}

interface LinkResponse {
  success: boolean;
  data?: { token: string; url: string; jobRef?: string };
  error?: string;
}

interface HandoffFacts {
  vehicleNumber: string | null;
  defaultTimeSlot?: string | null;
  defaultAddress?: string | null;
  company?: string | null;
  jobScope?: string | null;
}

/** The WhatsApp handoff text for a freshly minted runner link. */
function handoffMessage(f: HandoffFacts, url: string, jobRef?: string): string {
  return [
    `GOLDBELL CAR RENTAL - JOB ${jobRef ?? ''}`.trim(),
    '',
    `Vehicle: ${f.vehicleNumber ?? '—'}`,
    `Time: ${f.defaultTimeSlot ?? '—'}`,
    `Address: ${f.defaultAddress ?? '—'}`,
    `Customer: ${f.company ?? '—'}`,
    `Job: ${f.jobScope ?? '—'}`,
    '',
    `Open task: ${url}`,
    '(Expires in 48h)',
  ].join('\n');
}

async function postRunnerLink(payload: Record<string, unknown>): Promise<{ url: string; jobRef?: string }> {
  const res = await fetch('/api/runner/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const failed: LinkResponse = await res.json().catch(() => ({ success: false }));
    throw new Error(failed.error || 'Could not create runner link');
  }
  const json: LinkResponse = await res.json().catch(() => ({ success: false }));
  if (!json.success || !json.data) {
    throw new Error(json.error || 'Could not create runner link');
  }
  return json.data;
}

/** Roster names as select options; a prefilled off-roster name stays pickable. */
function runnerOptions(runners: PickupRunner[], current: string) {
  const names = [...new Set(runners.map((r) => r.name))];
  const all = current && !names.includes(current) ? [current, ...names] : names;
  return all.map((n) => ({ value: n, label: n }));
}

/**
 * Modal that creates a one-time runner link and opens a pre-filled
 * WhatsApp handoff message.
 */
export default function SendToRunnerModal({
  jobId,
  vehicleNumber,
  jobType = 'DETAILING',
  defaultName,
  defaultPhone,
  defaultTimeSlot,
  defaultAddress,
  company,
  jobScope,
  pairSeq,
  onAssigned,
  onClose,
}: Props) {
  const queryClient = useQueryClient();
  // Breakdown handoffs go to the SRT crew only; detailing keeps the full
  // CCR/SRT roster. Drives the roster filter and every label below.
  const isBreakdown = jobType === 'BREAKDOWN';
  const crewLabel = isBreakdown ? 'SRT' : 'CCR/SRT';
  const { runners, runnerName, runnerPhone, runnerUserId, runnerEmail, pickRunner } = useRunnerPick({
    isBreakdown,
    defaultName,
    defaultPhone,
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const canSubmit = runnerName.trim().length > 0 && !submitting;

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const name = runnerName.trim();
      const { url, jobRef } = await postRunnerLink({
        jobId,
        jobType,
        runnerName: name,
        runnerPhone: runnerPhone.trim(),
        ...(runnerUserId ? { runnerUserId } : {}),
        ...(pairSeq ? { pairSeq } : {}),
      });
      const message = handoffMessage({ vehicleNumber, defaultTimeSlot, defaultAddress, company, jobScope }, url, jobRef);
      // No phone in the wa.me URL: WhatsApp opens its chat picker so the
      // user can choose the group (or person). New tab keeps the CC open.
      window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
      toast.success(`Link sent to ${name}`);
      onAssigned?.(name, runnerEmail);
      void queryClient.invalidateQueries({ queryKey: ['detailing'] });
      void queryClient.invalidateQueries({ queryKey: ['detailing-job'] });
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send runner link';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={submitting ? () => {} : onClose}
      size="sm"
      title={modalTitle(`Send to ${crewLabel}`, vehicleNumber)}
      description="Creates a one-time link and opens WhatsApp to share it."
      footer={
        <ModalFooter
          primaryLabel="Send via WhatsApp"
          onPrimary={handleSubmit}
          loading={submitting}
          disabled={!canSubmit}
          primaryTitle={canSubmit ? undefined : `Pick a ${crewLabel} first`}
          hint={error ? <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{error}</p> : undefined}
        />
      }
    >
      <Select
        id="runner-name"
        label={`${crewLabel} name`}
        required
        placeholder="Select…"
        value={runnerName}
        onChange={(e) => pickRunner(e.target.value)}
        options={runnerOptions(runners, runnerName)}
        disabled={submitting}
      />
    </Modal>
  );
}
