"use client";

import {
  CATEGORY_LABELS,
  MAINTENANCE_CATEGORIES,
} from "@/lib/maintenance/types";
import { statusLabel } from "@/lib/status/statusTone";
import SearchInput from "@/components/ui/SearchInput";
import Select from "@/components/ui/Select";
import { STATUS_OPTIONS } from "./presentation";

export interface MaintenanceFilterValues {
  search: string;
  category: string;
  status: string;
  mileageOnly: boolean;
}

const CATEGORY_OPTIONS = [
  { label: "All items", value: "" },
  ...MAINTENANCE_CATEGORIES.map((category) => ({
    label: CATEGORY_LABELS[category],
    value: category,
  })),
];
const DUE_STATUS_OPTIONS = [
  { label: "All statuses", value: "" },
  ...STATUS_OPTIONS.map((status) => ({ label: statusLabel(status), value: status })),
];
const MILEAGE_OPTIONS = [
  { label: "All vehicles", value: "" },
  { label: "Mileage update needed", value: "stale" },
];

/**
 * Filters apply as you type / select — no submit button. A due status
 * belongs to one maintenance item, so the status filter stays disabled
 * until an item is chosen.
 */
export default function MaintenanceFilters({
  values,
  onSearch,
  onClearSearch,
  onCategory,
  onStatus,
  onMileageOnly,
}: {
  values: MaintenanceFilterValues;
  onSearch: (value: string) => void;
  onClearSearch: () => void;
  onCategory: (value: string) => void;
  onStatus: (value: string) => void;
  onMileageOnly: (value: boolean) => void;
}) {
  const noItem = values.category === "";
  return (
    <search data-toolbar className="card grid items-start gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="grid gap-1 text-sm font-medium">
        <span>Vehicle, model or CCE</span>
        <SearchInput
          inputSize="md"
          maxLength={100}
          value={values.search}
          onChange={(event) => onSearch(event.target.value)}
          onClear={onClearSearch}
          placeholder="Plate, model or CCE"
        />
      </label>
      <Select
        facet
        id="maintenance-item"
        label="Maintenance item"
        selectSize="md"
        options={CATEGORY_OPTIONS}
        value={values.category}
        onChange={(event) => onCategory(event.target.value)}
      />
      <div className="grid gap-1">
        <Select
          facet
          id="maintenance-due-status"
          label="Due status"
          selectSize="md"
          options={DUE_STATUS_OPTIONS}
          value={noItem ? "" : values.status}
          disabled={noItem}
          onChange={(event) => onStatus(event.target.value)}
        />
        {noItem && (
          <p className="text-xs text-neutral-500">Choose a maintenance item first.</p>
        )}
      </div>
      <Select
        facet
        id="maintenance-mileage"
        label="Mileage"
        selectSize="md"
        options={MILEAGE_OPTIONS}
        value={values.mileageOnly ? "stale" : ""}
        onChange={(event) => onMileageOnly(event.target.value === "stale")}
      />
    </search>
  );
}
