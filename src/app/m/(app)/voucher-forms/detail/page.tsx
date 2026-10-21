'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type {
  VehicleVoucherForm,
  VoucherSignature,
  VoucherTemplate,
} from '@/lib/vehicleVouchers/types';
import VoucherSectionCard from '../_components/VoucherSectionCard';
import VoucherMasthead from '../_components/VoucherMasthead';
import { sectionStage } from '../_components/voucherLegs';
import SignatureSlotCard from '../_components/SignatureSlotCard';
import VoucherEditorHeader from '../_components/VoucherEditorHeader';
import VoucherEditorFooter from '../_components/VoucherEditorFooter';
import { useVoucherDraft } from '../_components/useVoucherDraft';
import {
  findVoucherTemplate,
  templateSignatureSlots,
  visibleSignatureSlots,
} from '../_components/formHelpers';
import { uploadSignature } from '../_components/signatureUpload';
import { openVoucherPdf } from '../_components/openPdf';
import VoucherGuide from '../_components/VoucherGuide';
import SaveNoticeToast from '../_components/SaveNoticeToast';
import { blankRequiredFields, missingSignatures, voucherWorkflow } from '../_components/voucherWorkflow';

type SlotEntry = ReturnType<typeof visibleSignatureSlots>[number];

/** Why the editor can't render — API failure, unknown template, or nothing. */
function loadErrorMessage(
  error: unknown,
  form: VehicleVoucherForm | undefined,
  template: VoucherTemplate | null,
): string {
  if (error instanceof MobileApiError) return error.message;
  if (!template && form) return `Unknown voucher template "${form.voucherType}".`;
  return 'Could not load this voucher.';
}

/**
 * Signature gating for Generate. Only the active leg's pair renders (rental
 * vouchers stage open → close), but Generate still checks EVERY required slot
 * on the template, so a rental PDF keeps waiting for both legs. Templates that
 * mark nothing required still need someone to have signed before a PDF is
 * worth issuing.
 */
function signatureGate(template: VoucherTemplate, signatures: VoucherSignature[]) {
  const slots = visibleSignatureSlots(template, signatures);
  const signatureBySlot = new Map(signatures.map((s) => [s.slotKey, s]));
  const requiredSlots = templateSignatureSlots(template).filter((entry) => entry.slot.required);
  const missingRequired = requiredSlots.some((entry) => !signatureBySlot.has(entry.slot.key));
  const canGenerate = requiredSlots.length > 0 ? !missingRequired : signatures.length > 0;
  return { slots, signatureBySlot, canGenerate };
}

/**
 * Voucher editor — the field surface that replaces the paper pad.
 *
 * A DRAFT autosaves as the CCR taps through the checklist, then collects the
 * signatures on-screen; Generate turns it into the official PDF and the form
 * becomes a read-only record.
 */
export default function VoucherFormEditorPage() {
  // Record id lives in the query string (?id=) — static, precached route.
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useMobileAuth();
  const voucherId = searchParams.get('id') ?? '';

  const { data: form, isLoading, error, refetch } = useQuery<VehicleVoucherForm>({
    queryKey: ['mobile-voucher-form', voucherId],
    queryFn: () => mobileApi.get<VehicleVoucherForm>(`/api/mobile/voucher-forms/${voucherId}`),
  });

  const draft = useVoucherDraft(form, voucherId);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState('');
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);

  const template = form ? findVoucherTemplate(form.voucherType) : null;
  const readOnly = !draft.isDraft;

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

  function viewPdf(id: number) {
    setGenerateError('');
    openVoucherPdf(id).catch((err: unknown) => {
      setGenerateError(
        err instanceof MobileApiError ? err.message : 'Could not open the PDF.',
      );
    });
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
        <p role="alert" className="p-6 text-center text-mobile-support text-[var(--color-danger)]">
          {loadErrorMessage(error, form, template)}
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

  const gate = signatureGate(template, form.signatures);
  const missing = missingSignatures(template, form.signatures);

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <VoucherEditorHeader
        template={template}
        form={form}
        formData={draft.formData}
        isDraft={draft.isDraft}
        saving={draft.saving}
        savedFlash={draft.savedFlash}
        savedOffline={draft.savedOffline}
        onBack={() => router.push('/m/voucher-forms')}
      />

      <div className="flex-1 space-y-3 p-4 pb-8">
        <VoucherMasthead template={template} form={form} formData={draft.formData} />

        {draft.isDraft && (
          <VoucherGuide
            workflow={voucherWorkflow(template, form.signatures, draft.formData, Boolean(form.pdfUrl))}
            missing={missing}
            blank={blankRequiredFields(template, draft.formData)}
          />
        )}

        {draft.saveError && (
          <p role="alert" className="rounded-lg border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">
            {draft.saveError}
          </p>
        )}

        {template.sections.map((section, i) => (
          <VoucherSectionCard
            key={section.key}
            section={section}
            index={i + 1}
            data={draft.formData}
            onChange={draft.handleChange}
            onChangeMany={draft.handleChanges}
            stage={sectionStage(section, template, form.signatures)}
            delayMs={80 + i * 60}
            readOnly={readOnly}
            locked={Boolean(form.sectionLocks && Object.hasOwn(form.sectionLocks, section.key))}
          />
        ))}

        <SignaturesSection
          slots={gate.slots}
          signatureBySlot={gate.signatureBySlot}
          staffName={user?.fullName ?? ''}
          disabled={readOnly}
          onConfirm={confirmSignature}
        />

        <Footnotes notes={template.footnotes} />
      </div>

      <VoucherEditorFooter
        readOnly={readOnly}
        hasPdf={Boolean(form.pdfUrl)}
        canGenerate={gate.canGenerate}
        missing={missing}
        generating={generating}
        saving={draft.saving}
        savedOffline={draft.savedOffline}
        locked={draft.locked}
        generateError={generateError}
        onViewPdf={() => viewPdf(form.id)}
        onGenerate={generate}
      />
      <SaveNoticeToast message={draft.saveNotice} onDismiss={draft.dismissNotice} />
    </div>
  );
}

/** The active leg's signature slots, or nothing when none are due. */
function SignaturesSection({
  slots,
  signatureBySlot,
  staffName,
  disabled,
  onConfirm,
}: {
  slots: SlotEntry[];
  signatureBySlot: Map<string, VoucherSignature>;
  staffName: string;
  disabled: boolean;
  onConfirm: (slotKey: string, name: string, blob: Blob) => Promise<void>;
}) {
  if (slots.length === 0) return null;
  return (
    <section className="animate-voucher-rise space-y-3 pt-2" style={{ animationDelay: '320ms' }}>
      <div className="flex items-center gap-3">
        <h2 className="m-0 text-mobile-label font-bold uppercase tracking-label text-[var(--color-primary-accessible)]">
          Signatures
        </h2>
        <span className="h-px flex-1 bg-[var(--color-warm-border)]" aria-hidden />
        <span className="text-mobile-label tabular-nums text-neutral-600">
          {[...signatureBySlot.keys()].filter((k) => slots.some((s) => s.slot.key === k)).length}/{slots.length} signed
        </span>
      </div>

      {slots.map((entry) => (
        <SignatureSlotCard
          key={entry.slot.key}
          slot={entry.slot}
          acknowledgement={entry.acknowledgement}
          signature={signatureBySlot.get(entry.slot.key)}
          defaultName={entry.slot.signer === 'STAFF' ? staffName : ''}
          disabled={disabled}
          onConfirm={(name, blob) => onConfirm(entry.slot.key, name, blob)}
        />
      ))}
    </section>
  );
}

function Footnotes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <ul className="space-y-1 px-1 pt-2">
      {notes.map((note) => (
        <li key={note} className="text-mobile-label leading-relaxed text-neutral-600">
          {note}
        </li>
      ))}
    </ul>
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
        <p className="mt-1 text-mobile-support text-neutral-600">{voucherNo} is signed and issued.</p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
        {pdfError && (
          <p role="alert" className="text-mobile-support text-[var(--color-danger)]">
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
          className="interactive flex min-h-12 w-full items-center justify-center rounded-lg border border-[var(--color-primary)] bg-[var(--color-primary)] text-mobile-body font-semibold text-[var(--color-charcoal)]"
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
