import { describe, expect, it } from 'vitest';
import { completedJobFields } from './completedFields';
import type { CompletedRecovery } from './types';

const row = {
  id: 'j1', detail_id: 'CRBD00012-01', vehicle_number: 'SBA1234A', vehicle_model: 'Hiace', company: 'Acme',
  username: 'Tan', contact_number: '9123', address: null, case_location: 'Jurong', job_pic: 'Ali',
  completed_by: null, attended_by: 'Ali Bin Abu', job_scope: 'Jump start', send_to_workshop: null, remarks: null,
  action_taken: 'Replaced battery', replacement_vehicle: 'SBB1A', replacement_vehicle_model: 'Corolla',
  workshop_scopes: null, job_time: '09:30', ret_by: null, back_to_back: null, rpl_veh_location: null,
  user_email: null, veh_repl_remarks: null, photo_urls: [], checklist_photos: {}, job_date: '2026-10-01',
  completed_at: '2026-10-01T03:00:00Z', case_summary: 'Flat battery', case_location_extra: undefined,
  recovery_status: 'RECOVERED',
} as unknown as CompletedRecovery;

const byKey = (key: string) => completedJobFields(row).find((f) => f.key === key);

describe('completedJobFields', () => {
  it('falls back to the case location when the job has no address', () => {
    expect(byKey('address')?.value).toBe('Jurong');
  });
  it('names the crew with the SRT term and spells codes out', () => {
    expect(byKey('attendedBy')?.label).toBe('Attended by (SRT)');
    expect(byKey('recoveryStatus')?.value).toBe('Recovered');
  });
  it('joins the replacement plate and model', () => {
    expect(byKey('replacement')?.value).toBe('SBB1A (Corolla)');
  });
  it('keeps the detail number as the job reference', () => {
    expect(byKey('detailId')?.label).toBe('Job ref');
  });
});
