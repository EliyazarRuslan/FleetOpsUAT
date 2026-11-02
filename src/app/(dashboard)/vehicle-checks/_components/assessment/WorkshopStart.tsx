'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { useSettleActions, useWorkshopVendors } from '../../_lib/assessment/settle';
import type { AssessmentView } from '../../_lib/assessment/types';

interface WorkshopStartProps {
  view: AssessmentView;
  /** workshop::check-in. */
  canStart: boolean;
  /** workshop::status-change — picking a vendor releases the job to its portal. */
  canPickVendor: boolean;
}

/** "Start workshop job" (BODY_WORK) with an optional vendor → vendor-portal quote. */
export default function WorkshopStart({ view, canStart, canPickVendor }: WorkshopStartProps) {
  const id = useId();
  const { workshop } = useSettleActions(view);
  const vendors = useWorkshopVendors(canStart && canPickVendor && !view.workshopJobId);
  const [name, setName] = useState('');
  const [vendorId, setVendorId] = useState('');

  if (view.workshopJobId) {
    return <p className="text-sm text-neutral-600">Workshop job started · <span className="font-mono">{view.workshopJobId}</span></p>;
  }
  if (!canStart) return <p className="text-xs text-neutral-500">Starting a workshop job needs Workshop check-in permission.</p>;

  const vendorName = (vendors.data ?? []).find((v) => v.id === vendorId)?.name;
  return (
    <div className="flex flex-col gap-3 border-t border-[var(--color-warm-border)] pt-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input id={`${id}-name`} label="Workshop" inputSize="sm" value={name} maxLength={255} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bodyshop A" />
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
      <div className="flex justify-end">
        <Button
          variant="command"
          size="sm"
          disabled={!name.trim() || workshop.isPending}
          loading={workshop.isPending}
          onClick={() => workshop.mutate({ workshopName: name, vendorId }, {
            onSuccess: (out) => {
              if (out.vendor && !out.vendor.ok) toast.warning(`Workshop job started — ${out.vendor.error}`);
              else toast.success(vendorName ? `Workshop job started and sent to ${vendorName} for a quote` : 'Workshop job started');
            },
            onError: (error) => toast.error(plainErrorMessage(error)),
          })}
        >
          Start workshop job
        </Button>
      </div>
    </div>
  );
}
