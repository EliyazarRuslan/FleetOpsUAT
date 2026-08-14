'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import StatusBadge from '@/components/ui/StatusBadge';
import { mobileApi, mobileRequest, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type {
  VehicleVoucherForm,
  VoucherFieldValue,
  VoucherFormData,
} from '@/lib/vehicleVouchers/types';
import VoucherSectionCard from '../_components/VoucherSectionCard';
import SignatureSlotCard from '../_components/SignatureSlotCard';
import {
  findVoucherTemplate,
  sectionProgress,
  templateSignatureSlots,
  visibleSignatureSlots,
} from '../_components/formHelpers';
import { uploadSignature } from '../_components/signatureUpload';
import { openVoucherPdf } from '../_components/openPdf';

const AUTOSAVE_DELAY_MS = 800;

/**
 * Voucher editor — the field surface that replaces the paper pad.
 *
 * A DRAFT autosaves as the CCR taps through the checklist, then collects the
 * signatures on-screen; Generate turns it into the official PDF and the form
 * becomes a read-only record.
 */
export default function VoucherFormEditorPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useMobileAuth();
  const voucherId = params.id;

  const { data: form, isLoading, error, refetch } = useQuery<VehicleVoucherForm>({
    queryKey: ['mobile-voucher-form', voucherId],
    queryFn: () => mobileApi.get<VehicleVoucherForm>(`/api/mobile/voucher-forms/${voucherId}`),
  });

  const [formData, setFormData] = useState<VoucherFormData>({});
  // Which loaded voucher the local edits belong to — re-seeds if the route
  // swaps to another voucher without unmounting.
  const [seededFor, setSeededFor] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState('');
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  // Seed local edits from the server copy on first load (render-phase sync —
  // no effect round-trip, so the first paint already shows the prefilled job
  // details).
  if (form && seededFor !== form.id) {
    setSeededFor(form.id);
    setFormData(form.formData ?? {});
  }

  const template = form ? findVoucherTemplate(form.voucherType) : null;
  const isDraft = form?.status === 'DRAFT';
  const readOnly = !isDraft;

  async function save(next: VoucherFormData) {
    setSaving(true);
    setSaveError('');
    try {
      await mobileRequest<VehicleVoucherForm>(`/api/mobile/voucher-forms/${voucherId}`, {
        method: 'PATCH',
        body: { formData: next },
      });
      setSavedFlash(true);
    } catch (err) {
      setSaveError(err instanceof MobileApiError ? err.message : 'Could not save your changes.');
    } finally {
      setSaving(false);
    }
  }

  function handleChange(key: string, value: VoucherFieldValue) {
    const next = { ...formData, [key]: value };
    setFormData(next);
    if (!isDraft) return;
    // Debounced — a checklist run is dozens of taps, and one PATCH per tap
    // would fight the CCR's connection.
    setSavedFlash(false);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(next), AUTOSAVE_DELAY_MS);
  }

  async function confirmSignature(slotKey: string, name: string, blob: Blob) {
    const url = await uploadSignature(blob);
    await mobileApi.post(`/api/mobile/voucher-forms/${voucherId}/sign`, { slotKey, name, url });
    await refetch();
  }

  async function generate() {
    setGenerating(true);
    setGenerateError('');
    try {
      const result = await mobileApi.post<{ pdfUrl: string }>(
        `/api/mobile/voucher-forms/${voucherId}/generate`,
      );
      setGeneratedUrl(result.pdfUrl);
      await refetch();
    } catch (err) {
      setGenerateError(
        err instanceof MobileApiError ? err.message : 'Could not generate the voucher PDF.',
      );
    } finally {
      setGenerating(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
        <MobileHeader title="Voucher" leading={<MobileBackButton onClick={() => router.back()} />} />
        <div className="flex flex-1 justify-center py-20">
          <Spinner size="lg" />
        </div>
      </div>
    );
  }

  if (error || !form || !template) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
        <MobileHeader title="Voucher" leading={<MobileBackButton onClick={() => router.back()} />} />
        <p role="alert" className="p-6 text-center text-sm text-[var(--color-danger)]">
          {error instanceof MobileApiError
            ? error.message
            : !template && form
              ? `Unknown voucher template "${form.voucherType}".`
              : 'Could not load this voucher.'}
        </p>
      </div>
    );
  }

  if (generatedUrl) {
    return (
      <GeneratedScreen
        voucherNo={form.voucherNo}
        voucherId={form.id}
        onDone={() => router.push('/m/voucher-forms')}
      />
    );
  }

  // Render only the active leg's pair (rental vouchers stage open → close);
  // Generate still checks EVERY required slot on the template, so a rental
  // PDF keeps waiting for both legs.
  const slots = visibleSignatureSlots(template, form.signatures);
  const signatureBySlot = new Map(form.signatures.map((s) => [s.slotKey, s]));
  const requiredSlots = templateSignatureSlots(template).filter((entry) => entry.slot.required);
  const missingRequired = requiredSlots.some((entry) => !signatureBySlot.has(entry.slot.key));
  // Templates that mark nothing required still need someone to have signed
  // before a PDF is worth issuing.
  const canGenerate = requiredSlots.length > 0 ? !missingRequired : form.signatures.length > 0;

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      {/* Header + progress rail travel together — wrapping them in one sticky
          box avoids pinning the rail to a hardcoded header height. */}
      <div className="sticky top-0 z-30">
        <MobileHeader
          title={template.shortTitle}
          subtitle={[form.voucherNo, form.vehicleNumber].filter(Boolean).join(' · ')}
          leading={<MobileBackButton onClick={() => router.push('/m/voucher-forms')} label="Back to vouchers" />}
          actions={<StatusBadge tone={form.status === 'SIGNED' ? 'success' : 'warning'} size="sm">{form.status}</StatusBadge>}
        />

        {/* One bar per section, filled as that section completes. */}
        <div className="flex items-center gap-2 border-b border-[var(--color-warm-border)] bg-white/95 px-4 py-2 backdrop-blur">
          <div className="flex flex-1 gap-1.5">
            {template.sections.map((section) => (
              <span
                key={section.key}
                title={section.title}
                className={`h-1.5 flex-1 rounded-full ${
                  sectionProgress(section, formData).complete
                    ? 'bg-[var(--color-primary)]'
                    : 'bg-[var(--color-warm-border)]'
                }`}
              />
            ))}
          </div>
          {isDraft && (
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-label text-neutral-400">
              {saving ? 'Saving…' : savedFlash ? 'Saved ✓' : ''}
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-3 p-4 pb-8">
        {saveError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {saveError}
          </p>
        )}

        {template.sections.map((section, i) => (
          <VoucherSectionCard
            key={section.key}
            section={section}
            index={i + 1}
            data={formData}
            onChange={handleChange}
            readOnly={readOnly}
          />
        ))}

        {slots.length > 0 && (
          <section className="space-y-3 pt-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
                Signatures
              </span>
              <span className="h-px flex-1 bg-[var(--color-warm-border)]" aria-hidden />
            </div>

            {slots.map((entry) => (
              <SignatureSlotCard
                key={entry.slot.key}
                slot={entry.slot}
                acknowledgement={entry.acknowledgement}
                signature={signatureBySlot.get(entry.slot.key)}
                defaultName={entry.slot.signer === 'STAFF' ? (user?.fullName ?? '') : ''}
                disabled={readOnly}
                onConfirm={(name, blob) => confirmSignature(entry.slot.key, name, blob)}
              />
            ))}
          </section>
        )}

        {template.footnotes.length > 0 && (
          <ul className="space-y-1 px-1 pt-2">
            {template.footnotes.map((note) => (
              <li key={note} className="text-[11px] leading-relaxed text-neutral-500">
                {note}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
        {generateError && (
          <p role="alert" className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {generateError}
          </p>
        )}
        {readOnly ? (
          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={!form.pdfUrl}
            onClick={() => {
              setGenerateError('');
              openVoucherPdf(form.id).catch((err: unknown) => {
                setGenerateError(
                  err instanceof MobileApiError ? err.message : 'Could not open the PDF.',
                );
              });
            }}
          >
            View PDF
          </Button>
        ) : (
          <>
            {!canGenerate && (
              <p className="mb-2 text-center text-xs text-neutral-500">
                {requiredSlots.length > 0
                  ? 'Capture the required signatures to generate the voucher.'
                  : 'Capture a signature to generate the voucher.'}
              </p>
            )}
            <Button
              type="button"
              size="lg"
              className="w-full"
              loading={generating}
              disabled={!canGenerate || generating || saving}
              onClick={generate}
            >
              Generate voucher
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Post-generate confirmation — the CCR's proof the voucher is issued. */
function GeneratedScreen({
  voucherNo,
  voucherId,
  onDone,
}: {
  voucherNo: string;
  voucherId: number;
  onDone: () => void;
}) {
  const [pdfError, setPdfError] = useState('');
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[var(--color-surface)] p-6 text-center">
      <span className="flex size-20 items-center justify-center rounded-full bg-[var(--color-primary)]">
        <svg className="size-10 text-[var(--color-charcoal)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      </span>
      <div>
        <h1 className="text-lg font-semibold text-[var(--color-charcoal)]">Voucher generated</h1>
        <p className="mt-1 text-sm text-neutral-500">{voucherNo} is signed and issued.</p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
        {pdfError && (
          <p role="alert" className="text-xs text-[var(--color-danger)]">
            {pdfError}
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            setPdfError('');
            openVoucherPdf(voucherId).catch((err: unknown) => {
              setPdfError(err instanceof MobileApiError ? err.message : 'Could not open the PDF.');
            });
          }}
          className="interactive flex h-12 w-full items-center justify-center rounded-lg border border-[var(--color-primary)] bg-[var(--color-primary)] text-sm font-medium text-[var(--color-charcoal)]"
        >
          View PDF
        </button>
        <Button type="button" size="lg" variant="secondary" className="w-full" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}
