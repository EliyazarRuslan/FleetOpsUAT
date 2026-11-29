'use client';

import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import {
  OVERTIME_REASON_MAX,
  calcOvertimeHours,
  formatOvertimeHours,
} from '@/lib/overtime';

/** The three fields the runner types; No of Hours is derived from the pair. */
export type OvertimeField = 'start' | 'end' | 'reason';

interface OvertimeFieldsProps {
  start: string;
  end: string;
  reason: string;
  onChange: (field: OvertimeField, value: string) => void;
  /** Renders the block read-only — job completed OR not started yet. */
  disabled?: boolean;
  /** Inline message for a half-filled start/end pair. */
  error?: string | null;
  /** Legend styling, so the block matches whichever form hosts it. */
  legendClassName?: string;
}

/**
 * Overtime block shared by the mobile Detailing/Recoveries form (inside
 * Claim / Allowance) and the Recovery/SRT breakdown report form.
 *
 * Optional as a whole — an empty block claims no overtime. Filling one time
 * without the other is blocked by the host form's validation (and rejected
 * server-side); the message renders here.
 */
export default function OvertimeFields({
  start,
  end,
  reason,
  onChange,
  disabled = false,
  error = null,
  legendClassName = 'label-th',
}: OvertimeFieldsProps) {
  const hours = formatOvertimeHours(calcOvertimeHours(start, end));

  return (
    <fieldset disabled={disabled} className="m-0 border-0 p-0">
      <legend className={cn('mb-2', legendClassName)}>Overtime</legend>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Input
            id="overtimeStart"
            label="Overtime start time"
            inputSize="lg"
            type="time"
            value={start}
            onChange={(e) => onChange('start', e.target.value)}
            error={error ?? undefined}
          />
          <Input
            id="overtimeEnd"
            label="Overtime end time"
            inputSize="lg"
            type="time"
            value={end}
            onChange={(e) => onChange('end', e.target.value)}
          />
        </div>

        {/* Derived, never typed — an end time before the start wrapped past
            midnight, so the calculation adds a day. */}
        <Input
          id="overtimeHours"
          label="No. of hours"
          inputSize="lg"
          value={hours}
          readOnly
          placeholder="—"
          aria-label="Overtime hours, calculated automatically"
          title="Calculated from the start and end time (past midnight included)"
          hint="Auto-calculated"
        />

        <Input
          id="overtimeReason"
          label="Overtime reason"
          inputSize="lg"
          value={reason}
          maxLength={OVERTIME_REASON_MAX}
          onChange={(e) => onChange('reason', e.target.value)}
          placeholder="Why the overtime was needed"
        />

        <p className="text-mobile-label text-neutral-600">
          Leave blank when no overtime was worked.
        </p>
      </div>
    </fieldset>
  );
}
