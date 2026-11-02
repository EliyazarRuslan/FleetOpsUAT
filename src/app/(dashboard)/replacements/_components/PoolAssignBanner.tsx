import Link from 'next/link';

/** Amber banner shown while `?assign=<vehicle>` is in the URL. */
export default function PoolAssignBanner({ assignVehicle }: { assignVehicle: string | null }) {
  if (!assignVehicle) return null;
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] px-4 py-3">
      <div className="flex items-start sm:items-center gap-2 min-w-0">
        <svg className="size-5 text-[var(--status-warning-fg)] shrink-0 mt-0.5 sm:mt-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
        <span className="text-sm font-semibold text-[var(--status-warning-fg)] min-w-0 break-words">
          Assigning replacement for <span className="font-bold">{assignVehicle}</span>
          <span className="hidden sm:inline">; tap a vehicle row to assign</span>
        </span>
      </div>
      <Link href="/replacements" className="text-xs text-[var(--status-warning-fg)] hover:text-[var(--status-warning-fg)] font-semibold shrink-0">Cancel</Link>
    </div>
  );
}
