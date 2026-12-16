'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import StatusMenu from '@/components/ui/StatusMenu';
import { statusTone } from '@/lib/status/statusTone';
import { editableStatusOptions, statusDisplay, statusKey, storedValueFor } from './statusVocabulary';

const NO_EDIT_TITLE = 'Your role has no edit permission for this field';

/**
 * A vehicle status pill with the shared Replacements wording ("Long term" for
 * LT, sentence case). The label never truncates.
 */
export function VehicleStatusBadge({ status, size = 'sm' }: { status: string | null | undefined; size?: 'sm' | 'md' }) {
  if (!status?.trim()) return <span className="text-neutral-400">—</span>;
  return (
    <StatusBadge tone={statusTone(status)} size={size}>
      {statusDisplay(status)}
    </StatusBadge>
  );
}

interface StatusPickerProps {
  /** Stored status of the row (any spelling). */
  value: string | null;
  /** Statuses this tab may set — POOL_STATUS_OPTIONS or STATUS_OPTIONS. */
  options: readonly string[];
  /** Called with the stored value of the picked status, only when it changes. */
  onChange: (value: string) => void;
  disabled?: boolean;
  /** e.g. "Status for SGA1234A". */
  ariaLabel: string;
}

/**
 * Inline status editor: the full status pill opens a list of the tab's
 * statuses. Replaces the native `<select>` that clipped labels to
 * "Pendir" / "Avail" in narrow columns.
 */
export default function StatusPicker({ value, options, onChange, disabled = false, ariaLabel }: StatusPickerProps) {
  const current = value?.trim() ?? '';
  const trigger = current ? <VehicleStatusBadge status={current} /> : <StatusBadge tone="neutral" size="sm">Set status</StatusBadge>;
  if (disabled) {
    return <span title={NO_EDIT_TITLE} aria-disabled="true" className={`inline-block cursor-not-allowed ${current ? '' : '[&>span]:text-disabled-fg'}`}>{trigger}</span>;
  }
  return (
    <span onClick={(e) => e.stopPropagation()} className="inline-block">
      <StatusMenu
        value={storedValueFor(current, options)}
        trigger={trigger}
        options={editableStatusOptions(current, options)}
        onSelect={(next) => { if (statusKey(next) !== statusKey(current)) onChange(next); }}
        ariaLabel={ariaLabel}
        menuWidth={248}
      />
    </span>
  );
}
