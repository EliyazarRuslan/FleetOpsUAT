import { OUTCOME_COPY, type ResolvedOutcome } from '@/lib/recoveries/vehicleOutcome';
import { fmtDateTime } from '@/lib/format/date';
import { OUTCOME_ICON, OUTCOME_TONE } from './vehicleOutcomeStyle';
import { CspSection, CspSpan } from '@/components/security/Csp';

interface VehicleOutcomeCardProps {
  outcome: ResolvedOutcome | null;
  recordedBy?: string | null;
  recordedAt?: string | null;
}

function OutcomeIcon({ path, className }: { path: string; className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d={path} />
    </svg>
  );
}

function provenance(outcome: ResolvedOutcome, by?: string | null, at?: string | null): string {
  if (outcome.inferred) return 'Inferred from the tow vendor on the case — filed before the form asked.';
  const when = fmtDateTime(at ?? null);
  return ['Recorded on the Recovery Form', by ? `by ${by}` : null, when ? `· ${when}` : null].filter(Boolean).join(' ');
}

/**
 * "Where is the customer's vehicle now?" — the SRT's Recovery Form answer as
 * the first thing a completed recovery shows: tinted icon tile, outcome,
 * destination (workshop or vendor) and who recorded it when.
 */
export default function VehicleOutcomeCard({ outcome, recordedBy, recordedAt }: VehicleOutcomeCardProps) {
  if (!outcome) {
    return (
      <section aria-label="Vehicle outcome" className="rounded-xl border border-dashed border-[var(--color-warm-border)] px-4 py-3">
        <p className="label-th">Vehicle outcome</p>
        <p className="mt-0.5 text-sm text-neutral-500">Not recorded — this job was filed before the Recovery Form asked where the vehicle went.</p>
      </section>
    );
  }
  const tone = OUTCOME_TONE[outcome.outcome];
  const copy = OUTCOME_COPY[outcome.outcome];
  return (
    <CspSection
      aria-label="Vehicle outcome"
      className="relative flex items-start gap-3 overflow-hidden rounded-xl border bg-surface-raised px-4 py-3 shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
      style={{ borderColor: `color-mix(in srgb, ${tone.fg} 22%, transparent)` }}
    >
      <CspSpan aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: tone.fg }} />
      <CspSpan className="flex size-10 shrink-0 items-center justify-center rounded-lg" style={{ background: tone.bg, color: tone.fg }}>
        <OutcomeIcon path={OUTCOME_ICON[outcome.outcome]} className="size-5" />
      </CspSpan>
      <div className="min-w-0 flex-1">
        <p className="label-th">Vehicle outcome</p>
        <p className="text-base font-semibold leading-snug text-ink">
          {copy.title}
          {outcome.destination && (
            <>
              <span className="mx-1.5 font-normal text-neutral-400" aria-hidden>→</span>
              <CspSpan style={{ color: tone.fg }}>{outcome.destination}</CspSpan>
            </>
          )}
        </p>
        <p className="text-xs text-neutral-500">{copy.hint}</p>
        <p className="mt-1.5 text-2xs text-neutral-500">{provenance(outcome, recordedBy, recordedAt)}</p>
      </div>
    </CspSection>
  );
}
