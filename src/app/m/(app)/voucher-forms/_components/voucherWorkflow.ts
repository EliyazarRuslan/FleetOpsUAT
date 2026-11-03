import { buildWorkflow, type Workflow, type WorkflowStep } from '@/lib/mobile/workflows';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { VoucherFormData, VoucherSection, VoucherSignature, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { templateSignatureSlots } from './formHelpers';
import { templateProgress } from './voucherLegs';

/**
 * The signature legs of a template. Rental vouchers sign each leg (Open,
 * Close) on its own visit, so each section with slots is its own stage;
 * every other template signs everything together as one stage.
 */
function signatureLegs(template: VoucherTemplate): { step: WorkflowStep; slotKeys: string[] }[] {
  const signing = template.sections.filter((s) => s.signatures.length > 0);
  if (signing.length === 0) return [];
  if (template.category !== 'RENTAL') {
    return [{ step: { id: 'sign', label: 'Signatures' }, slotKeys: signing.flatMap((s) => s.signatures.map((x) => x.key)) }];
  }
  return signing.map((section: VoucherSection) => ({
    step: { id: `sign-${section.key}`, label: `Sign ${section.title}` },
    slotKeys: section.signatures.map((x) => x.key),
  }));
}

/**
 * Details → signature stage(s) → Issue, following the template's own legs.
 * Details count as done once every field is filled or signing has begun
 * (templates mark few fields required); a leg is done when all its slots are
 * signed; Issue is done once the PDF exists.
 */
export function voucherWorkflow(
  template: VoucherTemplate,
  signatures: readonly VoucherSignature[],
  data: VoucherFormData,
  hasPdf: boolean,
): Workflow {
  const signed = new Set(signatures.map((s) => s.slotKey));
  const legs = signatureLegs(template);
  const progress = templateProgress(template, data);
  const detailsDone = signatures.length > 0 || (progress.total > 0 && progress.filled === progress.total);
  const steps: WorkflowStep[] = [{ id: 'details', label: 'Details' }, ...legs.map((l) => l.step), { id: 'issue', label: 'Issue' }];
  const doneFlags = [detailsDone, ...legs.map((l) => l.slotKeys.every((k) => signed.has(k))), hasPdf];
  const leading = doneFlags.findIndex((done) => !done);
  return buildWorkflow('Voucher progress', steps, leading === -1 ? steps.length : leading);
}

/** Required signatures not yet captured — the only thing that blocks Issue. Labelled with their leg. */
export function missingSignatures(template: VoucherTemplate, signatures: readonly VoucherSignature[]): string[] {
  const signed = new Set(signatures.map((s) => s.slotKey));
  const required = templateSignatureSlots(template).filter((e) => e.slot.required && !signed.has(e.slot.key));
  if (required.length > 0) {
    const multiLeg = new Set(required.map((e) => e.sectionKey)).size > 1 || template.category === 'RENTAL';
    return required.map((e) => (multiLeg ? `${e.slot.label} signature (${e.sectionTitle})` : `${e.slot.label} signature`));
  }
  const anyRequired = templateSignatureSlots(template).some((e) => e.slot.required);
  return !anyRequired && signatures.length === 0 ? ['At least one signature'] : [];
}

/** Required fields still blank — shown as a reminder; they do not block Issue. */
export function blankRequiredFields(template: VoucherTemplate, data: VoucherFormData): string[] {
  return template.sections.flatMap((section) =>
    section.fields
      .filter((f) => f.required)
      .filter((f) => {
        const v = data[voucherFieldValueKey(section.key, f.key)];
        return v == null || v === '';
      })
      .map((f) => `${f.label} (${section.title})`),
  );
}
