'use client';

import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { vendorApi } from '@/lib/vendorPortal/client';
import type { VendorLine } from '@/lib/vendorPortal/totals';
import { useVendorMutation } from '@/lib/vendorPortal/useVendorMutation';
import type { VendorQuotationDto } from '../../../../_lib/types';
import { MODE_COPY, type EditMode } from './editorModel';

export interface SendVars {
  action: EditMode;
  lines: VendorLine[];
  expectedRevision: number;
  notes?: string;
}

export interface WithdrawVars {
  expectedRevision: number;
  reason?: string;
}

/** Everything the vendor changes on a job refreshes the job, the lists and the KPIs. */
export function useRefreshJob(jobId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vendor', 'job', jobId] }),
      queryClient.invalidateQueries({ queryKey: ['vendor', 'kpis'] }),
      queryClient.invalidateQueries({ queryKey: ['vendor', 'jobs'] }),
    ]);
}

function sendQuote(jobId: string, quotationId: number, vars: SendVars, idempotencyKey: string) {
  if (vars.action === 'supplementary') {
    return vendorApi.send<VendorQuotationDto>(
      'POST', `/api/vendor/jobs/${encodeURIComponent(jobId)}/supplementary`, { lines: vars.lines, notes: vars.notes }, { idempotencyKey },
    );
  }
  return vendorApi.send<VendorQuotationDto>('PATCH', `/api/vendor/quotations/${quotationId}`, vars, { idempotencyKey });
}

/** Submit / amend / supplementary / withdraw — one Idempotency-Key per intent, reused on retry. */
export function useQuoteActions(jobId: string, quotationId: number) {
  const refresh = useRefreshJob(jobId);

  const send = useVendorMutation<VendorQuotationDto, SendVars>({
    mutationFn: (vars, { idempotencyKey }) => sendQuote(jobId, quotationId, vars, idempotencyKey),
    onSuccess: async (_dto, vars) => {
      toast.success(MODE_COPY[vars.action].toast);
      await refresh();
    },
  });

  const withdraw = useVendorMutation<VendorQuotationDto, WithdrawVars>({
    mutationFn: (vars, { idempotencyKey }) =>
      vendorApi.send<VendorQuotationDto>('PATCH', `/api/vendor/quotations/${quotationId}`, { action: 'withdraw', ...vars }, { idempotencyKey }),
    onSuccess: async () => {
      toast.success('Quote withdrawn');
      await refresh();
    },
  });

  return { send, withdraw };
}
