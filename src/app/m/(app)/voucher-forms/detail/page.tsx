'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type {
  VehicleVoucherForm,
  VoucherFormData,
  VoucherSignature,
  VoucherTemplate,
} from '@/lib/vehicleVouchers/types';
import VoucherSignatures from '../_components/VoucherSignatures';
import CustomerCopyStep from '../_components/customerCopy/CustomerCopyStep';
import SectionCondition from '../_components/condition/SectionCondition';
import { useVoucherConditions } from '../_components/condition/useVoucherConditions';
import { gateKey, PENDING_GATE, runBeforeSign, useConditionGates, type ConditionGate } from '../_components/condition/conditionGate';
import VoucherSectionCard from '../_components/VoucherSectionCard';
import VoucherMasthead from '../_components/VoucherMasthead';
import { sectionStage } from '../_components/voucherLegs';
import VoucherEditorHeader from '../_components/VoucherEditorHeader';
import VoucherEditorFooter from '../_components/VoucherEditorFooter';
import { useVoucherDraft } from '../_components/useVoucherDraft';
import {
  findVoucherTemplate,
  templateSignatureSlots,
  visibleSignatureSlots,
} from '../_components/formHelpers';
import { openVoucherPdf } from '../_components/openPdf';
import VoucherGuide from '../_components/VoucherGuide';
import SaveNoticeToast from '../_components/SaveNoticeToast';
import GeneratedScreen from '../_components/GeneratedScreen';
import { useVoucherSync } from '../_components/useVoucherSync';
import { completedSignatureSections } from '@/lib/vehicleVouchers/sectionLocks';
import { blankRequiredFields, missingSignatures, voucherWorkflow } from '../_components/voucherWorkflow';
import { voucherFieldGate } from '../_components/damageBillingGate';
import TyreGrid from '../_components/preopen/TyreGrid';
import { preopenIssueHold } from '../_components/preopen/preopenGate';
import ActionItemPhotos from '../_components/preopen/ActionItemPhotos';
import { bodyworkConditionIds } from '../_components/preopen/bodyworkConditionIds';
import { itemUploadGateKey, withItemUploadHold } from '../_components/preopen/itemUploadGate';
import type { VoucherConditions } from '../_components/condition/useVoucherConditions';
import { PREOPEN_BODYWORK_SECTION, PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';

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
  const sync = useVoucherSync(form, voucherId, refetch);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState('');
  const [issued, setIssued] = useState<'generated' | 'queued' | null>(null);
  // One clock for the pre-open's future-DOT check, shared by the tyre grid and its gates.
  const [openedAt] = useState(() => new Date());

  const template = form ? findVoucherTemplate(form.voucherType) : null;
  const readOnly = !draft.isDraft;
  const conditions = useVoucherConditions(voucherId, template);
  const gates = useConditionGates();

  async function generate() {
    setGenerating(true);
    setGenerateError('');
    try {
      setIssued((await sync.generate()).status);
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

  if (issued || sync.generateQueued) {
    return (
      <GeneratedScreen
        voucherNo={form.voucherNo}
        voucherId={form.id}
        queued={issued !== 'generated' && !form.pdfUrl}
        onDone={() => router.push('/m/voucher-forms')}
      />
    );
  }

  // Signatures still syncing count as signed for staging, gating and locks.
  const signatures = sync.signatures;
  const view = { ...form, signatures };
  const gate = signatureGate(template, signatures);
  const missing = missingSignatures(template, signatures);
  const signedLegs = new Set([...Object.keys(form.sectionLocks ?? {}), ...completedSignatureSections(template, signatures)]);
  // Signing locks only the pre-open's bodywork section, so Issue re-runs its completeness gate
  // (the read-only footer offers View PDF and ignores it).
  const issueHold = preopenIssueHold(template, draft.formData, openedAt);

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <VoucherEditorHeader
        template={template}
        form={view}
        formData={draft.formData}
        isDraft={draft.isDraft}
        waitingCount={sync.waiting}
        saving={draft.saving}
        savedFlash={draft.savedFlash}
        savedOffline={draft.savedOffline}
        onBack={() => router.push('/m/voucher-forms')}
      />

      <div className="flex-1 space-y-3 p-4 pb-8">
        <VoucherMasthead template={template} form={form} formData={draft.formData} />

        {draft.isDraft && (
          <VoucherGuide
            workflow={voucherWorkflow(template, signatures, draft.formData, Boolean(form.pdfUrl))}
            missing={missing}
            blank={blankRequiredFields(template, draft.formData)}
          />
        )}

        {draft.saveError && (
          <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">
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
            stage={sectionStage(section, template, signatures)}
            delayMs={80 + i * 60}
            readOnly={readOnly}
            locked={signedLegs.has(section.key)}
            extraProgress={conditions.enabled ? gates.get(gateKey(voucherId, section.key))?.progress : undefined}
            fieldsSlot={
              template.id === PREOPEN_VOUCHER_TYPE && section.key === 'tyres' ? (
                <TyreGrid data={draft.formData} onChange={draft.handleChange} readOnly={readOnly || signedLegs.has(section.key)} now={openedAt} />
              ) : undefined
            }
            conditionSlot={
              template.id === PREOPEN_VOUCHER_TYPE && section.key === 'action-items' && conditions.enabled ? (
                <ActionItemPhotos voucherId={voucherId} {...bodyworkPhotos(conditions, signedLegs)} data={draft.formData} readOnly={readOnly} />
              ) : conditions.enabled && section.condition ? (
                <SectionCondition
                  voucherId={voucherId}
                  sectionKey={section.key}
                  spec={section.condition}
                  data={conditions}
                  readOnly={readOnly || signedLegs.has(section.key)}
                />
              ) : undefined
            }
          />
        ))}

        <VoucherSignatures
          slots={gate.slots}
          signatureBySlot={gate.signatureBySlot}
          pendingSlots={sync.pendingSlots}
          staffName={user?.fullName ?? ''}
          disabled={readOnly}
          gateFor={signGateFor({ template, voucherId, gates, signedLegs, active: conditions.enabled && !readOnly, data: draft.formData, editing: !readOnly, now: openedAt })}
          onConfirm={async (entry, name, blob) => {
            await runBeforeSign(gateKey(voucherId, entry.sectionKey));
            const scope = template.id === PREOPEN_VOUCHER_TYPE ? bodyworkConditionIds(conditions, voucherId) : undefined;
            await sync.confirmSignature(entry.slot.key, name, blob, scope);
          }}
        />

        <SignedCopy form={form} />

        <Footnotes notes={template.footnotes} />
      </div>

      <VoucherEditorFooter
        readOnly={readOnly}
        hasPdf={Boolean(form.pdfUrl)}
        canGenerate={gate.canGenerate}
        missing={missing}
        holdReason={issueHold}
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

/**
 * Signature gate per section: a voucher-field rule first (damage billing, pre-open), then the
 * condition gate; the pre-open bodywork also waits for an action-item photo still uploading.
 */
function signGateFor(args: Parameters<typeof conditionGateFor>[0] & { data: VoucherFormData; editing: boolean; now: Date }) {
  const conditionGate = conditionGateFor(args);
  return (sectionKey: string): ConditionGate | undefined => {
    const open = args.editing && !args.signedLegs.has(sectionKey);
    const field = open ? voucherFieldGate(args.template, sectionKey, args.data, args.now) : undefined;
    const preopenBodywork = open && args.template.id === PREOPEN_VOUCHER_TYPE && sectionKey === PREOPEN_BODYWORK_SECTION;
    const hold = preopenBodywork ? args.gates.get(itemUploadGateKey(args.voucherId)) : undefined;
    return field ?? withItemUploadHold(conditionGate(sectionKey), hold);
  };
}

/** Condition gate per section: only sections with a condition, on an unsigned leg, while editing. */
function conditionGateFor(args: {
  template: VoucherTemplate;
  voucherId: string;
  gates: ReadonlyMap<string, ConditionGate>;
  signedLegs: ReadonlySet<string>;
  active: boolean;
}) {
  return (sectionKey: string): ConditionGate | undefined => {
    const hasCondition = args.template.sections.some((s) => s.key === sectionKey && s.condition);
    if (!args.active || !hasCondition || args.signedLegs.has(sectionKey)) return undefined;
    return args.gates.get(gateKey(args.voucherId, sectionKey)) ?? PENDING_GATE;
  };
}

/**
 * The pre-open bodywork condition its action-item photos attach to: the server's, else the
 * phone draft's (ActionItemPhotos falls back to the id the bodywork card minted).
 */
function bodyworkPhotos(conditions: VoucherConditions, signedLegs: ReadonlySet<string>) {
  const section = conditions.conditions.get(PREOPEN_BODYWORK_SECTION);
  return {
    conditionId: section?.condition?.id ?? conditions.drafts.get(PREOPEN_BODYWORK_SECTION)?.payload.id,
    photos: section?.condition?.photos,
    locked: signedLegs.has(PREOPEN_BODYWORK_SECTION) || Boolean(section?.locked),
  };
}

/** Customer copy on a signed, issued voucher (reopened later). */
function SignedCopy({ form }: { form: VehicleVoucherForm }) {
  if (form.status !== 'SIGNED' || !form.pdfUrl) return null;
  return <CustomerCopyStep voucherId={form.id} voucherNo={form.voucherNo} initialSent={{ sentTo: form.sentTo ?? [], sentAt: form.sentAt ?? null }} />;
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
