import type { RowAction } from '@/components/ui/table';
import { transitionsFor, type WorkshopJob } from './workshopJobs';

export type JobField = 'ready' | 'next';

/** Row-level callbacks shared by the desktop table and the mobile cards. */
export interface JobRowActions {
  onSearchVehicle: (vehicleNumber: string) => void;
  onUpdate: (id: string, payload: Record<string, unknown>) => void;
  onQuote: (job: WorkshopJob) => void;
  onHistory: (vehicleNumber: string) => void;
  /** Opens the edit dialog for est. ready / next job (reachable even when the column is hidden). */
  onEditField: (job: WorkshopJob, field: JobField) => void;
  /** Opens the WhatsApp message preview; sending happens only after the user confirms there. */
  onCustomerUpdate: (job: WorkshopJob) => void;
}

/**
 * One visible action ("Update" — preview, then WhatsApp the customer) plus a "⋮" menu with
 * the status transitions, quotations, history and field edits.
 */
export function buildRowActions(job: WorkshopJob, actions: JobRowActions): { primary: RowAction; items: RowAction[] } {
  const plate = job.vehicle.vehicleNumber;
  const transitions: RowAction[] = transitionsFor(job).map((t) => ({
    label: t.label,
    ariaLabel: `${t.label} for ${plate}`,
    onClick: () => actions.onUpdate(job.id, { status: t.value }),
  }));
  return {
    primary: {
      label: 'Update',
      ariaLabel: `Send WhatsApp customer update for ${plate}`,
      onClick: () => actions.onCustomerUpdate(job),
    },
    items: [
      ...transitions,
      { label: 'Quote', ariaLabel: `View quotations for ${plate}`, onClick: () => actions.onQuote(job), separated: transitions.length > 0 },
      { label: 'History', ariaLabel: `Workshop history for ${plate}`, onClick: () => actions.onHistory(plate) },
      { label: 'Edit est. ready date', onClick: () => actions.onEditField(job, 'ready'), separated: true },
      { label: 'Edit next job', onClick: () => actions.onEditField(job, 'next') },
    ],
  };
}
