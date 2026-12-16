'use client';

import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { Skeleton } from '@/components/ui/Skeleton';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import { cn } from '@/lib/utils';

export interface RecordHeaderStatus {
  /** Human text, already prettified. */
  label: string;
  tone: StatusTone;
  /** Tooltip, e.g. "Servicing status". */
  title?: string;
}

export interface RecordHeaderMetric {
  label: string;
  value: string;
  /** Past due: tinted danger AND suffixed "overdue" so it is not colour-only. */
  overdue?: boolean;
}

export interface RecordHeaderProps {
  eyebrow?: string;
  /** Reserve the supplied slots and announce loading once for the header. */
  loading?: boolean;
  /** Single-token identifiers (plates) stay whole. Names can wrap. */
  title: ReactNode;
  titleAs?: 'h2' | 'h3';
  titleId?: string;
  /** Concise context (model, customer). Empty items are dropped, not dashed. */
  context?: ReactNode[];
  statuses?: RecordHeaderStatus[];
  /** Extra status chips that own their tone/tooltip (e.g. RentalStatePill), shown after `statuses`. */
  badges?: ReactNode;
  metrics?: RecordHeaderMetric[];
  related?: { label: string; href: string }[];
  /** Essential actions (Reopen/Cancel/Reschedule/status select). */
  actions?: ReactNode;
  /** 'inline' = row-expansion strip; 'page' = a page's identity band; 'dialog' = content for a dialog's header band. */
  density?: 'inline' | 'page' | 'dialog';
  className?: string;
}

const STYLES = {
  // Design system v2: sentence-case eyebrows (no caps, no tracking); record
  // title 20/28 inline, page title 22/28 — both semibold.
  inline: {
    root: 'mb-4',
    eyebrow: 'text-xs font-medium text-[var(--color-primary-accessible)]',
    title: 'font-semibold leading-7 text-ink [font-size:1.25rem]',
    context: 'text-sm text-neutral-500',
  },
  page: {
    root: '',
    eyebrow: 'text-xs font-medium text-[var(--color-primary-accessible)]',
    title: 'page-title mt-1 text-tabular',
    context: 'mt-1 text-sm text-neutral-600',
  },
  dialog: {
    root: 'pr-10',
    eyebrow: 'font-display text-xs font-medium text-[var(--color-primary-accessible)]',
    title: 'page-title font-display mt-1',
    context: 'mt-0.5 text-sm text-neutral-500',
  },
} as const;

function isEmpty(item: ReactNode): boolean {
  return item == null || item === false || (typeof item === 'string' && item.trim() === '');
}

function HeaderSkeleton({ className }: { className: string }) {
  return (
    <div data-skeleton aria-hidden="true" className={cn('max-w-full', className)}>
      <Skeleton className="h-[1lh] w-full" />
    </div>
  );
}

function Statuses({ statuses }: { statuses: RecordHeaderStatus[] }) {
  return (
    <>
      {statuses.map((s) => (
        <span key={`${s.label}-${s.tone}`} title={s.title} className="inline-flex shrink-0">
          <StatusBadge tone={s.tone} size="sm">{s.label}</StatusBadge>
        </span>
      ))}
    </>
  );
}

/**
 * Identity header for a record: identifier, status badges, concise context,
 * labelled metrics, related-record links and the essential actions. Never
 * pinned to the viewport; wraps on narrow widths, actions drop under the title below `sm`.
 */
export default function RecordHeader({
  eyebrow,
  loading = false,
  title,
  titleAs: Title = 'h3',
  titleId,
  context = [],
  statuses = [],
  badges,
  metrics = [],
  related = [],
  actions,
  density = 'inline',
  className,
}: RecordHeaderProps) {
  const st = STYLES[density];
  const items = context.filter((item) => !isEmpty(item));
  const isId = typeof title === 'number' || (typeof title === 'string' && !/\s/.test(title.trim()));
  const chips = (statuses.length > 0 || Boolean(badges)) && (
    loading ? <HeaderSkeleton className="w-20 leading-5" /> : <><Statuses statuses={statuses} />{badges}</>
  );

  return (
    <header
      aria-busy={loading || undefined}
      className={cn('flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between', st.root, className)}
    >
      {loading && <span role="status" className="sr-only">Loading</span>}
      <div className="min-w-[min(30rem,100%)] flex-1">
        {eyebrow && (loading
          ? <HeaderSkeleton className={cn(st.eyebrow, 'w-20')} />
          : <p className={st.eyebrow}>{eyebrow}</p>
        )}
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {loading ? (
            <HeaderSkeleton className={cn(st.title, 'w-32')} />
          ) : (
            <Title id={titleId} className={cn('min-w-0 break-words', !isId && 'line-clamp-3', st.title)}>
              {isId ? <span className="whitespace-nowrap">{title}</span> : title}
            </Title>
          )}
          {density !== 'dialog' && chips}
        </div>
        {items.length > 0 && (loading ? (
          <HeaderSkeleton className={cn(st.context, 'w-64')} />
        ) : (
          <p data-testid="record-header-context" className={cn('flex min-w-0 flex-wrap items-center gap-x-1.5 break-words', st.context)}>
            {items.map((item, i) => (
              // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- context items are arbitrary ReactNodes (usually short strings such as model/customer that may repeat) with no identity; the list is positional, never reordered, and its spans hold no state, so position is the stable key
              <Fragment key={i}>
                {i > 0 && <span aria-hidden="true" className="text-decor">·</span>}
                <span className="min-w-0 break-words">{item}</span>
              </Fragment>
            ))}
          </p>
        ))}
        {density === 'dialog' && chips && (
          <div className="mt-3 flex flex-wrap items-center gap-2">{chips}</div>
        )}
        {(metrics.length > 0 || related.length > 0) && (loading ? (
          <HeaderSkeleton className="mt-1.5 w-48 text-xs" />
        ) : (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            {metrics.map((m) => (
              <span
                key={m.label}
                className={cn('font-mono text-xs', m.overdue ? 'font-bold text-[var(--status-danger-fg)]' : 'text-neutral-600')}
              >
                {`${m.label} ${m.value}${m.overdue ? ' overdue' : ''}`}
              </span>
            ))}
            {related.map((r) => (
              <Link
                key={r.href}
                href={r.href}
                className="interactive text-xs font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline"
              >
                {r.label}
              </Link>
            ))}
          </div>
        ))}
      </div>
      {actions && (
        // Keep the real toolbar footprint, including wrapped rows, without exposing live controls.
        <div
          inert={loading || undefined}
          aria-hidden={loading || undefined}
          className={cn('flex min-w-0 flex-wrap items-center gap-2 empty:hidden sm:ml-auto sm:justify-end', loading && 'relative invisible')}
        >
          {actions}
          {loading && (
            <div data-skeleton aria-hidden="true" className="visible absolute inset-0">
              <Skeleton className="h-full w-full" />
            </div>
          )}
        </div>
      )}
    </header>
  );
}
