import Image from 'next/image';
import StatusBadge from '@/components/ui/StatusBadge';
import SummaryCard, { type SummaryFact } from '@/components/mobile/kit/SummaryCard';
import { formatDateTime } from '@/lib/mobile/format';
import type { RecoveryDetailDto } from '@/lib/mobile/types';
import { TruckIcon } from './icons';

/** Supporting facts drop out when blank — the card shows what is known. */
function known(rows: readonly [string, string | null | undefined][]): SummaryFact[] {
  return rows.flatMap(([label, value]) => (value ? [{ label, value }] : []));
}

function FactCard({ title, rows }: { title: string; rows: readonly [string, string | null | undefined][] }) {
  const facts = known(rows);
  return facts.length > 0 ? <SummaryCard title={title} facts={facts} /> : null;
}

function TowCard({ detail }: { detail: RecoveryDetailDto }) {
  const { activeTowDispatch: dispatch, towRequired, towVendor, onsiteVendor } = detail;
  if (!dispatch && !towRequired) return null;
  return (
    <section aria-label="Tow" className="card flex flex-col gap-2 px-4 py-3">
      <h3 className="m-0 text-mobile-body font-semibold text-charcoal">Tow</h3>
      {dispatch ? (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TruckIcon />
            <div>
              <p className="text-mobile-body font-semibold text-neutral-900">{dispatch.vendorName ?? 'Vendor TBD'}</p>
              <p className="text-mobile-support text-neutral-500">Requested {formatDateTime(dispatch.requestedAt)}</p>
              {dispatch.arrivedAt && (
                <p className="text-mobile-support text-neutral-500">Arrived {formatDateTime(dispatch.arrivedAt)}</p>
              )}
            </div>
          </div>
          <StatusBadge status={dispatch.status} size="sm" />
        </div>
      ) : (
        <p className="text-mobile-support text-neutral-600">Tow required — none dispatched</p>
      )}
      {(towVendor || onsiteVendor) && (
        <p className="text-mobile-support text-neutral-600">
          {[towVendor && `Preferred: ${towVendor}`, onsiteVendor && `On site: ${onsiteVendor}`].filter(Boolean).join(' · ')}
        </p>
      )}
    </section>
  );
}

function PhotosRow({ photos }: { photos: RecoveryDetailDto['photos'] }) {
  if (!photos.length) return null;
  return (
    <section aria-label="Photos" className="card flex flex-col gap-2 px-4 py-3">
      <h3 className="m-0 text-mobile-body font-semibold text-charcoal">Photos ({photos.length})</h3>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {photos.map((photo) => (
          <div
            key={photo.id}
            className="relative size-18 shrink-0 overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100"
            style={{ width: 72, height: 72 }}
          >
            <Image
              src={photo.url}
              alt={`Photo ${photo.id}`}
              fill
              sizes="72px"
              className="object-cover"
              onError={(e) => {
                const target = e.currentTarget;
                target.style.display = 'none';
              }}
            />
            {/* Fallback filename label when img fails or while loading */}
            <span className="absolute inset-0 flex items-center justify-center font-mono text-[9px] text-neutral-400">
              {photo.url.split('/').pop()?.slice(0, 8) ?? '—'}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Supporting case facts, grouped: incident, people, outcome, tow, vouchers
 * and photos. Read-only — nothing here changes the case.
 */
export default function RecoveryFacts({ detail }: { detail: RecoveryDetailDto }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="m-0 px-1 text-mobile-label font-semibold uppercase tracking-label text-neutral-500">Case details</h2>
      <FactCard
        title="Incident"
        rows={[
          ['Type', detail.incidentType],
          ['Reported', formatDateTime(detail.reportedAt)],
          ['Severity', detail.severity],
          ['Claim type', detail.claimType],
        ]}
      />
      <FactCard
        title="People"
        rows={[
          ['Reported by', detail.reportedByName],
          ['Assigned to', detail.assignedToName],
          ['CCE', detail.assignedCce],
          ['Recovery team', detail.recoveryTeam],
        ]}
      />
      <FactCard
        title="Outcome"
        rows={[
          ['Recovery status', detail.recoveryStatus],
          ['Appointment', formatDateTime(detail.appointmentAt)],
          ['Resolved', formatDateTime(detail.resolvedAt)],
        ]}
      />
      <TowCard detail={detail} />
      {detail.vouchersIssued > 0 && (
        <p className="card flex items-center gap-2 px-4 py-3 text-mobile-support text-neutral-600">
          <StatusBadge tone="info" size="sm">
            {detail.vouchersIssued} {detail.vouchersIssued === 1 ? 'VOUCHER' : 'VOUCHERS'}
          </StatusBadge>
          issued for this recovery
        </p>
      )}
      <PhotosRow photos={detail.photos} />
    </div>
  );
}
