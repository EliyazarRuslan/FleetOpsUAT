'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import SectionHeader from '@/components/mobile/SectionHeader';
import {
  rejectedPhotoMessage,
  uploadOrQueuePhotosDetailed,
  type PickedPhoto,
  type RejectedPhoto,
} from '@/lib/mobile/photoUpload';
import { setFlash } from '@/lib/mobile/flash';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import { MobileApiError, getMobileToken } from '@/lib/mobile/client';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { clearStableClientId, CLAIM_CLIENT_ID_TTL_MS } from '@/lib/offline/clientId';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import { cn } from '@/lib/utils';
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
      if (photos.length > 0 && token) {
        const result = await uploadOrQueuePhotosDetailed(photos, token, { clientClaimId });
        photoUrls = result.urls;
        rejectedPhotos = result.rejected;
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

  // ── Back button ───────────────────────────────────────────────────────────

  const backButton = <MobileBackButton onClick={() => router.back()} label="Go back" />;

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader title="New Claim" leading={backButton} />

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto pb-32" noValidate>
        <div className="mx-auto max-w-lg px-4 py-5">
          {/* ── Category ─────────────────────────────────────────────── */}
          <SectionHeader title="Category" />
          <fieldset>
            <legend className="sr-only">Claim category</legend>
            <div className="grid grid-cols-2 gap-2">
              {CATEGORY_OPTIONS.map((opt) => {
                const active = category === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setCategory(opt.value);
                      if (fieldErrors.category) {
                        setFieldErrors((prev) => ({ ...prev, category: undefined }));
                      }
                    }}
                    className={cn(
                      'flex min-h-[56px] items-center justify-center rounded-lg border px-4 text-sm font-semibold transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-1',
                      active
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
                        : 'border-[var(--color-warm-border)] bg-white text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]',
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {fieldErrors.category && (
              <p className="mt-2 text-xs text-red-600">{fieldErrors.category}</p>
            )}
          </fieldset>

          {/* ── Amount ───────────────────────────────────────────────── */}
          <SectionHeader title="Amount" />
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

          {/* ── Details ──────────────────────────────────────────────── */}
          <SectionHeader title="Details" />
          <Textarea
            label="Description"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional — what is this claim for?"
          />

          {/* ── Photos ───────────────────────────────────────────────── */}
          <SectionHeader title="Photos" />
          <MobilePhotoPicker
            label="Claim Photos"
            value={photos}
            onChange={setPhotos}
            disabled={submitting}
          />

          {/* Spacer so content isn't hidden under sticky footer */}
          <div className="h-4" />
        </div>
      </form>

      {/* ── Sticky submit footer ──────────────────────────────────────── */}
      <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
        {submitError && (
          <p role="alert" className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {submitError}
          </p>
        )}
        {offlineFlash && (
          <p role="status" className="mb-2 text-center text-sm font-medium text-amber-700">
            Saved offline — will sync when back online.
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          loading={submitting}
          disabled={submitting}
          className="w-full font-semibold"
          onClick={handleSubmit}
        >
          {submitting ? 'Submitting…' : 'Submit Claim'}
        </Button>
      </div>
    </div>
  );
}
