"use client";

import {
  CATEGORY_LABELS,
  MAINTENANCE_CATEGORIES,
} from "@/lib/maintenance/types";
import { statusLabel } from "@/lib/status/statusTone";
import SearchInput from "@/components/ui/SearchInput";
import { inputClass } from "./formFields";
import { STATUS_OPTIONS } from "./presentation";

export interface MaintenanceFilterValues {
  search: string;
  category: string;
  status: string;
  mileageOnly: boolean;
}

/** Filters apply as you type / select — no submit button. */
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
  return (
    <search
      className="card grid items-end gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4"
    >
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
      <label className="grid gap-1 text-sm font-medium">
        <span>Maintenance item</span>
        <select
          value={values.category}
          onChange={(event) => onCategory(event.target.value)}
          className={inputClass}
        >
          <option value="">All items</option>
          {MAINTENANCE_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm font-medium">
        <span>Due status</span>
        <select
          value={values.status}
          onChange={(event) => onStatus(event.target.value)}
          className={inputClass}
        >
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {statusLabel(status)}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm font-medium">
        <span>Mileage</span>
        <select
          value={values.mileageOnly ? "stale" : ""}
          onChange={(event) => onMileageOnly(event.target.value === "stale")}
          className={inputClass}
        >
          <option value="">All vehicles</option>
          <option value="stale">Mileage update needed</option>
        </select>
      </label>
    </search>
  );
}
