import type { RowAction } from '@/components/ui/table';
import { transitionsFor, type WorkshopJob } from './workshopJobs';

export type JobField = 'ready' | 'next';

/** Row-level callbacks shared by the desktop table, the mobile cards and the job drawer. */
export interface JobRowActions {
  /** Opens the job detail drawer (also what clicking the plate does). */
  onOpen: (job: WorkshopJob) => void;
  /** Narrows the list to this plate (search box), including completed jobs. */
  onSearchVehicle: (vehicleNumber: string) => void;
  onUpdate: (id: string, payload: Record<string, unknown>) => void;
  onQuote: (job: WorkshopJob) => void;
  onHistory: (vehicleNumber: string) => void;
  /** Opens the edit dialog for est. ready / next job (reachable even when the column is hidden). */
  onEditField: (job: WorkshopJob, field: JobField) => void;
  /** Opens the WhatsApp message preview; sending happens only after the user confirms there. */
  onCustomerUpdate: (job: WorkshopJob) => void;
}

/** Status changes for this job as menu items ("Start repair", "Mark complete"…). */
export function transitionActions(job: WorkshopJob, onUpdate: JobRowActions['onUpdate']): RowAction[] {
  const plate = job.vehicle.vehicleNumber;
  return transitionsFor(job).map((t) => ({
    label: t.label,
    ariaLabel: `${t.label} for ${plate}`,
    onClick: () => onUpdate(job.id, { status: t.value }),
  }));
}

/**
 * One visible action ("Send update" — preview, then WhatsApp the customer) plus
 * a "⋮" menu, every item a verb: open details, status changes, quotations,
 * history, show the plate's jobs, and the two field edits.
 */
export function buildRowActions(job: WorkshopJob, actions: JobRowActions): { primary: RowAction; items: RowAction[] } {
  const plate = job.vehicle.vehicleNumber;
  const transitions = transitionActions(job, actions.onUpdate);
  return {
    primary: {
      label: 'Send update',
      ariaLabel: `Send WhatsApp customer update for ${plate}`,
      onClick: () => actions.onCustomerUpdate(job),
    },
    items: [
      { label: 'Open job details', ariaLabel: `Open job details for ${plate}`, onClick: () => actions.onOpen(job) },
      ...transitions.map((t, i) => (i === 0 ? { ...t, separated: true } : t)),
      { label: 'View quotations', ariaLabel: `View quotations for ${plate}`, onClick: () => actions.onQuote(job), separated: true },
      { label: 'View workshop history', ariaLabel: `Workshop history for ${plate}`, onClick: () => actions.onHistory(plate) },
      { label: `Show all jobs for ${plate}`, onClick: () => actions.onSearchVehicle(plate) },
      { label: 'Edit est. ready date', ariaLabel: `Edit est. ready date for ${plate}`, onClick: () => actions.onEditField(job, 'ready'), separated: true },
      { label: 'Edit next job', ariaLabel: `Edit next job for ${plate}`, onClick: () => actions.onEditField(job, 'next') },
    ],
  };
}
