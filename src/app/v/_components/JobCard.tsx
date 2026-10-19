import Link from 'next/link';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtSgDateTime } from '@/lib/sgTime';
import { BUCKET_CTA, TONE_STRIPE, quotationTone } from '../_lib/jobPresentation';
import type { VendorBucket, VendorJobSummary } from '../_lib/types';

/** Height shared with the skeleton row so loading never shifts the list. */
const JOB_CARD_HEIGHT = 'sm:h-24';

export default function JobCard({ job, bucket }: { job: VendorJobSummary; bucket: VendorBucket }) {
  const tone = quotationTone(job.quotationStatus);
  const cta = BUCKET_CTA[bucket];
  const released = fmtSgDateTime(job.releasedAt);
  return (
    <article
      aria-labelledby={`job-${job.workshopJobId}`}
      className={
        `group relative flex ${JOB_CARD_HEIGHT} flex-col gap-3 overflow-hidden rounded-lg border border-warm-border bg-surface-raised ` +
        'py-3 pl-5 pr-4 shadow-[var(--shadow-card)] transition-[border-color,box-shadow] duration-150 ' +
        'focus-within:border-charcoal hover:border-neutral-500 hover:shadow-[var(--shadow-raised)] sm:flex-row sm:items-center sm:gap-5'
      }
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${TONE_STRIPE[tone]}`} />
      <div className="min-w-0 sm:w-44 sm:shrink-0">
        <h3 id={`job-${job.workshopJobId}`} className="truncate font-mono text-2xl font-semibold uppercase tabular-nums tracking-wide text-charcoal">
          {job.vehicleNumber || '—'}
        </h3>
        <p className="truncate text-mobile-support text-neutral-600">{job.vehicleModel ?? 'Model not recorded'}</p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <StatusBadge tone={tone} className="self-start">{job.statusLabel}</StatusBadge>
        <p className="truncate text-mobile-label text-neutral-500">
          {released ? <>Released <time dateTime={job.releasedAt ?? undefined} className="tabular-nums">{released}</time></> : 'Not yet released'}
          {job.jobRef && <span className="font-mono tabular-nums"> · {job.jobRef}</span>}
        </p>
      </div>
      <Link
        href={`/v/jobs/${encodeURIComponent(job.workshopJobId)}`}
        aria-label={`${cta} — ${job.vehicleNumber}`}
        className={
          'inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md px-4 text-mobile-support font-semibold ' +
          'transition-[background-color,transform] duration-150 active:translate-y-px ' +
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal ' +
          'after:absolute after:inset-0 after:content-[""] ' +
          (bucket === 'ACTION'
            ? 'bg-primary text-charcoal hover:bg-primary-dark'
            : 'border border-charcoal bg-surface-raised text-charcoal hover:bg-command-hover-bg')
        }
      >
        {cta}
        <span aria-hidden className="transition-transform duration-150 group-hover:translate-x-0.5">→</span>
      </Link>
    </article>
  );
}

const BAR = 'block animate-pulse rounded-sm bg-warm-border motion-reduce:animate-none';

/** Mirrors JobCard's boxes (32px plate, 20px model, badge + meta, 44px action) at every width. */
export function JobCardSkeleton() {
  return (
    <div
      aria-hidden
      className={`flex ${JOB_CARD_HEIGHT} flex-col gap-3 rounded-lg border border-warm-border bg-surface-raised py-3 pl-5 pr-4 sm:flex-row sm:items-center sm:gap-5`}
    >
      <div className="sm:w-44 sm:shrink-0">
        <span className={`${BAR} h-8 w-32`} />
        <span className={`${BAR} h-5 w-24`} />
      </div>
      <div className="flex flex-1 flex-col gap-1">
        <span className={`${BAR} h-5 w-28 rounded-full`} />
        <span className={`${BAR} h-4 w-40`} />
      </div>
      <span className={`${BAR} h-11 w-full rounded-md sm:w-28`} />
    </div>
  );
}
