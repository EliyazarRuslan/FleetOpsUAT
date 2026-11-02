'use client';

import { formatValue } from '../_lib/vizFormat';
import { useCountUp } from '../_lib/useCountUp';
import type { KpiValue } from '../_lib/vizSeries';

interface KpiFigureProps {
  kpi: KpiValue;
  /** The lead figure gets the display size; the rest sit a tier down. */
  lead: boolean;
}

function KpiFigure({ kpi, lead }: KpiFigureProps) {
  const animated = useCountUp(kpi.value);

  return (
    <div className="min-w-0 flex-1 px-5 py-4 sm:px-6 sm:py-5">
      <p className="signature-label label-eyebrow text-[var(--color-band-fg-muted)]">{kpi.label}</p>
      {kpi.available ? (
        <p
          className={`signature-value mt-2 font-semibold leading-none tabular-nums text-charcoal ${lead ? 'text-4xl sm:text-5xl' : 'text-2xl sm:text-3xl'}`}
        >
          {formatValue(animated, kpi.format)}
        </p>
      ) : (
        <p className="mt-2 text-2xl font-semibold leading-none text-neutral-300" title="This figure isn't in the current payload.">
          —
        </p>
      )}
    </div>
  );
}

interface KpiBandProps {
  kpis: KpiValue[];
}

/**
 * The hero band. Deliberately not a grid of equal cards: the first KPI is the
 * headline and carries display-size type, the rest read as a hairline-divided
 * strip beside it. Figures count up on load and on every range change.
 */
export default function KpiBand({ kpis }: KpiBandProps) {
  if (kpis.length === 0) return null;

  return (
    <section
      aria-label="Headline figures"
      className="card signature-report-band overflow-hidden border-b-[3px] border-b-[var(--color-primary)]"
    >
      <div className="flex flex-col divide-y divide-[var(--color-warm-border)] sm:flex-row sm:divide-x sm:divide-y-0">
        {kpis.map((kpi, index) => (
          // KPI labels are unique within one report's viz config.
          <KpiFigure key={kpi.label} kpi={kpi} lead={index === 0 && kpis.length > 1} />
        ))}
      </div>
    </section>
  );
}
