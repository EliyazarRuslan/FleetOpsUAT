import type { ChauffeurJob, ChauffeurJobStatus } from '@/lib/chauffeurJobs';
import { fetchCheckedJson } from './limoFetch';

export const CHAUFFEUR_STATUS_LABEL: Record<ChauffeurJobStatus, string> = { UNASSIGNED: 'Unassigned', ASSIGNED: 'Assigned', COMPLETED: 'Completed' };

/** Every chauffeur job — shared by the list and the page's header search (same query key, one fetch). */
export async function fetchChauffeurJobs(): Promise<{ data: ChauffeurJob[] }> {
  const data = await fetchCheckedJson<{ success?: boolean; error?: string; data: ChauffeurJob[] }>('/api/chauffeur-jobs', 'Request failed');
  if (data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}
