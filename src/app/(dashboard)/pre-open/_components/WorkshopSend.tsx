'use client';

import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { WORKSHOP_NAME_MAX } from '@/lib/preopen/actionSchemas';
import { actionsEditable } from '@/lib/preopen/lifecycle';
import { PREOPEN_MODULE } from '@/lib/preopen/types';
import { WORKSHOP_VENDORS_KEY, fetchWorkshopVendors } from '../../workshop/_components/vendor-not-set/vendorNotSet';
import { activeWorkshopJobId, useWorkshopSend, type PreopenCheckDetail, type WorkshopSendArgs, type WorkshopSent } from '../_lib/api';
import PreopenSection from './PreopenSection';

interface WorkshopSendProps {
  view: PreopenCheckDetail;
  /** Action ids picked in the actions panel (Task 3.16). */
  selected: readonly string[];
  /** After a send or link succeeded (the panel clears its picks). */
  onSent?: () => void;
}

type Action = PreopenCheckDetail['actions'][number];

/** OPEN / IN_PROGRESS and not yet on a workshop job: what the server accepts (Task 3.6). */
const sendable = (a: Action): boolean => (a.status === 'OPEN' || a.status === 'IN_PROGRESS') && a.workshopJobId === null;

/** Active workshop vendors — the same query (and cache) as Workshop → Vendor not set. */
function useWorkshopVendors(enabled: boolean) {
  return useQuery({ queryKey: WORKSHOP_VENDORS_KEY, queryFn: fetchWorkshopVendors, enabled, staleTime: 5 * 60_000 });
}

function sentMessage(out: WorkshopSent, vendorName: string | undefined): { warn: boolean; text: string } {
  const started = `Workshop job ${out.workshopJobId} started`;
  if (out.vendor && !out.vendor.ok) return { warn: true, text: `${started} — ${out.vendor.error}` };
  return { warn: false, text: vendorName ? `${started} and sent to ${vendorName} for a quote` : started };
}

interface ActiveJobProps {
  jobId: string;
  pending: boolean;
  onLink: () => void;
}

/** WORKSHOP_ACTIVE: the vehicle already has a job; linking only stamps the actions onto it. */
function ActiveJobOffer({ jobId, pending, onLink }: ActiveJobProps) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-sm text-[var(--status-warning-fg)]">
      <span>This vehicle already has an active workshop job <span className="font-mono">{jobId}</span>.</span>
      <Button type="button" variant="command" size="sm" loading={pending} disabled={pending} onClick={onLink}>
        {`Link to job ${jobId}`}
      </Button>
    </div>
  );
}

/**
 * Send the picked prep actions to a workshop job (BODY_WORK when all are
 * bodywork, else GENERAL_REPAIR — the server decides), with an optional vendor
 * released to the vendor portal for a quote. Gated like the server: the
 * pre-open workshop action, workshop check-in, and status-change for a vendor.
 */
export default function WorkshopSend({ view, selected, onSent }: WorkshopSendProps) {
  const id = useId();
  const preopen = useModulePermissions(PREOPEN_MODULE);
  const workshopPerms = useModulePermissions('workshop');
  const canStart = workshopPerms.canDo('check-in');
  const canPickVendor = canStart && workshopPerms.canDo('status-change');
  const shown = actionsEditable(view.status) && preopen.canDo('preopen:workshop') && view.actions.some(sendable);
  const vendors = useWorkshopVendors(shown && canPickVendor);
  const send = useWorkshopSend(view);
  const [name, setName] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [activeJob, setActiveJob] = useState<string | null>(null);

  if (!shown) return null;
  const picked = new Set(selected);
  const actionIds = view.actions.filter((a) => sendable(a) && picked.has(a.id)).map((a) => a.id);
  const vendorName = (vendors.data ?? []).find((v) => v.id === vendorId)?.name;

  const submit = (args: WorkshopSendArgs) => send.mutate(args, {
    onSuccess: (out) => {
      setActiveJob(null);
      const msg = args.linkJobId ? { warn: false, text: `Linked to workshop job ${out.workshopJobId}` } : sentMessage(out, vendorName);
      if (msg.warn) toast.warning(msg.text);
      else toast.success(msg.text);
      onSent?.();
    },
    onError: (error) => {
      const jobId = args.linkJobId ? null : activeWorkshopJobId(error);
      setActiveJob(jobId);
      if (!jobId) toast.error(plainErrorMessage(error));
    },
  });

  return (
    <PreopenSection title="Workshop">
      {!canStart ? (
        <p className="text-xs text-neutral-500">Sending to a workshop needs Workshop check-in permission.</p>
      ) : (
        <>
          <p className="text-sm text-neutral-600">
            {actionIds.length === 0
              ? 'Tick the actions to send with the checkboxes above.'
              : `${actionIds.length} ${actionIds.length === 1 ? 'action' : 'actions'} picked`}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input id={`${id}-name`} label="Workshop" inputSize="sm" value={name} maxLength={WORKSHOP_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bodyshop A" />
            {canPickVendor && (
              <Select
                id={`${id}-vendor`}
                label="Vendor (optional)"
                selectSize="sm"
                placeholder="No vendor quote"
                value={vendorId}
                onChange={(e) => setVendorId(e.target.value)}
                options={(vendors.data ?? []).map((v) => ({ value: v.id, label: v.name }))}
              />
            )}
          </div>
          {activeJob && (
            <ActiveJobOffer jobId={activeJob} pending={send.isPending} onLink={() => submit({ actionIds, workshopName: name, linkJobId: activeJob })} />
          )}
          <div className="flex justify-end">
            <Button
              type="button"
              variant="command"
              size="sm"
              disabled={actionIds.length === 0 || !name.trim() || send.isPending}
              loading={send.isPending && !activeJob}
              onClick={() => submit({ actionIds, workshopName: name, vendorId: canPickVendor ? vendorId : undefined })}
            >
              Send to workshop
            </Button>
          </div>
        </>
      )}
    </PreopenSection>
  );
}
