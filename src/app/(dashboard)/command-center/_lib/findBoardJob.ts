import type { DetailingJob, DetailingResponse } from './types';

/** The full board row for a job id — any lane, or the returned list. */
export function findBoardJob(detail: DetailingResponse['data'] | undefined, id: string): DetailingJob | null {
  if (!detail) return null;
  const lanes = [...Object.values(detail.slots), detail.returned ?? []];
  for (const lane of lanes) {
    const hit = lane.find((j) => j.id === id);
    if (hit) return hit;
  }
  return null;
}
