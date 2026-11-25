'use client';

import { genId } from '@/lib/mobile/client';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import { walkaroundRequired } from '@/lib/damageBilling/walkaround';
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';
import VehicleConditionCard, { type VehicleConditionCardProps } from './VehicleConditionCard';
import { startState } from './conditionApi';
import { conditionClientIdScope } from './conditionScope';
import { confirmMatches } from './readingsConfirm';
import { odometerOf } from './drivenLine';
import StageDriven from './StageDriven';
import type { VoucherConditions } from './useVoucherConditions';

/** Exchange: km the customer's car did while it was in service (cust-in → cust-out). */
const DRIVEN_SECTION = 'cust-out';
const DRIVEN_FROM = 'cust-in';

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
/** The card's props from one section's slice of the voucher data (pure). */
function cardProps(p: SectionConditionProps, mintedId: string): VehicleConditionCardProps {
  const { voucherId, sectionKey, spec, data, readOnly } = p;
  const section = data.conditions.get(sectionKey) ?? null;
  const prefill = data.prefill.get(sectionKey) ?? null;
  const draft = data.drafts.get(sectionKey) ?? null;
  const server = section?.condition ?? null;
  const start = startState(section, prefill, draft, genId);
  const conditionId = server?.id ?? draft?.payload.id ?? mintedId;
  return {
    voucherId,
    sectionKey,
    role: spec.role,
    ...(spec.walkaround ? { walkaround: spec.walkaround } : {}),
    walkaroundRequired: walkaroundRequired(spec, sectionKey),
    conditionId,
    diagramType: server?.diagramType ?? prefill?.diagramType ?? 'GENERIC',
    vehicleNumber: server?.vehicleNumber ?? prefill?.vehicleNumber ?? null,
    vehicleModel: prefill?.vehicleModel ?? null,
    baseline: section?.baseline ?? null,
    start,
    startConfirmed: confirmMatches(data.confirms.get(sectionKey) ?? null, start.readings),
    readOnly: readOnly || Boolean(section?.locked),
    onServerSaved: data.refresh,
    serverMarks: server?.marks,
    baselineUnavailable: spec.role === 'CHECK_IN' && data.error && !section,
    baselineKnown: section !== null,
    serverPhotos: server?.photos,
    queuedWalkaround: data.walkaroundQueued?.get(conditionId),
    ...(sectionKey === DRIVEN_SECTION
      ? { readingsNote: (laterKm: number | null) => <StageDriven earlierKm={odometerOf(data, DRIVEN_FROM)} laterKm={laterKm} /> }
      : {}),
  };
}

export default function SectionCondition(props: SectionConditionProps) {
  const mintedId = useStableClientId(conditionClientIdScope(props.voucherId, props.sectionKey));
  if (props.data.loading) {
    return (
      <div role="status" className="border-t border-[var(--color-warm-border)] px-5 py-4 text-mobile-support text-neutral-600">
        Loading vehicle condition…
      </div>
    );
  }
  const card = cardProps(props, mintedId);
  return <VehicleConditionCard key={card.conditionId} {...card} />;
}
