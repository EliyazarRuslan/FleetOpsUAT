'use client';

import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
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
  /** The record's existing identifier (plate). */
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
    title: 'mt-1 text-tabular font-semibold leading-7 text-ink [font-size:1.375rem]',
    context: 'mt-1 text-sm text-neutral-600',
  },
  dialog: {
    root: 'pr-10',
    eyebrow: 'font-display text-xs font-medium text-[var(--color-primary-accessible)]',
    title: 'font-display mt-1 text-3xl font-semibold tracking-tight',
    context: 'mt-0.5 text-sm text-neutral-500',
  },
} as const;

function isEmpty(item: ReactNode): boolean {
  return item == null || item === false || (typeof item === 'string' && item.trim() === '');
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
  const hasStatuses = statuses.length > 0 || Boolean(badges);

  return (
    <header className={cn('flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between', st.root, className)}>
      <div className="min-w-0 flex-1">
        {eyebrow && <p className={st.eyebrow}>{eyebrow}</p>}
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <Title id={titleId} className={cn('min-w-0 break-words', st.title)}>{title}</Title>
          {density !== 'dialog' && hasStatuses && <><Statuses statuses={statuses} />{badges}</>}
        </div>
        {items.length > 0 && (
          <p data-testid="record-header-context" className={cn('flex min-w-0 flex-wrap items-center gap-x-1.5 break-words', st.context)}>
            {items.map((item, i) => (
              // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- context items are arbitrary ReactNodes (usually short strings such as model/customer that may repeat) with no identity; the list is positional, never reordered, and its spans hold no state, so position is the stable key
              <Fragment key={i}>
                {i > 0 && <span aria-hidden="true" className="text-neutral-400">·</span>}
                <span className="min-w-0 break-words">{item}</span>
              </Fragment>
            ))}
          </p>
        )}
        {density === 'dialog' && hasStatuses && (
          <div className="mt-3 flex flex-wrap items-center gap-2"><Statuses statuses={statuses} />{badges}</div>
        )}
        {(metrics.length > 0 || related.length > 0) && (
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
        )}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto sm:justify-end">{actions}</div>}
    </header>
  );
}
