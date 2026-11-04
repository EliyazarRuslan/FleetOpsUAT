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
import { activeWorkshopJobId, activeWorkshopRowVersion, useWorkshopSend, type PreopenCheckDetail, type WorkshopSendArgs, type WorkshopSent } from '../_lib/api';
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

interface SendFormProps {
  view: PreopenCheckDetail;
  actionIds: string[];
  canPickVendor: boolean;
  onSent?: () => void;
}

/** The job a WORKSHOP_ACTIVE offered, and the version to link with (null: the drawer's own). */
interface ActiveOffer {
  jobId: string;
  rowVersion: string | null;
}

function offerFrom(error: unknown): ActiveOffer | null {
  const jobId = activeWorkshopJobId(error);
  return jobId ? { jobId, rowVersion: activeWorkshopRowVersion(error) } : null;
}

/** The send call: toasts the outcome, or offers the vehicle's active job on WORKSHOP_ACTIVE. */
function useSendSubmit(view: PreopenCheckDetail, vendorName: string | undefined, onSent?: () => void) {
  const send = useWorkshopSend(view);
  const [activeJob, setActiveJob] = useState<ActiveOffer | null>(null);
  const submit = (args: WorkshopSendArgs) => send.mutate(args, {
    onSuccess: (out) => {
      setActiveJob(null);
      const msg = args.linkJobId ? { warn: false, text: `Linked to workshop job ${out.workshopJobId}` } : sentMessage(out, vendorName);
      if (msg.warn) toast.warning(msg.text);
      else toast.success(msg.text);
      onSent?.();
    },
    onError: (error) => {
      const offer = args.linkJobId ? null : offerFrom(error);
      setActiveJob(offer);
      if (!offer) toast.error(plainErrorMessage(error));
    },
  });
  return { submit, pending: send.isPending, activeJob };
}

/** Workshop name, optional vendor, and the send button (or the active-job link offer). */
function WorkshopSendForm({ view, actionIds, canPickVendor, onSent }: SendFormProps) {
  const id = useId();
  const vendors = useWorkshopVendors(canPickVendor);
  const [name, setName] = useState('');
  const [vendorId, setVendorId] = useState('');
  const vendorList = vendors.data ?? [];
  const vendorName = vendorList.find((v) => v.id === vendorId)?.name;
  const { submit, pending, activeJob } = useSendSubmit(view, vendorName, onSent);
  const count = actionIds.length;

  return (
    <>
      <p className="text-sm text-neutral-600">
        {count === 0 ? 'Tick the actions to send with the checkboxes above.' : `${count} ${count === 1 ? 'action' : 'actions'} picked`}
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
            options={vendorList.map((v) => ({ value: v.id, label: v.name }))}
          />
        )}
      </div>
      {activeJob && (
        <ActiveJobOffer
          jobId={activeJob.jobId}
          pending={pending}
          onLink={() => submit({ actionIds, workshopName: name, linkJobId: activeJob.jobId, rowVersion: activeJob.rowVersion ?? undefined })}
        />
      )}
      <div className="flex justify-end">
        <Button
          type="button"
          variant="command"
          size="sm"
          disabled={count === 0 || !name.trim() || pending}
          loading={pending && !activeJob}
          onClick={() => submit({ actionIds, workshopName: name, vendorId: canPickVendor ? vendorId : undefined })}
        >
          Send to workshop
        </Button>
      </div>
    </>
  );
}

/**
 * Send the picked prep actions to a workshop job (BODY_WORK when all are
 * bodywork, else GENERAL_REPAIR — the server decides), with an optional vendor
 * released to the vendor portal for a quote. Gated like the server: the
 * pre-open workshop action, workshop check-in, and status-change for a vendor.
 */
export default function WorkshopSend({ view, selected, onSent }: WorkshopSendProps) {
  const preopen = useModulePermissions(PREOPEN_MODULE);
  const workshopPerms = useModulePermissions('workshop');
  const canStart = workshopPerms.canDo('check-in');
  const canPickVendor = canStart && workshopPerms.canDo('status-change');
  const shown = actionsEditable(view.status) && preopen.canDo('preopen:workshop') && view.actions.some(sendable);

  if (!shown) return null;
  const picked = new Set(selected);
  const actionIds = view.actions.filter((a) => sendable(a) && picked.has(a.id)).map((a) => a.id);

  return (
    <PreopenSection title="Workshop">
      {canStart ? (
        <WorkshopSendForm view={view} actionIds={actionIds} canPickVendor={canPickVendor} onSent={onSent} />
      ) : (
        <p className="text-xs text-neutral-500">Sending to a workshop needs Workshop check-in permission.</p>
      )}
    </PreopenSection>
  );
}
