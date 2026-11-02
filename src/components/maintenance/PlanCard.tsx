import StatusBadge from "@/components/ui/StatusBadge";
import {
  CATEGORY_LABELS,
  type AssessedPlan,
  type MaintenanceStatus,
} from "@/lib/maintenance/types";
import { buttonClass } from "./formFields";
import type { MaintenanceAction } from "./MaintenanceActionForm";
import { STATUS_LABELS, displayDate, displayKm } from "./presentation";

const STATUS_TONES = {
  NOT_CONFIGURED: "neutral",
  NOT_DUE: "success",
  DUE_SOON: "warning",
  DUE: "warning",
  OVERDUE: "danger",
  NEEDS_DATA: "info",
} as const;
export function DueBadge({ status }: { status: MaintenanceStatus }) {
  return (
    <StatusBadge tone={STATUS_TONES[status]}>
      {STATUS_LABELS[status]}
    </StatusBadge>
  );
}

export default function PlanCard({
  plan,
  canDo,
  onAction,
}: {
  plan: AssessedPlan;
  canDo: (action: string) => boolean;
  onAction: (action: MaintenanceAction, plan: AssessedPlan) => void;
}) {
  const configured = plan.intervalMonths !== null || plan.intervalKm !== null;
  return (
    <article className="card flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-ink">
          {CATEGORY_LABELS[plan.category]}
        </h3>
        <DueBadge status={plan.assessment.status} />
      </div>
      <dl className="grid grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="text-neutral-500">Next due date</dt>
          <dd className="font-medium">{displayDate(plan.nextDate)}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">Next due mileage</dt>
          <dd className="font-medium">{displayKm(plan.nextKm)}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">Interval</dt>
          <dd>
            {[
              plan.intervalMonths ? `${plan.intervalMonths} months` : null,
              plan.intervalKm ? displayKm(plan.intervalKm) : null,
            ]
              .filter(Boolean)
              .join(" / ") || "Not configured"}
          </dd>
        </div>
        <div>
          <dt className="text-neutral-500">Last completed</dt>
          <dd>
            {displayDate(plan.lastDate)} · {displayKm(plan.lastKm)}
          </dd>
        </div>
      </dl>
      {plan.assessment.reasons.length > 0 && (
        <p className="text-sm text-neutral-600">
          {plan.assessment.reasons.join(" ")}
        </p>
      )}
      {plan.assessment.mileageNeedsUpdate && (
        <p className="text-sm font-medium text-[var(--status-warning-fg)]">
          Mileage update needed
        </p>
      )}
      {plan.scheduledDate && (
        <p className="rounded-md bg-muted-bg p-3 text-sm">
          Scheduled {displayDate(plan.scheduledDate)}
          {plan.workshop ? ` · ${plan.workshop}` : ""}
        </p>
      )}
      {!["MANUAL", "UNCONFIGURED", "FLEETOPS"].includes(
        plan.source.toUpperCase(),
      ) && (
        <p className="text-xs text-neutral-500">
          Baseline source: {plan.source}
        </p>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        {canDo("configure") && (
          <button
            type="button"
            className={buttonClass}
            onClick={() => onAction("configure", plan)}
          >
            Configure
          </button>
        )}
        {canDo("schedule") && (
          <button
            type="button"
            className={buttonClass}
            onClick={() => onAction("schedule", plan)}
            disabled={
              !configured && plan.nextDate === null && plan.nextKm === null
            }
          >
            Schedule
          </button>
        )}
        {canDo("complete") && (
          <button
            type="button"
            className={buttonClass}
            onClick={() => onAction("complete", plan)}
            disabled={!configured}
          >
            Complete
          </button>
        )}
      </div>
    </article>
  );
}
