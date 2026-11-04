// Damage billing (spec 2026-10-26 §4): voucher-field rules that hold a leg's
// signatures, shown through the same gate note as the condition block. Pure.
import { damageBillingEnabledInBrowserBundle } from '@/lib/damageBilling/flag';
import { warningLightsNoteMissing } from '@/lib/damageBilling/warningLights';
import { PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';
import type { VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import type { ConditionGate } from './condition/conditionGate';
import { preopenFieldGate } from './preopen/preopenGate';
import { sectionAnchorId } from './voucherLegs';

export const WARNING_LIGHTS_GATE_REASON = 'Warning lights are on — note which lights before signing.';

/**
 * The section's field gate, or undefined when nothing holds it. Warning
 * lights ON needs the "which lights" note (the photo is the walk-around
 * Dashboard shot, or a mark photo — there is no photo field kind). The
 * pre-open template has its own completeness gate (`now` checks future DOTs).
 */
export function voucherFieldGate(template: VoucherTemplate, sectionKey: string, data: VoucherFormData, now?: Date): ConditionGate | undefined {
  if (template.id === PREOPEN_VOUCHER_TYPE) return preopenFieldGate(template, sectionKey, data, now);
  if (!damageBillingEnabledInBrowserBundle() || !warningLightsNoteMissing(template, sectionKey, data)) return undefined;
  return { ready: false, reason: WARNING_LIGHTS_GATE_REASON, markId: null, targetId: sectionAnchorId(sectionKey), progress: { filled: 0, total: 1 } };
}
