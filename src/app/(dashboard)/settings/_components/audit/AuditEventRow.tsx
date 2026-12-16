'use client';

import { useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import type { AuditEvent } from './groupEvents';
import { actionTone, fieldLabel, formatTime, moduleLabel } from './auditLabels';
import FieldDiffList from './FieldDiffList';
import RecordChip from './RecordChip';

/** Field pills shown inline before collapsing into a "+N" counter. */
const INLINE_PILLS = 3;

/** Server-resolved display name first, then the people directory, then the stored value. */
function actorName(event: AuditEvent, name: (raw: string) => string): string {
  if (event.userDisplayName) return event.userDisplayName;
  const stored = event.userName || event.userEmail;
  return stored ? name(stored) : 'Unknown user';
}

/**
 * One change event — a user's edit to one record, however many fields it
 * touched. Collapsed it reads as a sentence; expanded it shows the field diff.
 */
export default function AuditEventRow({ event }: { event: AuditEvent }) {
  const [open, setOpen] = useState(false);
  // Settings is super_admin only, so the full web-user list is readable here.
  const people = usePeopleDirectory({ includeWebUsers: true });

  const named = event.changes.filter((c) => c.fieldName !== null);
  const pills = named.slice(0, INLINE_PILLS);
  const overflow = named.length - pills.length;
  const panelId = `audit-event-${event.key}`;

  return (
    <div className="border-b border-[var(--color-warm-border)] last:border-0">
      <div className="flex items-start gap-3 px-4 py-3 sm:px-5 hover:bg-[var(--color-muted-bg)]">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={panelId}
          className="interactive dashboard-touch flex min-w-0 flex-1 items-start gap-3 text-left sm:gap-4"
        >
          {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element suppresses hydration warning */}
          <time
            dateTime={event.at}
            suppressHydrationWarning
            className="w-16 shrink-0 pt-0.5 font-mono text-2xs text-tabular text-neutral-500 sm:w-20"
          >
            {formatTime(event.at)}
          </time>

          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span
                className="text-sm font-medium text-ink"
                title={event.userEmail ?? undefined}
              >
                {actorName(event, people.name)}
              </span>
              <StatusBadge tone={actionTone(event.action)} size="sm">
                {event.action}
              </StatusBadge>
              <span className="text-xs text-neutral-500">{moduleLabel(event.module)}</span>
            </span>

            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              {pills.map((change) => (
                <span
                  key={change.rowId}
                  className="rounded-md bg-[var(--color-primary-50)] px-1.5 py-0.5 text-2xs text-[var(--color-primary-accessible)]"
                >
                  {fieldLabel(event.module, change.fieldName as string)}
                </span>
              ))}
              {overflow > 0 && (
                <span className="text-2xs text-neutral-500">+{overflow} more</span>
              )}
              {named.length === 0 && event.summary && (
                <span className="truncate text-xs text-neutral-500">{event.summary}</span>
              )}
            </span>
          </span>

          <svg
            aria-hidden
            className={`mt-1 size-3.5 shrink-0 text-neutral-500 transition-transform ${open ? 'rotate-90' : ''}`}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
        </button>

        {/* Sibling of the disclosure button — a button can't nest inside one. */}
        <div className="hidden shrink-0 pt-0.5 md:block md:max-w-[14rem]">
          <RecordChip recordId={event.recordId} table={event.recordTable} label={event.recordLabel} href={event.recordHref} />
        </div>
      </div>

      {open && (
        <div id={panelId} className="border-t border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-4 py-3 sm:px-5 sm:pl-24">
          <div className="mb-2 flex flex-wrap items-center gap-2 md:hidden">
            <RecordChip recordId={event.recordId} table={event.recordTable} label={event.recordLabel} href={event.recordHref} />
          </div>
          {event.summary && named.length > 0 && (
            <p className="mb-2 text-xs text-neutral-500">{event.summary}</p>
          )}
          <FieldDiffList changes={event.changes} module={event.module} />
        </div>
      )}
    </div>
  );
}
