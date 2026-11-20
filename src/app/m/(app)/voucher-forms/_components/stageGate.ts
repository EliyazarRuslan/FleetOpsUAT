import { stageBlock } from '@/lib/vehicleVouchers/stages';
import type { VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import type { ConditionGate } from './condition/conditionGate';
import { sectionAnchorId } from './voucherLegs';

const NOTHING_LOCKED: ReadonlySet<string> = new Set();

/**
 * {@link stageBlock} as the signature gate the pad waits on: blank details
 * first, then the stage's own answers ("Show" jumps to whichever holds it).
 * `locked` = sections already signed (their blanks can no longer be filled).
 */
export function stageFieldGate(
  template: VoucherTemplate,
  sectionKey: string,
  data: VoucherFormData,
  locked: ReadonlySet<string> = NOTHING_LOCKED,
): ConditionGate | undefined {
  const block = stageBlock(template, sectionKey, data, locked);
  if (!block) return undefined;
  return { ready: false, reason: block.message, markId: null, targetId: sectionAnchorId(block.sectionKey), progress: { filled: 0, total: 1 } };
}
