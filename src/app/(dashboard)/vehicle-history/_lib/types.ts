/**
 * Vehicle History — client-side mirror of the server contract.
 *
 * Duplicated here on purpose: the route handlers under
 * `src/app/api/vehicle-history/**` own the authoritative shapes, and this page
 * is the only consumer. Keep the two in sync when the contract moves.
 */

export type VehicleEventType =
  | 'job'
  | 'breakdown'
  | 'workshop'
  | 'accident'
  | 'rental'
  | 'replacement'
  | 'wash'
  | 'inspection'
  | 'lta'
  | 'edit'
  | 'condition';

export interface VehicleTimelineEvent {
  id: string;
  /** ISO timestamp. The timeline is ordered newest first on this field. */
  at: string;
  type: VehicleEventType;
  title: string;
  actor?: string;
  detail?: string;
  /** Deep link into the module that owns the event. */
  link?: string;
  photos?: string[];
  meta?: Record<string, string>;
  /** Edit events: each changed field, before → after (null = blank). */
  changes?: VehicleFieldChange[];
}

export interface VehicleFieldChange {
  field: string;
  from: string | null;
  to: string | null;
}

export interface VehicleIdentity {
  vehicleNumber: string;
  model: string | null;
  company: string | null;
  cceOwner: string | null;
  status: string | null;
}

export interface VehicleHistorySummary {
  failedSources?: VehicleEventType[];
  /** null when the plate isn't in either vehicle master. */
  vehicle: VehicleIdentity | null;
  counts: Record<VehicleEventType, number>;
  firstEventAt: string | null;
  totalEvents: number;
  /** Accident management block — absent while that feature is off. */
  accidents?: VehicleAccidentSummary;
}

export interface VehicleAccidentSummary {
  incidents12m: number;
  incidentsAll: number;
  legacyCases: number;
  downtimeDays: number;
  /** SGD dollars. */
  repairCost: number;
  worstSeverity: 'MINOR' | 'MAJOR' | null;
}

export interface VehicleHistoryPage {
  failedSources?: VehicleEventType[];
  events: VehicleTimelineEvent[];
  /** Exclusive cursor for the next (older) chunk; null at the beginning of history. */
  nextBefore: string | null;
}

export interface VehicleSuggestion {
  vehicleNumber: string;
  model: string | null;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: string;
}
