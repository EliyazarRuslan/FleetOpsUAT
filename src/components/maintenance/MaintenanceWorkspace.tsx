"use client";

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CATEGORY_LABELS,
  MAINTENANCE_CATEGORIES,
  type MaintenanceList,
  type MaintenanceStatus,
} from "@/lib/maintenance/types";
import MaintenanceVehicleDetail from "./MaintenanceVehicleDetail";
import { buttonClass, inputClass } from "./formFields";
import { DueBadge } from "./PlanCard";
import { STATUS_LABELS, displayDate, displayKm } from "./presentation";

export default function MaintenanceWorkspace() {
  const [filters, setFilters] = useState({
    q: "",
    category: "",
    status: "",
    page: 1,
  });
  const [selected, setSelected] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["maintenance", "list", filters],
    enabled: selected === null,
    queryFn: async ({ signal }): Promise<MaintenanceList> => {
      const params = new URLSearchParams({
        q: filters.q,
        page: String(filters.page),
      });
      if (filters.category) params.set("category", filters.category);
      if (filters.status) params.set("status", filters.status);
      const response = await fetch(`/api/maintenance?${params}`, { signal });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(
          result.error || "Unable to load maintenance information.",
        );
      return { data: result.data, meta: result.meta };
    },
  });
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setFilters({
      q: String(form.get("q") ?? "").trim(),
      category: String(form.get("category") ?? ""),
      status: String(form.get("status") ?? ""),
      page: 1,
    });
  }
  const results = query.data;
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-5 p-4 sm:p-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-eyebrow text-primary-accessible">
          Fleet care
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-ink">
          Preventive Maintenance
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          Routine servicing, tyres, brakes and batteries. Due by date or
          mileage, whichever comes first.
        </p>
      </header>
      {selected ? (
        <MaintenanceVehicleDetail
          vehicleId={selected}
          onBack={() => setSelected(null)}
        />
      ) : (
        <>
          <form
            onSubmit={applyFilters}
            className="card grid items-end gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4"
          >
            <label className="grid gap-1 text-sm font-medium">
              <span>Vehicle, model or CCE</span>
              <input
                type="search"
                name="q"
                maxLength={100}
                defaultValue={filters.q}
                className={inputClass}
                placeholder="Search vehicles"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              <span>Maintenance item</span>
              <select
                name="category"
                defaultValue={filters.category}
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
                name="status"
                defaultValue={filters.status}
                className={inputClass}
              >
                <option value="">All statuses</option>
                {Object.entries(STATUS_LABELS).map(([status, label]) => (
                  <option key={status} value={status}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={`${buttonClass} bg-primary`}>
              Apply filters
            </button>
          </form>
          {query.isPending && (
            <p role="status" className="card p-5">
              Loading vehicles…
            </p>
          )}
          {query.error && (
            <div role="alert" className="card p-5">
              <p className="text-[var(--status-danger-fg)]">{query.error.message}</p>
              <button
                type="button"
                className={`${buttonClass} mt-3`}
                onClick={() => {
                  void query.refetch();
                }}
              >
                Retry
              </button>
            </div>
          )}
          {!query.error && results && (
            <section className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-warm-border p-5">
                <h2 className="font-semibold">
                  {results.meta.total.toLocaleString()} vehicles
                </h2>
                <p className="text-xs text-neutral-500">
                  Readings older than 30 days are flagged for an update.
                </p>
              </div>
              {results.data.length === 0 ? (
                <p className="p-8 text-center text-sm text-neutral-500">
                  No vehicles match these filters.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">
                      Vehicle maintenance plans and latest dated mileage
                    </caption>
                    <thead className="bg-muted-bg text-xs text-neutral-600">
                      <tr>
                        <th scope="col" className="p-4">
                          Vehicle
                        </th>
                        <th scope="col" className="p-4">
                          Latest mileage
                        </th>
                        <th scope="col" className="p-4">
                          Maintenance status
                        </th>
                        <th scope="col" className="p-4">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-warm-border">
                      {results.data.map((vehicle) => (
                        <tr key={vehicle.id}>
                          <th scope="row" className="p-4 font-normal">
                            <p className="font-semibold">
                              {vehicle.vehicleNumber}
                            </p>
                            <p className="text-xs text-neutral-500">
                              {vehicle.model}
                            </p>
                            <p className="text-xs text-neutral-500">
                              CCE: {vehicle.cceOwner || "Unassigned"}
                            </p>
                          </th>
                          <td className="p-4">
                            <p>
                              {vehicle.mileage
                                ? displayKm(vehicle.mileage.km)
                                : "No dated reading"}
                            </p>
                            {vehicle.mileage && (
                              <p className="text-xs text-neutral-500">
                                {displayDate(vehicle.mileage.date)}
                              </p>
                            )}
                            {vehicle.plans.some(
                              (plan) => plan.assessment.mileageNeedsUpdate,
                            ) && (
                              <p className="mt-1 text-xs font-medium text-[var(--status-warning-fg)]">
                                Mileage update needed
                              </p>
                            )}
                          </td>
                          <td className="p-4">
                            <ul className="grid gap-2 sm:grid-cols-2">
                              {vehicle.plans.map((plan) =>
                                !filters.category ||
                                plan.category === filters.category ? (
                                  <li
                                    key={plan.category}
                                    className="flex flex-wrap items-center gap-2"
                                  >
                                    <span className="text-xs">
                                      {CATEGORY_LABELS[plan.category]}
                                    </span>
                                    <DueBadge
                                      status={
                                        plan.assessment
                                          .status as MaintenanceStatus
                                      }
                                    />
                                  </li>
                                ) : null,
                              )}
                            </ul>
                          </td>
                          <td className="p-4">
                            <button
                              type="button"
                              className={buttonClass}
                              onClick={() => setSelected(vehicle.id)}
                              aria-label={`Manage ${vehicle.vehicleNumber}`}
                            >
                              Manage
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex items-center justify-between gap-3 border-t border-warm-border p-4">
                <button
                  type="button"
                  className={buttonClass}
                  disabled={filters.page <= 1 || query.isFetching}
                  onClick={() =>
                    setFilters((current) => ({
                      ...current,
                      page: current.page - 1,
                    }))
                  }
                >
                  Previous
                </button>
                <span className="text-sm">
                  Page {results.meta.page} of{" "}
                  {Math.max(
                    1,
                    Math.ceil(results.meta.total / results.meta.pageSize),
                  )}
                </span>
                <button
                  type="button"
                  className={buttonClass}
                  disabled={
                    filters.page * results.meta.pageSize >=
                      results.meta.total || query.isFetching
                  }
                  onClick={() =>
                    setFilters((current) => ({
                      ...current,
                      page: current.page + 1,
                    }))
                  }
                >
                  Next
                </button>
              </div>
            </section>
          )}
          <p className="text-xs text-neutral-500">
            Plans start unconfigured unless an existing servicing baseline is
            available. Confirm intervals against GBCR policy before enabling a
            plan.
          </p>
        </>
      )}
    </div>
  );
}
