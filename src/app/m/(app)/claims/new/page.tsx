'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import StickyActionBar from '@/components/mobile/kit/StickyActionBar';
import {
  rejectedPhotoMessage,
  uploadOrQueuePhotosDetailed,
  type PhotoUploadResult,
  type PickedPhoto,
  type RejectedPhoto,
} from '@/lib/mobile/photoUpload';
import { showReceipt } from '@/lib/mobile/receiptStore';
import { claimReceipt } from './_lib/claimReceipt';
import { CategoryGrid, ClaimReview, ClaimStep } from './_components/ClaimFormParts';
import { reviewAmount } from './_lib/reviewAmount';
import { setFlash } from '@/lib/mobile/flash';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import { MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { clearStableClientId, CLAIM_CLIENT_ID_TTL_MS } from '@/lib/offline/clientId';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import type { CustomerClaimDto } from '@/lib/mobile/types';

// ── Constants ────────────────────────────────────────────────────────────────

type ClaimCategory = CustomerClaimDto['category'];

const CATEGORY_OPTIONS: { value: ClaimCategory; label: string }[] = [
  { value: 'ERP', label: 'ERP' },
  { value: 'PARKING', label: 'Parking' },
  { value: 'PETROL', label: 'Petrol' },
  { value: 'DAMAGES', label: 'Damages' },
];

// ── Page ──────────────────────────────────────────────────────────────────────

/**
 * New customer-claim capture form — mobile-web console.
 *
 * Category picker (ERP / Parking / Petrol / Damages), SGD amount, optional
 * description and photos. Mirrors the detailing report's offline-tolerant
 * submit: a stable `clientClaimId` is generated on mount for idempotency,
 * photos upload (or queue) via {@link uploadOrQueuePhotosDetailed} carrying
 * that id, then the claim goes through `submitOrQueue` (sent, or queued when
 * offline / the link is dead) and we navigate back to the My Claims list.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function NewClaimPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { online } = useOfflineQueue();

  // Stable client claim id for idempotent retry — persisted under the
  // `claim:new` scope so a remount (e.g. Android killing the tab after a
  // queued offline submit) reuses the same id instead of minting a new one,
  // which would let a second submit enqueue a second item. Cleared on ANY
  // outcome (sent or queued — the queued item already carries the id) so the
  // next claim gets a fresh one.
  const clientClaimId = useStableClientId('claim:new', CLAIM_CLIENT_ID_TTL_MS);

  const [category, setCategory] = useState<ClaimCategory | ''>('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [offlineFlash, setOfflineFlash] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ category?: string; amount?: string }>({});

  // ── Validation ──────────────────────────────────────────────────────────

  function validate(): { ok: false } | { ok: true; amountValue: number } {
    const errors: { category?: string; amount?: string } = {};
    if (!category) errors.category = 'Select a category.';

    const amountValue = Number.parseFloat(amount);
    if (!amount.trim() || !Number.isFinite(amountValue) || amountValue <= 0) {
      errors.amount = 'Enter an amount greater than 0.';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !category) return { ok: false };
    return { ok: true, amountValue };
  }

  // ── Submit ────────────────────────────────────────────────────────────────

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const result = validate();
    if (!result.ok) return;

    setSubmitError('');
    setSubmitting(true);

    try {
      const token = getMobileToken();

      // Upload photos before posting the claim — each carries the clientClaimId
      // so a queued (offline) upload can be reconciled with the claim later.
      // A photo the server permanently refuses (413 too-large, etc.) is
      // durably parked under Sync by the upload helper — `rejectedPhotos` is
      // only read here for a diagnostic log, never re-held in this form.
      let photoUrls: string[] = [];
      let rejectedPhotos: RejectedPhoto[] = [];
      let tally: PhotoUploadResult | null = null;
      if (photos.length > 0 && token) {
        tally = await uploadOrQueuePhotosDetailed(photos, token, { clientClaimId });
        photoUrls = tally.urls;
        rejectedPhotos = tally.rejected;
      }

      const claimPayload = {
        category: category as ClaimCategory,
        amount: result.amountValue,
        clientClaimId,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(photoUrls.length > 0 ? { photoUrls } : {}),
      };

      // Send now, or queue when offline / the link is dead (clientClaimId
      // dedupes server-side; photos already uploaded, queued, or — if
      // permanently refused — durably parked under Sync by
      // uploadOrQueuePhotosDetailed).
      // Deliberately no `scope`: the claim id is cleared on every outcome
      // right below, so a background drain must not clear whatever id the
      // NEXT claim is using.
      const outcome = await submitOrQueue<{ id: string; claimRef: string }>({
        id: clientClaimId,
        url: '/api/mobile/customer-claims',
        body: claimPayload,
        kind: 'customer-claim',
      });

      // Cleared on ANY outcome — a queued item already carries this id, and a
      // sent one no longer needs it. Either way the next claim gets a fresh id.
      clearStableClientId('claim:new');

      if (rejectedPhotos.length > 0) {
        console.warn(
          `[customer claim] ${rejectedPhotos.length} photo(s) refused — parked under Sync (needs attention)`,
        );
        setFlash(rejectedPhotoMessage(rejectedPhotos), 'warning');
      }

      showReceipt(
        claimReceipt({
          clientClaimId,
          categoryLabel: CATEGORY_OPTIONS.find((o) => o.value === category)?.label ?? 'Customer',
          amountSgd: result.amountValue,
          queued: outcome.status === 'queued',
          tally,
          picked: photos.length,
          submittedAt: Date.now(),
        }),
      );

      if (outcome.status === 'queued') {
        setOfflineFlash(true);
        setTimeout(() => {
          void queryClient.invalidateQueries({ queryKey: ['mobile-claims'] });
          router.replace('/m/claims');
        }, 1200);
        return;
      }

      void queryClient.invalidateQueries({ queryKey: ['mobile-claims'] });
      router.replace('/m/claims');
    } catch (err) {
      setSubmitError(
        err instanceof MobileApiError ? err.message : 'Submission failed. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────

  const categoryLabel = CATEGORY_OPTIONS.find((o) => o.value === category)?.label ?? null;
  const pickCategory = (value: ClaimCategory) => {
    setCategory(value);
    if (fieldErrors.category) setFieldErrors((prev) => ({ ...prev, category: undefined }));
  };

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader title="New claim" leading={<MobileBackButton onClick={() => router.back()} label="Go back" />} />

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto" noValidate>
        <div className="mx-auto flex max-w-lg md:max-w-none flex-col gap-3 px-4 py-4">
          <ClaimStep id="claim-category" step={1} title="What is it for?">
            <CategoryGrid options={CATEGORY_OPTIONS} value={category} error={fieldErrors.category} onPick={pickCategory} />
          </ClaimStep>

          <ClaimStep id="claim-amount" step={2} title="Amount" hint="Exactly as shown on the receipt.">
            <Input
              label="Amount (SGD)"
              inputSize="lg"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (fieldErrors.amount) {
                  setFieldErrors((prev) => ({ ...prev, amount: undefined }));
                }
              }}
              placeholder="e.g. 12.50"
              error={fieldErrors.amount}
              required
            />
          </ClaimStep>

          <ClaimStep
            id="claim-receipt"
            step={3}
            title="Receipt photo"
            hint="Photograph the whole receipt so the amount and date can be read."
          >
            <MobilePhotoPicker label="Receipt photos" value={photos} onChange={setPhotos} disabled={submitting} />
          </ClaimStep>

          <ClaimStep id="claim-details" step={4} title="Details (optional)">
            <Textarea
              label="Description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this claim for?"
            />
          </ClaimStep>

          <ClaimReview category={categoryLabel} amount={reviewAmount(amount)} photos={photos.length} />
        </div>

        <StickyActionBar
          status={<ClaimFooterStatus error={submitError} offlineFlash={offlineFlash} />}
          primary={{
            label: submitting ? 'Submitting…' : 'Submit claim',
            onClick: handleSubmit,
            loading: submitting,
            disabled: submitting,
            effect: online ? CLAIM_EFFECT.online : CLAIM_EFFECT.offline,
          }}
        />
      </form>
    </div>
  );
}

const CLAIM_EFFECT = {
  online: 'Sends the claim to the office. It is not approved until the office approves it.',
  offline: 'You are offline — the claim is saved on this phone and sends when you reconnect.',
} as const;

function ClaimFooterStatus({ error, offlineFlash }: { error: string; offlineFlash: boolean }) {
  if (error) {
    return (
      <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-[var(--color-danger)]">
        {error}
      </p>
    );
  }
  if (offlineFlash) {
    return (
      <p role="status" className="font-medium text-[var(--color-warning)]">
        Saved on this phone — waiting to send.
      </p>
    );
  }
  return null;
}
