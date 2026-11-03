export interface VehicleRef {
  label: string;
  value: string | null | undefined;
  /** Render as a reference code (monospace, breaks anywhere). */
  code?: boolean;
}

interface VehicleRefsProps {
  refs: readonly VehicleRef[];
  /** Disclosure label, e.g. "Job details". */
  summary?: string;
}

/**
 * References and less-used facts (job numbers, customer, severity detail)
 * collapsed behind a native disclosure so they don't compete with the plate.
 * Renders nothing when every value is blank.
 */
export default function VehicleRefs({ refs, summary = 'Job details' }: VehicleRefsProps) {
  const shown = refs.flatMap((r) => {
    const value = (r.value ?? '').trim();
    return value ? [{ label: r.label, value, code: r.code === true }] : [];
  });
  if (shown.length === 0) return null;
  return (
    <details className="group relative z-10 text-mobile-support">
      <summary className="interactive flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-semibold text-[var(--color-primary-accessible)] [&::-webkit-details-marker]:hidden">
        <svg
          aria-hidden
          className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        {summary}
      </summary>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pb-1 pl-6">
        {shown.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-mobile-label font-semibold text-neutral-500">{r.label}</dt>
            <dd className={r.code ? 'm-0 break-all font-mono text-mobile-support text-neutral-700' : 'm-0 break-words text-mobile-support text-neutral-700'}>{r.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
