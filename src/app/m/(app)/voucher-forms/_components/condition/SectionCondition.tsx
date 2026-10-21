'use client';

import { genId } from '@/lib/mobile/client';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';
import VehicleConditionCard from './VehicleConditionCard';
import { startState } from './conditionApi';
import { confirmMatches } from './readingsConfirm';
import type { VoucherConditions } from './useVoucherConditions';

interface SectionConditionProps {
  voucherId: string;
  sectionKey: string;
  spec: SectionConditionSpec;
  data: VoucherConditions;
  /** Signed leg or issued voucher. */
  readOnly: boolean;
}

/**
 * Picks one section's slice of the voucher's condition data and opens the
 * card once it has loaded. The condition id is the server's, else the
 * unsynced phone draft's, else one minted once and kept for this section.
 */
export default function SectionCondition({ voucherId, sectionKey, spec, data, readOnly }: SectionConditionProps) {
  const mintedId = useStableClientId(`condition:${voucherId}:${sectionKey}`);
  if (data.loading) {
    return (
      <div role="status" className="border-t border-[var(--color-warm-border)] px-5 py-4 text-mobile-support text-neutral-600">
        Loading vehicle condition…
      </div>
    );
  }
  const section = data.conditions.get(sectionKey) ?? null;
  const prefill = data.prefill.get(sectionKey) ?? null;
  const draft = data.drafts.get(sectionKey) ?? null;
  const conditionId = section?.condition?.id ?? draft?.payload.id ?? mintedId;
  const locked = readOnly || Boolean(section?.locked);
  const start = startState(section, prefill, draft, genId);
  return (
    <VehicleConditionCard
      key={conditionId}
      voucherId={voucherId}
      sectionKey={sectionKey}
      role={spec.role}
      conditionId={conditionId}
      diagramType={section?.condition?.diagramType ?? prefill?.diagramType ?? 'GENERIC'}
      vehicleNumber={section?.condition?.vehicleNumber ?? prefill?.vehicleNumber ?? null}
      vehicleModel={prefill?.vehicleModel ?? null}
      baseline={section?.baseline ?? null}
      start={start}
      startConfirmed={confirmMatches(data.confirms.get(sectionKey) ?? null, start.readings)}
      readOnly={locked}
    />
  );
}
