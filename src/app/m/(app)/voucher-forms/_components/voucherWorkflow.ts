import { buildWorkflow, type Workflow, type WorkflowStep } from '@/lib/mobile/workflows';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { VoucherFormData, VoucherSection, VoucherSignature, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { templateSignatureSlots } from './formHelpers';
import { stageLabel, templateProgress } from './voucherLegs';

/**
 * The signature stages of a template: one step per section that carries
 * signature slots, whatever the template's `legs` order.
 */
function signatureLegs(template: VoucherTemplate): { step: WorkflowStep; slotKeys: string[] }[] {
  return template.sections
    .filter((s) => s.signatures.length > 0)
    .map((section: VoucherSection) => ({
      step: { id: `sign-${section.key}`, label: `Sign ${stageLabel(template, section)}` },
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
    const labelOf = (sectionKey: string): string => {
      const section = template.sections.find((s) => s.key === sectionKey);
      return section ? stageLabel(template, section) : sectionKey;
    };
    return required.map((e) => `${e.slot.label} signature (${labelOf(e.sectionKey)})`);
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
