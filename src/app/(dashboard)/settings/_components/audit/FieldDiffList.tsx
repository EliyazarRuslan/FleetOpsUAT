'use client';

import type { AuditChange } from './groupEvents';
import { fieldLabel } from './auditLabels';
import { parseAuditValue } from './auditValues';
import ValueChips from './ValueChips';

/**
 * The expanded body of a change event: one line per field, old → new.
 *
 * `old_value` is null for most writers (see logPatchAudit); the API fills the
 * "before" from the field's previous logged value. A change with no previous
 * value at all reads "set to X" rather than a misleading "empty → X".
 */
export default function FieldDiffList({
  changes,
  module,
}: {
  changes: readonly AuditChange[];
  module: string | null;
}) {
  return (
    <dl className="divide-y divide-[var(--color-warm-border)]">
      {changes.map((change) => {
        const oldValue = parseAuditValue(change.oldValue);
        const newValue = parseAuditValue(change.newValue);
        const hasPrevious = oldValue.kind !== 'empty';

        return (
          <div
            key={change.rowId}
            className="grid gap-1 py-2.5 sm:grid-cols-[minmax(9rem,1fr)_2.6fr] sm:gap-4"
          >
            <dt className="text-xs font-medium text-neutral-500">
              {change.fieldName ? fieldLabel(module, change.fieldName) : 'Record'}
            </dt>
            <dd className="min-w-0 text-xs">
              {change.fieldName === null && newValue.kind === 'empty' ? (
                <span className="text-neutral-500">{change.summary ?? 'No field detail recorded'}</span>
              ) : hasPrevious && (change.oldValue ?? '') === (change.newValue ?? '') ? (
                <span className="flex flex-wrap items-baseline gap-2">
                  <ValueChips value={newValue} tone="new" />
                  <span className="text-neutral-500">unchanged (saved again)</span>
                </span>
              ) : hasPrevious ? (
                <span
                  className="flex flex-wrap items-baseline gap-2"
                  title={change.beforeInferred ? 'Before value taken from the previous logged change' : undefined}
                >
                  <ValueChips value={oldValue} tone="old" />
                  <span aria-hidden className="text-neutral-500">→</span>
                  <span className="sr-only">changed to</span>
                  <ValueChips value={newValue} tone="new" />
                </span>
              ) : (
                <span className="flex flex-wrap items-baseline gap-2">
                  <span className="text-neutral-500">set to</span>
                  <ValueChips value={newValue} tone="new" />
                </span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
