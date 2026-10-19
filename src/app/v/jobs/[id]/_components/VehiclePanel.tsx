import StatusBadge from '@/components/ui/StatusBadge';
import { quotationTone } from '../../../_lib/jobPresentation';
import type { VendorJobDetail, VendorQuotationDto } from '../../../_lib/types';
import styles from '../../../_components/vendorShell.module.css';

interface VehiclePanelProps {
  job: Pick<VendorJobDetail, 'vehicleNumber' | 'vehicleModel' | 'jobRef'>;
  quotation: VendorQuotationDto | null;
}

/** The job's masthead: charcoal ruled band, plate in large tabular figures, one status. */
export default function VehiclePanel({ job, quotation }: VehiclePanelProps) {
  const tone = quotationTone(quotation?.status ?? null);
  return (
    <section aria-labelledby="vehicle-plate" className={`${styles.ledger} rounded-lg px-5 py-5 pl-14 sm:px-8 sm:pl-16 lg:pl-28`}>
      <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-primary">Vehicle</p>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 id="vehicle-plate" className="font-mono text-4xl font-semibold uppercase tabular-nums tracking-wide text-cream sm:text-5xl">
            {job.vehicleNumber || '—'}
          </h1>
          <p className="mt-1 text-mobile-body text-neutral-300">{job.vehicleModel ?? 'Model not recorded'}</p>
        </div>
        <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-mobile-support">
          <div>
            <dt className="text-mobile-label uppercase tracking-label text-neutral-400">Job ref</dt>
            <dd className="font-mono tabular-nums text-cream">{job.jobRef ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-mobile-label uppercase tracking-label text-neutral-400">Status</dt>
            <dd className="mt-0.5">
              <StatusBadge tone={tone}>{quotation?.statusLabel ?? 'Not yet released'}</StatusBadge>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
