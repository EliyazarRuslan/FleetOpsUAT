'use client';

import { Fragment, useState } from 'react';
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
import { sectionStage, signatureAnchors } from '../_components/voucherLegs';
import VoucherEditorHeader from '../_components/VoucherEditorHeader';
import VehicleTabBar from '../_components/VehicleTabBar';
import { tabProgress, useVoucherTabs } from '../_components/voucherTabs';
import VoucherEditorFooter from '../_components/VoucherEditorFooter';
import { agreementReadOnly, findVoucherTemplate, visibleSignatureSlots } from '../_components/formHelpers';
import { voucherTemplateOf } from '@/lib/vehicleVouchers/noReplacement';
import VoucherGuide from '../_components/VoucherGuide';
import VoidVoucher from '../_components/VoidVoucher';
import BackToJobLink, { useVoucherBack } from '../_components/BackToJobLink';
import SaveNoticeToast from '../_components/SaveNoticeToast';
import OldFormNotice from '../_components/OldFormNotice';
import PreviewPdfButton from '../_components/PreviewPdfButton';
import { PREVIEW_OFFLINE_MESSAGE } from '../_components/previewPdf';
import StageIssuedSheet from '../_components/StageIssuedSheet';
import { useStageIssue } from '../_components/useStageIssue';
import { useVoucherDraft } from '../_components/useVoucherDraft';
import { useReturnStageLock } from '../_components/useReturnStageLock';
import { COPIED_FROM_OPEN_NOTE } from '../_components/stageAutofill';
import { useVoucherSync } from '../_components/useVoucherSync';
import { lockedSectionsFor } from '@/lib/vehicleVouchers/sectionLocks';
import { missingSignatures, voucherWorkflow } from '../_components/voucherWorkflow';
import { voucherFieldGate } from '../_components/damageBillingGate';
import { stageFieldGate } from '../_components/stageGate';
import TyreGrid from '../_components/preopen/TyreGrid';
import ActionItemPhotos from '../_components/preopen/ActionItemPhotos';
import { bodyworkConditionIds } from '../_components/preopen/bodyworkConditionIds';
import { itemUploadGateKey, withItemUploadHold } from '../_components/preopen/itemUploadGate';
import type { VoucherConditions } from '../_components/condition/useVoucherConditions';
import { PREOPEN_BODYWORK_SECTION, PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';

/** Why the editor can't render — API failure or nothing. */
function loadErrorMessage(error: unknown): string {
  if (error instanceof MobileApiError) return error.message;
  return 'Could not load this voucher.';
}

/** The signature slots on screen (rental stages open → close), and who has signed. */
function signatureView(template: VoucherTemplate, signatures: VoucherSignature[]) {
  return { slots: visibleSignatureSlots(template, signatures), signatureBySlot: new Map(signatures.map((s) => [s.slotKey, s])) };
}

/**
 * Voucher editor — the field surface that replaces the paper pad.
 *
 * A DRAFT autosaves as the CCR taps through the checklist, then collects the
 * signatures stage by stage; each signature issues the PDF of the stages
 * signed so far (the voucher stays a draft) and the last one finalises it as
 * a read-only record.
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

  const sync = useVoucherSync(form, voucherId, refetch);
  // A job with no replacement vehicle leaves the exchange form's replacement stages out.
  const template = form ? voucherTemplateOf(findVoucherTemplate(form.voucherType), form) : null;
  // Signatures still syncing count as signed for staging, gating and locks.
  const signatures = sync.signatures;
  const signedLegs = signedLegsOf(template, form, signatures);
  // Return stages wait for the job's return moment, as on the job page (RTR / Close Rental).
  const jobLock = useReturnStageLock(form, template, signedLegs);
  const draft = useVoucherDraft(form, voucherId, {
    template, signatures,
    // A closed stage is never written to by an automatic fill either.
    signedLegs: jobLock.fillLocks,
    staff: { me: user?.fullName ?? '', startedBy: form?.createdByName ?? null },
  });
  const issue = useStageIssue({ form, template, sync });
  const readOnly = !draft.isDraft;
  const conditions = useVoucherConditions(voucherId, template);
  const gates = useConditionGates();
  // One clock for the pre-open's future-DOT check, shared by the tyre grid and its gates.
  const [openedAt] = useState(() => new Date());
  const tabs = useVoucherTabs(template, signatures);
  const back = useVoucherBack(form?.jobId ?? null, searchParams.get('from'));

  if (isLoading) {
    return (
      <div className="flex flex-1 flex-col bg-[var(--color-surface)]">
        <MobileHeader title="Voucher" leading={<MobileBackButton onClick={() => router.back()} />} />
        <div className="flex flex-1 justify-center py-20">
          <Spinner size="lg" />
        </div>
      </div>
    );
  }

  if (error || !form) {
    return (
      <div className="flex flex-1 flex-col bg-[var(--color-surface)]">
        <MobileHeader title="Voucher" leading={<MobileBackButton onClick={() => router.back()} />} />
        <p role="alert" className="p-6 text-center text-mobile-support text-[var(--color-danger)]">
          {loadErrorMessage(error)}
        </p>
      </div>
    );
  }

  // Saved on a removed form: no editor, only the notice (and its stored PDF).
  if (!template) {
    return (
      <div className="flex flex-1 flex-col bg-[var(--color-surface)]">
        <MobileHeader title="Voucher" leading={<MobileBackButton onClick={() => router.push('/m/voucher-forms')} />} />
        <div className="p-4">
          <OldFormNotice form={form} />
        </div>
      </div>
    );
  }

  const view = { ...form, signatures };
  const gate = signatureView(template, signatures);
  const missing = missingSignatures(template, signatures);
  const anchors = signatureAnchors(template);

  return (
    <div className="flex flex-1 flex-col bg-[var(--color-surface)]">
      <VoucherEditorHeader
        template={template}
        form={view}
        formData={draft.formData}
        isDraft={draft.isDraft}
        waitingCount={sync.waiting}
        saving={draft.saving}
        savedFlash={draft.savedFlash}
        savedOffline={draft.savedOffline}
        onBack={back.onBack}
        backLabel={back.label}
        onJump={tabs.reveal}
      />

      <div className="flex-1 space-y-3 p-4 pb-8">
        {back.toJob && <BackToJobLink onClick={back.toJob} />}
        <VoucherMasthead template={template} form={form} formData={draft.formData} />

        {draft.isDraft && (
          <VoucherGuide
            workflow={voucherWorkflow(template, signatures, draft.formData, Boolean(form.pdfUrl))}
            missing={missing}
          />
        )}

        {draft.saveError && (
          <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">
            {draft.saveError}
          </p>
        )}

        {template.sections.map((section, i) => (
          <Fragment key={section.key}>
            {tabs.active && tabs.tabs[0].key === section.key && (
              <VehicleTabBar
                tabs={tabs.tabs}
                value={tabs.active}
                onChange={tabs.select}
                progressFor={(tab) => tabProgress(template, tab, signatures)}
              />
            )}
            {/* A section on the other tab stays mounted — its unsaved marks and signing gate live in it. */}
            <div className={tabs.isHidden(section.key) ? 'hidden' : 'space-y-3'}>
              <VoucherSectionCard
                hideGroup={tabs.active !== null}
                template={template}
                section={signatures.length ? agreementReadOnly(section) : section}
                index={i + 1}
                data={draft.formData}
                onChange={draft.handleChange}
                onChangeMany={draft.handleChanges}
                note={draft.copyNoteFor === section.key ? COPIED_FROM_OPEN_NOTE : undefined}
                stage={sectionStage(section, template, signatures)}
                delayMs={80 + i * 60}
                readOnly={readOnly}
                locked={signedLegs.has(section.key)}
                closedLine={jobLock.lineFor(section.key)}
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
            </div>
            {/* Each stage is signed right under its own form, before the next one starts. */}
            <VoucherSignatures
              slots={gate.slots.filter((entry) => anchors.get(entry.sectionKey) === section.key && !tabs.isHidden(entry.sectionKey) && !jobLock.closed.has(entry.sectionKey))}
              stageFor={(sectionKey) => signatureStage(template, sectionKey)}
              signatureBySlot={gate.signatureBySlot}
              pendingSlots={sync.pendingSlots}
              staffName={user?.fullName ?? ''}
              disabled={readOnly}
              gateFor={signGateFor({ template, voucherId, gates, signedLegs, active: conditions.enabled && !readOnly, data: draft.formData, editing: !readOnly, now: openedAt })}
              preview={readOnly ? undefined : () => (
                <PreviewPdfButton
                  voucherId={form.id}
                  voucherNo={form.voucherNo}
                  beforeFetch={draft.flushNow}
                  // The server's answers are older than the screen's until the save lands — no preview of them.
                  disabled={draft.savedOffline || Boolean(draft.saveError)}
                  disabledReason={draft.savedOffline ? PREVIEW_OFFLINE_MESSAGE : undefined}
                />
              )}
              onConfirm={async (entry, name, blob) => {
                // Save first, so the server's stage check sees every answer on screen.
                await draft.flushNow();
                await runBeforeSign(gateKey(voucherId, entry.sectionKey));
                const scope = template.id === PREOPEN_VOUCHER_TYPE ? bodyworkConditionIds(conditions, voucherId) : undefined;
                await issue.sign(entry, name, blob, scope);
              }}
            />
          </Fragment>
        ))}

        <IssuedCopy form={form} signatures={signatures} hold={issue.copyHold} />

        <Footnotes notes={template.screenFootnotes} />

        {canVoid({ isDraft: draft.isDraft, signatures, form }) && (
          <VoidVoucher
            voucherId={form.id}
            voucherNo={form.voucherNo}
            beforeVoid={draft.flushNow}
            // Back to where the voucher was opened from: the job (to start the right form) or the list.
            onVoided={() => (form.jobId ? router.back() : router.push('/m/voucher-forms'))}
          />
        )}
      </div>

      <VoucherEditorFooter
        readOnly={readOnly}
        hasPdf={Boolean(form.pdfUrl)}
        needsIssue={issue.needsIssue}
        issuing={issue.issuing}
        saving={draft.saving}
        savedOffline={draft.savedOffline}
        locked={draft.locked}
        error={issue.error}
        onViewPdf={() => issue.viewPdf(form.id)}
        onIssue={issue.issueNow}
      />
      <SaveNoticeToast message={draft.saveNotice} onDismiss={draft.dismissNotice} />
      {issue.issued && (
        <StageIssuedSheet
          voucherId={form.id}
          voucherNo={form.voucherNo}
          {...issue.issued}
          onContinue={issue.dismiss}
          onDone={() => router.push('/m/voucher-forms')}
        />
      )}
    </div>
  );
}

/** A voucher started by mistake can be voided while nothing on it is signed (signatures still syncing count). */
function canVoid({ isDraft, signatures, form }: { isDraft: boolean; signatures: VoucherSignature[]; form: VehicleVoucherForm }): boolean {
  return isDraft && signatures.length === 0 && !form.pdfUrl;
}

/** "Check-in · Customer’s car arrives for service" — the hand-over a signature confirms. */
function signatureStage(template: VoucherTemplate, sectionKey: string): string | undefined {
  const section = template.sections.find((s) => s.key === sectionKey);
  if (!section) return undefined;
  return section.subtitle ? `${section.title} · ${section.subtitle}` : section.title;
}

/** Legs that can no longer change: the server's locks plus every stage whose signatures are complete (syncing included). */
function signedLegsOf(template: VoucherTemplate | null, form: VehicleVoucherForm | undefined, signatures: VoucherSignature[]): ReadonlySet<string> {
  return new Set([...Object.keys(form?.sectionLocks ?? {}), ...(template ? lockedSectionsFor(template, signatures) : [])]);
}

/**
 * Signature gate per section: the stage's required answers, then a voucher-field rule (damage
 * billing, pre-open), then the condition gate; the pre-open bodywork also waits for an
 * action-item photo still uploading.
 */
function signGateFor(args: Parameters<typeof conditionGateFor>[0] & { data: VoucherFormData; editing: boolean; now: Date }) {
  const conditionGate = conditionGateFor(args);
  return (sectionKey: string): ConditionGate | undefined => {
    const open = args.editing && !args.signedLegs.has(sectionKey);
    const stage = open ? stageFieldGate(args.template, sectionKey, args.data, args.signedLegs) : undefined;
    const field = open ? voucherFieldGate(args.template, sectionKey, args.data, args.now) : undefined;
    const preopenBodywork = open && args.template.id === PREOPEN_VOUCHER_TYPE && sectionKey === PREOPEN_BODYWORK_SECTION;
    const hold = preopenBodywork ? args.gates.get(itemUploadGateKey(args.voucherId)) : undefined;
    return stage ?? field ?? withItemUploadHold(conditionGate(sectionKey), hold);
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

/** Customer copy once a PDF is issued — after the first signed stage of a draft, or the signed voucher. */
function IssuedCopy({ form, signatures, hold }: { form: VehicleVoucherForm; signatures: VoucherSignature[]; hold: string | null }) {
  if (form.status === 'VOID' || !form.pdfUrl) return null;
  return (
    <CustomerCopyStep
      voucherId={form.id}
      voucherNo={form.voucherNo}
      hold={hold}
      signatures={signatures}
      initialSent={{ sentTo: form.sentTo ?? [], sentAt: form.sentAt ?? null }}
    />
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
