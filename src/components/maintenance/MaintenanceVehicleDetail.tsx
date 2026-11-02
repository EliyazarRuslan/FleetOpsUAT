"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useModulePermissions } from "@/hooks/useModulePermissions";
import MaintenanceDialog from "./MaintenanceDialog";
import type { AssessedPlan, MaintenanceDetail } from "@/lib/maintenance/types";
import { CATEGORY_LABELS } from "@/lib/maintenance/types";
import PlanCard from "./PlanCard";
import { displayDate, displayKm } from "./presentation";
import MaintenanceActionForm, {
  type MaintenanceAction,
} from "./MaintenanceActionForm";
import { buttonClass, primaryClass } from "./formFields";
import { getMaintenanceData } from "./api";

const ACTION_TITLES = {
  configure: "Configure plan",
  mileage: "Update mileage",
  schedule: "Schedule maintenance",
  complete: "Record completion",
};

export default function MaintenanceVehicleDetail({
  vehicleId,
  onBack,
}: {
  vehicleId: string;
  onBack: () => void;
}) {
  const client = useQueryClient();
  const permissions = useModulePermissions("maintenance");
  const [editing, setEditing] = useState<{
    action: MaintenanceAction;
    plan: AssessedPlan;
  } | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const query = useQuery({
    queryKey: ["maintenance", vehicleId],
    queryFn: ({ signal }) =>
      getMaintenanceData<MaintenanceDetail>(
        `/api/maintenance/${encodeURIComponent(vehicleId)}`,
        signal,
      ),
  });
  function startAction(action: MaintenanceAction, plan: AssessedPlan) {
    setSaved(false);
    setEditing({ action, plan });
  }
  function finishAction() {
    setEditing(null);
    setSaved(true);
    void client.invalidateQueries({ queryKey: ["maintenance"] });
  }
  const vehicle = query.data;
  const canDo = (action: string) =>
    permissions.loaded && permissions.canDo(action);
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          className={buttonClass}
          onClick={onBack}
          disabled={saving}
        >
          ← All vehicles
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch();
          }}
        >
          Refresh
        </button>
      </div>
      {query.isPending && <p role="status">Loading maintenance records…</p>}
      {query.error && (
        <p role="alert" className="card p-5 text-[var(--status-danger-fg)]">
          {query.error.message}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm font-medium text-[var(--status-success-fg)]">
          Maintenance information saved.
        </p>
      )}
      {vehicle && (
        <>
          <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <h2 className="text-2xl font-semibold text-ink">
                {vehicle.vehicleNumber}
              </h2>
              <p className="text-sm text-neutral-600">
                {vehicle.model} · CCE: {vehicle.cceOwner || "Unassigned"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <p className="font-semibold">
                  {vehicle.mileage
                    ? displayKm(vehicle.mileage.km)
                    : "No dated mileage"}
                </p>
                <p className="text-xs text-neutral-500">
                  {vehicle.mileage
                    ? `${displayDate(vehicle.mileage.date)} · ${vehicle.mileage.source}`
                    : "Add an odometer reading to assess mileage thresholds."}
                </p>
              </div>
              {canDo("mileage") && vehicle.plans[0] && (
                <button
                  type="button"
                  className={primaryClass}
                  onClick={() => startAction("mileage", vehicle.plans[0])}
                >
                  Update mileage
                </button>
              )}
            </div>
          </section>
          <div className="grid gap-4 xl:grid-cols-2">
            {vehicle.plans.map((plan) => (
              <PlanCard
                key={plan.category}
                plan={plan}
                canDo={canDo}
                onAction={startAction}
              />
            ))}
          </div>
          <section className="card p-5">
            <h2 className="mb-4 text-lg font-semibold">Maintenance history</h2>
            {vehicle.history.length === 0 ? (
              <p className="text-sm text-neutral-500">
                No completions recorded in this maintenance module yet. Existing
                service baselines are shown on the plans above.
              </p>
            ) : (
              <ol className="divide-y divide-warm-border">
                {vehicle.history.map((entry) => (
                  <li key={entry.id} className="py-4 first:pt-0">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">
                        {CATEGORY_LABELS[entry.category]} ·{" "}
                        {entry.outcome.toLowerCase()}
                      </span>
                      <span className="text-sm">
                        {displayDate(entry.date)} · {displayKm(entry.km)}
                      </span>
                    </div>
                    {entry.notes && (
                      <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-600">
                        {entry.notes}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-neutral-500">
                      Recorded by {entry.performedBy}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
      {editing && (
        <MaintenanceDialog
          saving={saving}
          onClose={() => {
            if (!saving) setEditing(null);
          }}
          title={`${ACTION_TITLES[editing.action]}${editing.action === "mileage" ? "" : ` · ${CATEGORY_LABELS[editing.plan.category]}`}`}
        >
          <MaintenanceActionForm
            key={`${editing.action}-${editing.plan.category}-${editing.plan.revision}`}
            vehicleId={vehicleId}
            action={editing.action}
            plan={editing.plan}
            onSaved={finishAction}
            onCancel={() => setEditing(null)}
            onPendingChange={setSaving}
          />
        </MaintenanceDialog>
      )}
    </div>
  );
}
