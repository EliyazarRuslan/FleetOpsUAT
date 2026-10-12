import type { CaseValues } from '@/components/ui/case/caseEdit';
import { toDateInput, toReadyIso } from './readyDate';
import type { WorkshopJob } from './workshopJobs';

/** Edit values for the drawer's "Plan" section ('' = not set). */
export function jobPlanValues(job: Pick<WorkshopJob, 'estimatedReadyAt' | 'nextWorkshopJob'>): CaseValues {
  return { estimatedReadyAt: toDateInput(job.estimatedReadyAt), nextWorkshopJob: job.nextWorkshopJob ?? '' };
}

/** PATCH /api/workshop body for the changed plan fields. */
export function jobPlanPayload(changes: CaseValues): Record<string, unknown> {
  return {
    ...('estimatedReadyAt' in changes ? { estimatedReadyAt: toReadyIso(changes.estimatedReadyAt) } : {}),
    ...('nextWorkshopJob' in changes ? { nextWorkshopJob: changes.nextWorkshopJob.trim() || null } : {}),
  };
}
