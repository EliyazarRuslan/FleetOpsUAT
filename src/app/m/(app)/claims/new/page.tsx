'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import { uploadOrQueuePhotos, type PickedPhoto } from '@/lib/mobile/photoUpload';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import { mobileApi, MobileApiError, getMobileToken, genId } from '@/lib/mobile/client';
import { enqueue } from '@/lib/offline/queue';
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

// ── Section header (matches the detailing form) ───────────────────────────────

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="mb-3 mt-6 first:mt-0">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-[var(--color-primary-dark)]">
        {title}
      </p>
      <div className="mt-1 h-px bg-[var(--color-warm-border)]" />
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

/**
 * New customer-claim capture form — mobile-web console.
 *
 * Category picker (ERP / Parking / Petrol / Damages), SGD amount, optional
 * description and photos. Mirrors the detailing report's offline-tolerant
 * submit: a stable `clientClaimId` is generated on mount for idempotency,
 * photos upload (or queue) via {@link uploadOrQueuePhotos} carrying that id,
 * then the claim is POSTed (or enqueued when offline) and we navigate back to
 * the My Claims list.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function NewClaimPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  // Stable client claim id for idempotent retry — generated once on mount.
  const [clientClaimId] = useState<string>(() => genId());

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
      let photoUrls: string[] = [];
      if (photos.length > 0 && token) {
        photoUrls = await uploadOrQueuePhotos(photos, token, { clientClaimId });
      }

      const claimPayload = {
        category: category as ClaimCategory,
        amount: result.amountValue,
        clientClaimId,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(photoUrls.length > 0 ? { photoUrls } : {}),
      };

      // Offline: queue the claim (clientClaimId dedupes server-side; photos
      // already queued by uploadOrQueuePhotos) and surface a "Saved offline"
      // confirmation, then navigate back — it will sync on reconnect.
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueue({
          id: clientClaimId,
          url: '/api/mobile/customer-claims',
          method: 'POST',
          kind: 'customer-claim',
          createdAt: Date.now(),
          body: claimPayload,
        });
        setOfflineFlash(true);
        setTimeout(() => {
          void queryClient.invalidateQueries({ queryKey: ['mobile-claims'] });
          router.replace('/m/claims');
        }, 1200);
        return;
      }

      await mobileApi.post<{ id: string; claimRef: string }>(
        '/api/mobile/customer-claims',
        claimPayload,
      );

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

  const backButton = (
    <button
      type="button"
      onClick={() => router.back()}
      aria-label="Go back"
      className="flex size-9 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-[var(--color-primary-50)] hover:text-[var(--color-primary-dark)]"
    >
      <svg
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
    </button>
  );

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
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-50,#FEF3E2)] text-[var(--color-primary-dark,#B37A0E)]'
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
          <p role="alert" className="mb-2 text-center text-sm font-medium text-red-600">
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
