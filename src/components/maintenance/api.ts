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
