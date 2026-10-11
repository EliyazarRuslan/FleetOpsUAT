import type { ChecklistPhotos } from '@/lib/detailingChecklist';

/** One row of GET /api/recoveries/completed. */
export interface CompletedRecovery {
  id: string;
  detail_id: string | null;
  vehicle_number: string | null;
  vehicle_model: string | null;
  company: string | null;
  /** Customer name (driver) as typed on the job — not a login username. */
  username: string | null;
  contact_number: string | null;
  address: string | null;
  job_pic: string | null;
  /** Completer's full name (email when the user has no name). */
  completed_by: string | null;
  /** SRT/CCR who started the visit — full name (email fallback). */
  attended_by: string | null;
  job_scope: string | null;
  send_to_workshop: string | null;
  remarks: string | null;
  action_taken: string | null;
  replacement_vehicle: string | null;
  replacement_vehicle_model: string | null;
  workshop_scopes: string | null;
  job_time: string | null;
  ret_by: string | null;
  back_to_back: string | null;
  rpl_veh_location: string | null;
  user_email: string | null;
  veh_repl_remarks: string | null;
  /** Parsed server-side from the photo_urls JSON column. */
  photo_urls: string[];
  /** Parsed server-side from the checklist_photos JSON column. */
  checklist_photos: ChecklistPhotos;
  job_date: string | null;
  completed_at: string | null;
  case_summary: string | null;
  case_location: string | null;
  recovery_status: string | null;
}

export interface CompletedRecoveryResponse {
  success: boolean;
  data?: CompletedRecovery[];
  meta?: { total: number; page: number; limit: number; totalPages: number };
  error?: string;
}
