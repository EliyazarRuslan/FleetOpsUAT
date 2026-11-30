import { completedSignatureSections } from '@/lib/vehicleVouchers/sectionLocks';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';

/**
 * Whether a signature is followed by an issue: only once it completes its
 * stage. A stage with two signers (the Service Breakdown Form's Done by and
 * Acknowledged by) has nothing to print after the first — issuing then would
 * be refused as "no signed stage". `signedSlotKeys` includes the new one.
 */
export function issuesAfterSign(
  template: VoucherTemplate | null,
  signedSlotKeys: readonly string[],
  sectionKey: string,
): boolean {
  if (!template) return true;
  const signatures = signedSlotKeys.map((slotKey) => ({ slotKey, name: '', url: '', signedAt: '' }));
  return completedSignatureSections(template, signatures).includes(sectionKey);
}
