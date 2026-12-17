/** Shared classes of the New Job → Route panel. */

export const ROUTE_INPUT_CLASS = 'dashboard-control h-8 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-2 md:!text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1';
export const ROUTE_LABEL_CLASS = 'label-th !text-2xs';

/** One option of a Route radio group (service type, location type, step). */
export function routeOptionClass(selected: boolean): string {
  return `interactive rounded-md px-2 py-1.5 text-xs font-semibold ${selected ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-100'}`;
}
