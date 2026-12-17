"use client";

import StatusBadge from "@/components/ui/StatusBadge";
import {
  ACTIONS_COL,
  PLATE_COL,
  PlateCell,
  RowActions,
  TD,
  TH,
  TruncCell,
} from "@/components/ui/table";
import {
  CATEGORY_LABELS,
  MAINTENANCE_CATEGORIES,
  type MaintenanceCategory,
  type MaintenanceVehicle,
} from "@/lib/maintenance/types";
import { cn } from "@/lib/utils";
import {
  CATEGORY_COLUMN_LABELS,
  isConfigured,
  needsMileageUpdate,
  notSetUpCount,
  planFor,
} from "./listHelpers";
import { missingShort, needsDataText } from "./needsData";
import { displayDate, displayKm } from "./presentation";

const MILEAGE_HINT =
  "Mileage update needed: no dated reading in the last 30 days";

// Below xl (1024px viewport) the mileage stacks under the vehicle and the
// model / CCE split onto two capped lines, so the table fits its card.
const MILEAGE_COL = "hidden xl:table-cell";

function WarningIcon() {
  return (
    <svg
      className="size-4"
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden
    >
      <path
        fillRule="evenodd"
        d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 6a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 6zm0 9a1 1 0 100-2 1 1 0 000 2z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function VehicleCell({ vehicle }: { vehicle: MaintenanceVehicle }) {
  const missing = notSetUpCount(vehicle);
  return (
    <th scope="row" className={cn(TD, PLATE_COL, "text-left font-normal")}>
      <PlateCell plate={vehicle.vehicleNumber} />
      <TruncCell
        text={vehicle.model}
        className="max-w-[8rem] text-xs text-neutral-500 xl:max-w-[12rem]"
      />
      <TruncCell
        text={`CCE: ${vehicle.cceOwner || "Unassigned"}`}
        className="max-w-[8rem] text-xs text-neutral-500 xl:max-w-[12rem]"
      />
      {missing > 0 && (
        <p className="text-xs text-neutral-500">{missing} not set up</p>
      )}
      <div className="mt-1 text-xs text-neutral-600 xl:hidden">
        <MileageValue vehicle={vehicle} />
      </div>
    </th>
  );
}

function MileageCell({ vehicle }: { vehicle: MaintenanceVehicle }) {
  return (
    <td className={cn(TD, MILEAGE_COL, "whitespace-nowrap")}>
      <MileageValue vehicle={vehicle} />
    </td>
  );
}

/** Latest dated reading, its date and the stale-mileage warning. */
function MileageValue({ vehicle }: { vehicle: MaintenanceVehicle }) {
  return (
    <>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="tabular-nums">
          {vehicle.mileage ? displayKm(vehicle.mileage.km) : "No reading"}
        </span>
        {needsMileageUpdate(vehicle) && (
          <span
            role="img"
            title={MILEAGE_HINT}
            aria-label={MILEAGE_HINT}
            className="text-[var(--status-warning-fg)]"
          >
            <WarningIcon />
          </span>
        )}
      </span>
      {vehicle.mileage && (
        <p className="text-xs tabular-nums text-neutral-500">
          {displayDate(vehicle.mileage.date)}
        </p>
      )}
    </>
  );
}

function PlanCell({
  vehicle,
  category,
}: {
  vehicle: MaintenanceVehicle;
  category: MaintenanceCategory;
}) {
  const plan = planFor(vehicle, category);
  if (!plan || !isConfigured(plan))
    return (
      <td className={TD} title="Not set up">
        <span aria-hidden className="text-neutral-500">
          —
        </span>
        <span className="sr-only">Not set up</span>
      </td>
    );
  const missing = needsDataText(plan);
  return (
    <td className={TD}>
      <span title={missing ?? undefined} className="inline-flex flex-col items-start gap-0.5">
        <StatusBadge status={plan.assessment.status} />
        {missing && <span className="sr-only">{missing}</span>}
        {missing && (
          <span aria-hidden className="max-w-[7rem] text-xs leading-tight text-neutral-500">
            {missingShort(plan)}
          </span>
        )}
      </span>
    </td>
  );
}

function MaintenanceRow({
  vehicle,
  onManage,
}: {
  vehicle: MaintenanceVehicle;
  onManage: (id: string) => void;
}) {
  return (
    <tr className="hover:bg-neutral-50">
      <VehicleCell vehicle={vehicle} />
      <MileageCell vehicle={vehicle} />
      {MAINTENANCE_CATEGORIES.map((category) => (
        <PlanCell key={category} vehicle={vehicle} category={category} />
      ))}
      <td className={cn(TD, ACTIONS_COL)}>
        <RowActions
          ariaLabel={`Actions for ${vehicle.vehicleNumber}`}
          primary={{
            label: "Manage",
            ariaLabel: `Manage ${vehicle.vehicleNumber}`,
            onClick: () => onManage(vehicle.id),
          }}
        />
      </td>
    </tr>
  );
}

/** Four fixed maintenance columns so labels and badges line up row to row. */
export default function MaintenanceTable({
  vehicles,
  onManage,
}: {
  vehicles: readonly MaintenanceVehicle[];
  onManage: (id: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">
          Vehicle maintenance plans and latest dated mileage
        </caption>
        <thead className="border-b border-warm-border bg-muted-bg">
          <tr>
            <th scope="col" className={cn(TH, PLATE_COL)}>
              Vehicle
            </th>
            <th scope="col" className={cn(TH, MILEAGE_COL)}>
              Latest mileage
            </th>
            {MAINTENANCE_CATEGORIES.map((category) => (
              <th
                key={category}
                scope="col"
                className={cn(TH, "w-28")}
                title={CATEGORY_LABELS[category]}
              >
                {CATEGORY_COLUMN_LABELS[category]}
              </th>
            ))}
            <th scope="col" className={cn(TH, ACTIONS_COL)}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-warm-border">
          {vehicles.map((vehicle) => (
            <MaintenanceRow
              key={vehicle.id}
              vehicle={vehicle}
              onManage={onManage}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
