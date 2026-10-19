'use client';

import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { vendorApi } from '@/lib/vendorPortal/client';
import type { VendorLine } from '@/lib/vendorPortal/totals';
import { useVendorMutation } from '@/lib/vendorPortal/useVendorMutation';
import type { VendorQuotationDto } from '../../../../_lib/types';

export interface SendVars {
  action: 'submit' | 'amend';
  lines: VendorLine[];
  expectedRevision: number;
  notes?: string;
}

export interface WithdrawVars {
  expectedRevision: number;
  reason?: string;
}

/** Submit / amend / withdraw — one Idempotency-Key per intent, reused on retry. */
export function useQuoteActions(jobId: string, quotationId: number) {
  const queryClient = useQueryClient();
  const path = `/api/vendor/quotations/${quotationId}`;
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vendor', 'job', jobId] }),
      queryClient.invalidateQueries({ queryKey: ['vendor', 'kpis'] }),
      queryClient.invalidateQueries({ queryKey: ['vendor', 'jobs'] }),
    ]);

  const send = useVendorMutation<VendorQuotationDto, SendVars>({
    mutationFn: (vars, { idempotencyKey }) => vendorApi.send<VendorQuotationDto>('PATCH', path, vars, { idempotencyKey }),
    onSuccess: async (_dto, vars) => {
      toast.success(vars.action === 'amend' ? 'Amended quote sent to Goldbell' : 'Quote sent to Goldbell');
      await refresh();
    },
  });

  const withdraw = useVendorMutation<VendorQuotationDto, WithdrawVars>({
    mutationFn: (vars, { idempotencyKey }) =>
      vendorApi.send<VendorQuotationDto>('PATCH', path, { action: 'withdraw', ...vars }, { idempotencyKey }),
    onSuccess: async () => {
      toast.success('Quote withdrawn');
      await refresh();
    },
  });

  return { send, withdraw };
}
