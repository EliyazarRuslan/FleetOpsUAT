'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { formatCurrency } from '@/lib/utils';
import { humanizeCategory, type CustomerClaimDto } from './claimTypes';
import ClaimDetails from './ClaimDetails';
import ClaimPhotoGrid from './ClaimPhotoGrid';
import ClaimActionPanel from './ClaimActionPanel';

interface ClaimReviewModalProps {
  /** When non-null the modal is open and fetches the claim by id. */
  claimId: string | null;
  onClose: () => void;
}

interface ClaimResponse {
  success: boolean;
  data?: CustomerClaimDto;
  error?: string;
}

export default function ClaimReviewModal({ claimId, onClose }: ClaimReviewModalProps) {
  const queryClient = useQueryClient();
  const isOpen = claimId !== null;

  const { data, isPending, isError, error, refetch } = useQuery<ClaimResponse>({
    queryKey: ['customer-claim', claimId],
    enabled: isOpen,
    queryFn: async () => {
      const res = await fetch(`/api/customer-claims/${claimId}`);
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
      let json: ClaimResponse;
      try {
        json = (await res.json()) as ClaimResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      return json;
    },
    refetchOnWindowFocus: false,
  });

  const claim = data?.data;

  const headerNode = (
    <div className="min-w-0">
      <h2 className="truncate text-base font-semibold text-ink">
        {claim ? `Claim ${claim.claimRef}` : 'Field claim'}
      </h2>
      {claim && (
        <p className="mt-0.5 truncate text-xs text-neutral-500">
          {humanizeCategory(claim.category)} · {formatCurrency(Number(claim.amount))}
        </p>
      )}
    </div>
  );

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      variant="modal"
      size="lg"
      blockBackdropClose
      header={headerNode}
    >
      <div className="px-6 py-5">
        {isPending ? (
          <div className="flex items-center justify-center gap-3 py-16 text-sm text-neutral-500">
            <Spinner size="sm" />
            Loading claim…
          </div>
        ) : isError || !claim ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-3 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/60 px-6 py-10 text-center"
          >
            <p className="text-sm font-semibold text-ink">Failed to load claim</p>
            <p className="text-xs text-neutral-500">
              {error instanceof Error ? error.message : 'The claim could not be retrieved.'}
            </p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <ClaimBody
            claim={claim}
            onClose={onClose}
            onMutated={() => {
              void queryClient.invalidateQueries({ queryKey: ['customer-claims'] });
              void refetch();
            }}
          />
        )}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ *
 * Claim body — composes details, gallery, and the action panel
 * ------------------------------------------------------------------ */

function ClaimBody({
  claim,
  onClose,
  onMutated,
}: {
  claim: CustomerClaimDto;
  onClose: () => void;
  onMutated: () => void;
}) {
  return (
    <div className="space-y-5">
      <ClaimDetails claim={claim} />
      <ClaimPhotoGrid claim={claim} />
      <ClaimActionPanel claim={claim} onClose={onClose} onMutated={onMutated} />
    </div>
  );
}
