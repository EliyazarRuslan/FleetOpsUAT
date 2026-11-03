import { splitContacts, telHref } from '@/lib/contacts';
import VisitHeader from '@/components/mobile/kit/VisitHeader';
import HoldBanner from '@/components/mobile/recovery-row/HoldBanner';
import {
  recoveryFacts,
  recoveryJobType,
  recoveryMeta,
  recoveryOwnership,
  recoveryRefs,
  recoverySignal,
} from '@/components/mobile/recovery-row/recoveryRow.helpers';
import { recoveryWorkflow } from '@/lib/mobile/workflows';
import type { RecoveryDetail } from './types';

/** Tap-to-call, one large button per stored number — the screen's main contact control. */
function CallButtons({ name, phone }: { name: string | null | undefined; phone: string | null | undefined }) {
  const numbers = splitContacts(phone);
  if (numbers.length === 0) {
    return <p className="text-mobile-support text-neutral-500">No contact number on this case.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      {numbers.map((n) => (
        <a
          key={n}
          href={telHref(n)}
          aria-label={`Call ${name ? `${name} on ` : ''}${n}`}
          className="interactive flex min-h-12 items-center justify-between gap-3 rounded-md bg-[var(--color-charcoal)] px-4 text-white"
        >
          <span className="flex min-w-0 flex-col">
            <span className="text-mobile-label font-semibold uppercase tracking-label text-white/70">
              Call {name ?? 'customer'}
            </span>
            <span className="text-mobile-body font-semibold tabular-nums">{n}</span>
          </span>
          <span aria-hidden className="text-mobile-support font-semibold">Call</span>
        </a>
      ))}
    </div>
  );
}

/**
 * Plate-led identity for the recovery: one urgency signal, ownership in
 * words, the field progress (Dispatched → On site → Recovered), any hold,
 * and the customer call buttons. References sit behind "Job details".
 */
export default function RecoveryHeader({ detail }: { detail: RecoveryDetail }) {
  const model = [detail.vehicleModel, detail.vehicleClass].filter(Boolean).join(' · ');
  return (
    <VisitHeader
      plate={detail.vehiclePlate || detail.vehicleNumber || '—'}
      model={model || null}
      jobType={recoveryJobType(detail)}
      task={detail.summary}
      location={detail.location}
      ownership={recoveryOwnership(detail)}
      signal={recoverySignal(detail)}
      meta={recoveryMeta(detail)}
      facts={recoveryFacts(detail)}
      workflow={recoveryWorkflow(detail.recoveryStatus)}
      refs={recoveryRefs(detail)}
    >
      <HoldBanner recovery={detail} />
      <CallButtons name={detail.customerName} phone={detail.customerPhone} />
    </VisitHeader>
  );
}
