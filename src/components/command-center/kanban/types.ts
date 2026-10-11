export interface KanbanJob {
  id: string;
  vehicleNumber: string | null;
  company: string | null;
  jobScope: string | null;
  jobPic: string | null;
  status: string;
  taskStatus?: string | null;
  replacementVehicle?: string | null;
}

export interface KanbanColumn {
  key: string;
  label: string;
  tone: 'slot' | 'waitlist' | 'breakdown' | 'neutral';
  /** Drop-target identifier sent to onMove when a card is dropped here. */
  dropKey?: string;
  /** Set false to disable drag/drop on this column entirely. */
  draggable?: boolean;
  maxSlots?: number;
  jobs: KanbanJob[];
}

export const DRAG_MIME = 'application/x-detailing-id';
export const SOURCE_MIME = 'text/x-source-key';
