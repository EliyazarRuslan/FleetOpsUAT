"use client";

import { useId, useState } from "react";
import Select from "@/components/ui/Select";
import LookupCombobox from "@/components/ui/form/LookupCombobox";
import type { MaintenancePlan } from "@/lib/maintenance/types";
import { buttonClass, Field } from "./formFields";
import { displayDate } from "./presentation";

/**
 * Appointment date + workshop (master list). The workshop is controlled, so
 * a hidden input carries it into the form's FormData. A booked plan gets a
 * separate "Remove booking" button instead of "clear the date to cancel".
 */
export function ScheduleFields({
  plan,
  today,
  disabled,
  onRemoveBooking,
}: {
  plan: MaintenancePlan;
  today: string;
  disabled: boolean;
  onRemoveBooking: () => void;
}) {
  const id = useId();
  const [workshop, setWorkshop] = useState(plan.workshop ?? "");
  return (
    <>
      <Field
        disabled={disabled}
        label="Appointment date"
        name="date"
        type="date"
        required
        min={today}
        defaultValue={plan.scheduledDate ?? ""}
      />
      <LookupCombobox
        disabled={disabled}
        kind="workshop"
        id={`${id}-workshop`}
        label="Workshop"
        value={workshop}
        onChange={(value) => setWorkshop(value)}
        allowFreeText
        placeholder="Choose a workshop"
      />
      <input type="hidden" name="workshop" value={workshop} />
      <p className="text-sm text-neutral-600">
        Scheduling keeps the due alert active until work is completed.
      </p>
      {plan.scheduledDate && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted-bg p-3 text-sm">
          <span>
            Booked for {displayDate(plan.scheduledDate)}
            {plan.workshop ? ` · ${plan.workshop}` : ""}
          </span>
          <button type="button" className={`dashboard-touch ${buttonClass} text-[var(--status-danger-fg)]`} onClick={onRemoveBooking}>
            Remove booking
          </button>
        </div>
      )}
    </>
  );
}

/** Work performed on completion; routine servicing has one choice, so it shows disabled. */
export function OutcomeField({ plan }: { plan: MaintenancePlan }) {
  const id = useId();
  const options =
    plan.category === "SERVICING"
      ? [{ label: "Routine service", value: "SERVICE" }]
      : [
          { label: "Inspection", value: "INSPECTION" },
          { label: "Replacement", value: "REPLACEMENT" },
        ];
  const [outcome, setOutcome] = useState(options[0].value);
  return (
    <>
      <Select
        id={`${id}-outcome`}
        label="Work performed"
        selectSize="md"
        options={options}
        value={outcome}
        disableWhenFewerThan={2}
        onChange={(event) => setOutcome(event.target.value)}
      />
      <input type="hidden" name="outcome" value={outcome} />
    </>
  );
}
