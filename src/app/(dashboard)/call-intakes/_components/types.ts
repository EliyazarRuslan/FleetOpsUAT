export type Channel = 'CALL' | 'SMS' | 'EMAIL' | 'WHATSAPP';
export type Classification = 'RECOVERY' | 'NON_RECOVERY' | 'OPEN_RENTAL' | 'SELF_COLLECT';
export type Urgency = 'URGENT' | 'NON_URGENT' | 'APPOINTMENT';
export type IntakeStatus = 'OPEN' | 'ROUTED' | 'CLOSED';

export interface Intake {
  id: string;
  received_at: string;
  cce_user_id: number | null;
  customer_code: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  vehicle_id: string | null;
  vehicle_number: string | null;
  channel: Channel | null;
  classification: Classification | null;
  urgency: Urgency | null;
  summary: string | null;
  outcome_job_id: string | null;
  outcome_breakdown_id: string | null;
  status: IntakeStatus;
  closed_at: string | null;
}

export const CHANNEL_OPTIONS: { label: string; value: Channel }[] = [
  { label: 'Call', value: 'CALL' },
  { label: 'SMS', value: 'SMS' },
  { label: 'Email', value: 'EMAIL' },
  { label: 'WhatsApp', value: 'WHATSAPP' },
];

export const CLASSIFICATION_OPTIONS: { label: string; value: Classification }[] = [
  { label: 'Recovery / Breakdown', value: 'RECOVERY' },
  { label: 'Non-Recovery', value: 'NON_RECOVERY' },
  { label: 'Open Rental', value: 'OPEN_RENTAL' },
  { label: 'Self-Collect', value: 'SELF_COLLECT' },
];

export const URGENCY_OPTIONS: { label: string; value: Urgency }[] = [
  { label: 'Urgent', value: 'URGENT' },
  { label: 'Non-Urgent', value: 'NON_URGENT' },
  { label: 'Appointment', value: 'APPOINTMENT' },
];

/** Mirrors JOB_TYPES accepted by route-to-downstream for NON_RECOVERY. */
export const NON_RECOVERY_JOB_TYPES = [
  'SERVICING', 'WASH', 'DETAILING', 'LTA_INSPECTION', 'WORKSHOP_SEND',
  'COLLECTION', 'DELIVERY', 'EXCHANGE', 'TEST_DRIVE', 'QC_INSPECTION', 'AD_HOC',
] as const;
