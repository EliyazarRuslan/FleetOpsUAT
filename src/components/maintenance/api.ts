import type { MaintenanceList } from "@/lib/maintenance/types";

export async function getMaintenanceData<T>(
  url: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, { signal });
  const result = await response.json();
  if (!response.ok || !result.success)
    throw new Error(result.error || "Unable to load maintenance information.");
  return result.data as T;
}

export interface MaintenanceListFilters {
  q: string;
  category: string;
  status: string;
  page: number;
}

/** GET /api/maintenance — same params as before; the server pages by 50. */
export async function getMaintenanceList(
  filters: MaintenanceListFilters,
  signal?: AbortSignal,
): Promise<MaintenanceList> {
  const params = new URLSearchParams({
    q: filters.q,
    page: String(filters.page),
  });
  if (filters.category) params.set("category", filters.category);
  if (filters.status) params.set("status", filters.status);
  const response = await fetch(`/api/maintenance?${params}`, { signal });
  const result = await response.json();
  if (!response.ok || !result.success)
    throw new Error(result.error || "Unable to load maintenance information.");
  return { data: result.data, meta: result.meta };
}
