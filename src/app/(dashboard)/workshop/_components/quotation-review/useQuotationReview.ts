'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { StaffPricingDto } from '@/lib/vendorPortal/staffDto';
import { MY_APPROVALS_KEY } from '@/app/(dashboard)/my-approvals/_lib/query-keys';
import { usePendingApprovals } from '@/app/(dashboard)/my-approvals/_components/usePendingApprovals';
import { ApiError, postJson } from '../quotationPanelShared';
import { factorsOf, isDirty, markupPayload, type Factors } from './reviewModel';
import { quotationContextKey, type ApproverContext } from './reviewTypes';

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? `Request failed (${res.status})`, res.status);
  }
  const body = (await res.json()) as { data: T };
  return body.data;
}

const NOT_ASSIGNEE = "Waiting for the assigned approver — this quote isn't in your approvals.";

/** Data + actions for the approver review drawer. `knownAssignee` = opened from My Approvals. */
export function useQuotationReview(qid: number, opts: { knownAssignee: boolean; onDecided: () => void }) {
  const queryClient = useQueryClient();
  const context = useQuery({
    queryKey: quotationContextKey(qid),
    queryFn: async ({ signal }) => readJson<ApproverContext>(await fetch(`/api/workshop/quotations/${qid}/context`, { signal })),
  });
  const inbox = usePendingApprovals();
  const [edited, setEdited] = useState<Factors | null>(null);

  const ctx = context.data;
  const saved = ctx ? factorsOf(ctx.quotation.pricing.items) : {};
  const factors = edited ?? saved;
  const dirty = edited !== null && isDirty(saved, edited);

  const refreshAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: quotationContextKey(qid) }),
      queryClient.invalidateQueries({ queryKey: ['workshop-quotations'] }),
      queryClient.invalidateQueries({ queryKey: ['workshop'] }),
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY }),
    ]);

  const saveMarkup = useMutation<StaffPricingDto, ApiError, Factors>({
    mutationFn: async (f) =>
      readJson<StaffPricingDto>(
        await fetch(`/api/workshop/quotations/${qid}/markup`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(markupPayload(f)),
        }),
      ),
    onSuccess: async () => {
      toast.success('Markup saved');
      setEdited(null);
      await queryClient.invalidateQueries({ queryKey: quotationContextKey(qid) });
    },
    onError: (e) => toast.error(e.message),
  });

  const approve = useMutation<unknown, ApiError, void>({
    // Bound to the revision on screen: a quote amended since then answers 409.
    mutationFn: () => postJson(`/api/workshop/quotations/${qid}/approve`, { expectedRevision: ctx?.quotation.revision }),
    onSuccess: async () => {
      toast.success('Quotation approved');
      await refreshAll();
      opts.onDecided();
    },
    // A 409 (amended / decided meanwhile) reloads the drawer so the approver sees the latest lines.
    onError: () => queryClient.invalidateQueries({ queryKey: quotationContextKey(qid) }),
  });
  const reject = useMutation<unknown, ApiError, string>({
    mutationFn: (reason) => postJson(`/api/workshop/quotations/${qid}/reject`, { reason }),
    onSuccess: async () => {
      toast.success('Quotation sent back to the vendor');
      await refreshAll();
      opts.onDecided();
    },
  });

  const inInbox = inbox.data?.data?.some((i) => i.objectType === 'QUOTATION' && i.objectId === String(qid)) ?? false;
  // Vendor quotes always run through the engine, so the inbox is authoritative;
  // otherwise (legacy quotes, inbox unavailable) the server decides and its 403 is shown.
  const blockedReason =
    !opts.knownAssignee && ctx?.vendor && inbox.isSuccess && !inInbox ? NOT_ASSIGNEE : null;
  const decisionError = (approve.error ?? reject.error)?.message ?? null;

  return { context, ctx, factors, setFactors: setEdited, dirty, saveMarkup, approve, reject, blockedReason, decisionError };
}
