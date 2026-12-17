import { FieldShell } from "@/components/ui/form/LockedAdornment";
import { DISABLED_CONTROL } from "@/components/ui/controlStates";
import { useId, type InputHTMLAttributes } from "react";
import type { MaintenancePlan } from "@/lib/maintenance/types";
import { nextDueDefaults } from "./configureDefaults";
import { displayDate, displayKm } from "./presentation";

export const inputClass =
  "interactive kit-text-field w-full rounded-md border border-warm-border bg-surface-raised px-3 py-2 text-sm text-ink";
export const buttonClass =
  `interactive dashboard-touch rounded-md border border-warm-border px-4 py-2 text-sm font-medium ${DISABLED_CONTROL}`;
export const primaryClass = `${buttonClass} bg-primary text-[var(--color-on-primary)]`;

export function Field({
  label,
  name,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; hint?: string }) {
  const hintId = useId();
  return (
    <div className="grid gap-1">
      <label className="grid gap-1 text-sm font-medium">
        <span>{label}</span>
        <FieldShell locked={props.disabled || props.readOnly}>
          <input name={name} className={inputClass} aria-describedby={hint ? hintId : undefined} {...props} />
        </FieldShell>
      </label>
      {hint && (
        <p id={hintId} className="text-xs text-neutral-500">
          {hint}
        </p>
      )}
    </div>
  );
}

export function ConfigureFields({
  plan,
  today,
  disabled,
}: {
  plan: MaintenancePlan;
  today: string;
  disabled: boolean;
}) {
  const next = nextDueDefaults(plan);
  return (
    <>
      <p className="text-sm text-neutral-600">
        Enter GBCR-approved intervals. Supply a last maintenance reading or an
        explicit next due threshold for each interval. Blank means that
        threshold is not used.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          disabled={disabled}
          label="Interval (months)"
          name="intervalMonths"
          type="number"
          min="1"
          max="120"
          defaultValue={plan.intervalMonths ?? ""}
        />
        <Field
          disabled={disabled}
          label="Interval (km)"
          name="intervalKm"
          type="number"
          min="1"
          max="9999999"
          defaultValue={plan.intervalKm ?? ""}
        />
        <Field
          disabled={disabled}
          label="Last maintenance date"
          name="lastDate"
          type="date"
          max={today}
          defaultValue={plan.lastDate ?? ""}
        />
        <Field
          disabled={disabled}
          label="Last maintenance mileage (km)"
          name="lastKm"
          type="number"
          min="0"
          max="9999999"
          defaultValue={plan.lastKm ?? ""}
        />
        <Field
          disabled={disabled}
          label="Next due date"
          name="nextDate"
          type="date"
          defaultValue={next.nextDate.value}
          hint={
            next.nextDate.calculated
              ? `Calculated: ${displayDate(next.nextDate.calculated)}. Leave blank to use it.`
              : "Leave blank to calculate from the last date and interval."
          }
        />
        <Field
          disabled={disabled}
          label="Next due mileage (km)"
          name="nextKm"
          type="number"
          min="0"
          max="9999999"
          defaultValue={next.nextKm.value}
          placeholder={
            next.nextKm.calculated !== null
              ? `Calculated: ${displayKm(next.nextKm.calculated)}`
              : undefined
          }
          hint={
            next.nextKm.calculated !== null
              ? "Leave blank to use the calculated mileage."
              : "Leave blank to calculate from the last mileage and interval."
          }
        />
        <Field
          disabled={disabled}
          label="Due soon warning (days)"
          name="warningDays"
          type="number"
          min="0"
          max="365"
          required
          defaultValue={plan.warningDays}
        />
        <Field
          disabled={disabled}
          label="Due soon warning (km)"
          name="warningKm"
          type="number"
          min="0"
          max="9999999"
          required
          defaultValue={plan.warningKm}
        />
      </div>
      <p className="text-xs text-neutral-500">
        Leave next due blank to calculate it from the last maintenance date or
        mileage and its interval. An explicit next due value takes precedence.
      </p>
    </>
  );
}
