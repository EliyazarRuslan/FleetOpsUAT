import StatusBadge from '@/components/ui/StatusBadge';
import { meterView, vendorKpis } from './reviewModel';
import type { ApproverContext } from './reviewTypes';
import { CspDiv } from '@/components/security/Csp';
import { thumbUrl } from '@/lib/media/thumbUrl';

/** Who and what: vehicle, customer, vendor track record, routing meter, CCR photos. */
export default function ContextCard({ ctx }: { ctx: ApproverContext }) {
  const meter = meterView(ctx.threshold);
  return (
    <section aria-label="Quote context" className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-2xs font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">Vehicle</p>
          <p className="text-xl font-semibold tabular-nums text-ink">{ctx.vehicle.plate ?? '—'}</p>
          <p className="text-sm text-neutral-600">{ctx.vehicle.model ?? 'Model not recorded'}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="label-th">Customer</dt>
          <dd className="text-ink">{ctx.customerName ?? '—'}</dd>
          <dt className="label-th">Vendor</dt>
          <dd className="text-ink">{ctx.vendor?.name ?? 'In-house quotation'}</dd>
          <dt className="label-th">Quote</dt>
          <dd className="flex items-center gap-2 text-ink">
            <span className="tabular-nums">{ctx.quotation.ref} · r{ctx.quotation.revision}</span>
            {ctx.quotation.kind === 'SUPPLEMENTARY' && <StatusBadge tone="info" size="sm">Supplementary</StatusBadge>}
          </dd>
        </dl>
      </div>

      {ctx.vendor && (
        <dl aria-label="Vendor track record, last 90 days" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-warm-border)] sm:grid-cols-4">
          {vendorKpis(ctx.vendor.stats90d).map((k) => (
            <div key={k.label} className="bg-surface-raised px-3 py-2">
              <dt className="text-xs text-neutral-500">{k.label}</dt>
              <dd className="text-lg font-semibold tabular-nums text-ink">{k.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <p className="font-semibold text-ink" id="threshold-label">{meter.label}</p>
          {meter.basisNote && <p className="text-xs text-neutral-500">{meter.basisNote}</p>}
        </div>
        <meter
          aria-labelledby="threshold-label"
          min={0}
          max={ctx.threshold.threshold}
          value={Math.min(ctx.threshold.basis, ctx.threshold.threshold)}
          className="sr-only"
        />
        <div aria-hidden className="mt-2 h-2.5 overflow-hidden rounded-xs bg-[var(--color-muted-bg)] ring-1 ring-inset ring-[var(--color-warm-border)]">
          <CspDiv
            className={`h-full rounded-xs ${meter.over ? 'bg-[var(--color-warning)]' : 'bg-[var(--color-primary)]'}`}
            style={{ width: `${meter.percent}%` }}
          />
        </div>
      </div>

      {ctx.photos.length > 0 && (
        <div>
          <p className="label-th mb-2">CCR photos</p>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {ctx.photos.map((url, i) => (
              <li key={url} className="shrink-0">
                <a href={url} target="_blank" rel="noreferrer" className="interactive block overflow-hidden rounded-md border border-[var(--color-warm-border)]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- /uploads served by the app (auth-gated media proxy); arbitrary sizes */}
                  <img src={thumbUrl(url, 320)} alt={`Vehicle condition, ${i + 1} of ${ctx.photos.length}`} width={96} height={96} loading="lazy" decoding="async" className="size-24 object-cover" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
