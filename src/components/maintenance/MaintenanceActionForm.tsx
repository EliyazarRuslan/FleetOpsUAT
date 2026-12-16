"use client";

import { FieldShell } from "@/components/ui/form/LockedAdornment";
import { useRef, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import type { MaintenancePlan } from "@/lib/maintenance/types";
import { singaporeToday } from "@/lib/maintenance/rules";
import { mutationSchema } from "@/lib/maintenance/validation";
import { OutcomeField, ScheduleFields } from "./ActionFields";
import {
  buttonClass,
  ConfigureFields,
  Field,
  inputClass,
  primaryClass,
} from "./formFields";

export type MaintenanceAction =
  "configure" | "mileage" | "schedule" | "complete";
const SAVE_LABELS: Record<MaintenanceAction, string> = {
  configure: "Save plan",
  mileage: "Save mileage",
  schedule: "Save appointment",
  complete: "Record completion",
};

/** Cancels the appointment: the schedule action with no date clears date and workshop. */
function removeBookingPayload(plan: MaintenancePlan) {
  return {
    action: "schedule" as const,
    category: plan.category,
    revision: plan.revision,
    date: null,
    workshop: "",
  };
}

function formPayload(
  form: HTMLFormElement,
  action: MaintenanceAction,
  plan: MaintenancePlan,
) {
  const values = new FormData(form);
  const str = (name: string) => String(values.get(name) ?? "").trim();
  const num = (name: string) => (str(name) === "" ? null : Number(str(name)));
  const base = { action, category: plan.category, revision: plan.revision };
  if (action === "mileage") return { action, date: str("date"), km: num("km") };
  if (action === "schedule")
    return { ...base, date: str("date") || null, workshop: str("workshop") };
  if (action === "complete")
    return {
      ...base,
      date: str("date"),
      km: num("km"),
      outcome: str("outcome"),
      notes: str("notes"),
    };
  return {
    ...base,
    intervalMonths: num("intervalMonths"),
    intervalKm: num("intervalKm"),
    lastDate: str("lastDate") || null,
    lastKm: num("lastKm"),
    nextDate: str("nextDate") || null,
    nextKm: num("nextKm"),
    warningDays: num("warningDays"),
    warningKm: num("warningKm"),
  };
}

export default function MaintenanceActionForm({
  vehicleId,
  action,
  plan,
  onSaved,
  onCancel,
  onPendingChange,
}: {
  vehicleId: string;
  action: MaintenanceAction;
  plan: MaintenancePlan;
  onSaved: () => void;
  onCancel: () => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  // Keep retry identity for an unchanged submission after a network failure.
  const identity = useRef<{ payload: string; requestId: string } | null>(null);
  const today = singaporeToday();
  const mutation = useMutation({
    onMutate: () => onPendingChange?.(true),
    mutationFn: async (payload: ReturnType<typeof formPayload>) => {
      const signature = JSON.stringify(payload);
      if (identity.current?.payload !== signature)
        identity.current = {
          payload: signature,
          requestId: crypto.randomUUID(),
        };
      const parsed = mutationSchema.safeParse({
        ...payload,
        requestId: identity.current.requestId,
      });
      if (!parsed.success)
        throw new Error(
          parsed.error.issues.map((issue) => issue.message).join(" "),
        );
      const response = await fetch(
        `/api/maintenance/${encodeURIComponent(vehicleId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
        },
      );
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(
          result.error || "Unable to save maintenance information.",
        );
    },
    onSuccess: onSaved,
    onSettled: () => onPendingChange?.(false),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mutation.isPending)
      mutation.mutate(formPayload(event.currentTarget, action, plan));
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <fieldset disabled={mutation.isPending} className="grid gap-4">
        {action === "configure" && (
          <ConfigureFields plan={plan} today={today} disabled={mutation.isPending} />
        )}
        {action === "mileage" && (
          <p className="text-sm text-neutral-600">
            Enter the odometer reading and the date it was observed. FleetOps
            checks it against existing readings and records your name.
          </p>
        )}
        {(action === "mileage" || action === "complete") && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              disabled={mutation.isPending}
              label={action === "mileage" ? "Reading date" : "Completion date"}
              name="date"
              type="date"
              required
              max={today}
              defaultValue={today}
            />
            <Field
              disabled={mutation.isPending}
              label="Odometer (km)"
              name="km"
              type="number"
              required
              min="0"
              max="9999999"
            />
          </div>
        )}
        {action === "schedule" && (
          <ScheduleFields
            disabled={mutation.isPending}
            plan={plan}
            today={today}
            onRemoveBooking={() => {
              if (!mutation.isPending) mutation.mutate(removeBookingPayload(plan));
            }}
          />
        )}
        {action === "complete" && (
          <>
            <OutcomeField plan={plan} />
            <label className="grid gap-1 text-sm font-medium">
              <span>Completion notes</span>
              <FieldShell locked={mutation.isPending} multiline>
                <textarea
                  name="notes"
                  className={inputClass}
                  rows={3}
                  maxLength={2000}
                />
              </FieldShell>
            </label>
            <p className="text-sm text-neutral-600">
              The next due thresholds will be calculated from this completion
              using the configured intervals. This plan&apos;s appointment will
              be cleared.
            </p>
          </>
        )}
      </fieldset>
      {mutation.error && (
        <p
          role="alert"
          className="rounded-md border border-danger p-3 text-sm text-[var(--status-danger-fg)]"
        >
          {mutation.error.message}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          className={buttonClass}
          onClick={onCancel}
          disabled={mutation.isPending}
        >
          Cancel
        </button>
        <button
          type="submit"
          className={primaryClass}
          disabled={mutation.isPending}
        >
          {mutation.isPending ? "Saving…" : SAVE_LABELS[action]}
        </button>
      </div>
    </form>
  );
}
