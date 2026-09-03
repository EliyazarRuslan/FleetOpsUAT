import Link from 'next/link';

/** Quiet return path, sitting above the page title where a breadcrumb would. */
export default function BackToReports() {
  return (
    <Link
      href="/reports"
      className="interactive inline-flex items-center gap-1.5 rounded-md text-xs font-semibold uppercase tracking-label text-neutral-500 hover:text-[var(--color-primary-accessible)]"
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
      </svg>
      All reports
    </Link>
  );
}
