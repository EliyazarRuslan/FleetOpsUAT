export type Reason =
  | 'RETURN_VEHICLE'
  | 'CLAIM_BILL'
  | 'VOUCHER_SEND'
  | 'QUOTE_CHASE'
  | 'GENERAL';

export type FollowUpStatus = 'OPEN' | 'DONE' | 'CANCELLED';

export interface FollowUp {
  id: string;
  cce_user_id: number;
  cce_full_name: string | null;
  job_id: string | null;
  breakdown_id: string | null;
  customer_code: string | null;
  reason: Reason;
  due_at: string;
  status: FollowUpStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}
