'use client';

import { cn } from '@/lib/utils';
import { humanizeKey } from './auditLabels';
import type { ParsedValue } from './auditValues';

/**
 * Render a parsed audit value. Structured values (JSON objects/arrays) become
 * key:value chips so a `workshopScopes` change reads as "Ubi · Polish" instead
 * of a wall of escaped JSON.
 */
export default function ValueChips({ value, tone }: { value: ParsedValue; tone: 'old' | 'new' }) {
  if (value.kind === 'empty') {
    return <span className="text-neutral-400 italic">empty</span>;
  }

  if (value.kind === 'text') {
    return (
      <span
        className={cn(
          'font-mono text-xs break-words',
          tone === 'old' ? 'text-neutral-500 line-through decoration-neutral-300' : 'text-charcoal',
        )}
      >
        {value.text}
      </span>
    );
  }

  if (value.kind === 'pairs') {
    return (
      <span className="inline-flex flex-wrap gap-1">
        {value.pairs.map((pair) => (
          <span
            key={pair.key}
            className={cn(
              'inline-flex items-baseline gap-1 rounded-md border px-1.5 py-0.5',
              tone === 'old'
                ? 'border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] text-neutral-500'
                : 'border-[var(--color-warm-border)] bg-white text-charcoal',
            )}
          >
            <span className="text-[10px] uppercase tracking-[var(--tracking-label)] text-neutral-400">
              {humanizeKey(pair.key)}
            </span>
            <span className="font-mono text-xs">{pair.value}</span>
          </span>
        ))}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-col gap-1">
      {value.items.map((item, i) => (
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- position IS the identity here: these are the entries of one immutable JSON value parsed for display, so the list never reorders, filters or accepts insertions, and the children hold no state. A content-derived key would be worse — parseWorkshopScopes (src/app/api/detailing/route.ts) does not dedupe, so two byte-identical entries are legal and would collide.
        <ValueChips key={i} value={item} tone={tone} />
      ))}
    </span>
  );
}
