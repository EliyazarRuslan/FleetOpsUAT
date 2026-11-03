'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ErrorState from '@/components/ui/ErrorState';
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

  const [dirty, setDirty] = useState(false);
  const close = () => {
    setDirty(false);
    onClose();
  };

  return (
    <Modal
      open={isOpen}
      onClose={close}
      size="lg"
      dirty={dirty}
      title={claim ? `Review claim · ${claim.claimRef}` : 'Review claim'}
      description={claim ? `${humanizeCategory(claim.category)} · ${formatCurrency(Number(claim.amount))}` : undefined}
    >
      {isPending ? (
        <div className="flex items-center justify-center gap-3 py-16 text-sm text-neutral-500">
          <Spinner size="sm" />
          Loading claim…
        </div>
      ) : isError || !claim ? (
        <ErrorState what="this claim" error={error} onRetry={refetch} bare />
      ) : (
        <div className="space-y-5">
          <ClaimDetails claim={claim} />
          <ClaimPhotoGrid claim={claim} />
          <ClaimActionPanel
            claim={claim}
            onDirty={setDirty}
            onMutated={() => {
              void queryClient.invalidateQueries({ queryKey: ['customer-claims'] });
              void refetch();
            }}
          />
        </div>
      )}
    </Modal>
  );
}
