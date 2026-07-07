export interface Voucher {
  id: string;
  voucher_ref: string;
  type: 'RECOVERY' | 'EXCHANGE';
  status: 'ISSUED' | 'SENT' | 'REDEEMED' | 'VOID';
  breakdown_id: string | null;
  job_id: string | null;
  customer_code: string | null;
  customer_name: string | null;
  vehicle_id: string | null;
  vehicle_number: string | null;
  amount: number | null;
  valid_until: string | null;
  issued_by_user_id: number | null;
  issued_by_full_name: string | null;
  issued_at: string;
  notes: string | null;
}
