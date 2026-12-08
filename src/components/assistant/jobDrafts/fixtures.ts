import type { JobDraftRow } from '@/lib/aiJobs/draftRules';

/** Test fixture: one draft row with overrides. */
export function draftRow(over: Partial<JobDraftRow> = {}): JobDraftRow {
  return {
    key: 'r0',
    vehicleNumber: 'SNR995T',
    date: '2026-12-09',
    timeSlot: '0930',
    jobTime: '',
    workshop: '',
    scope: 'Servicing',
    replacementDecision: 'NONE',
    replacementVehicleModel: '',
    rplVehLocation: '',
    username: '',
    userEmail: '',
    remarks: '',
    vehicleModel: 'Toyota Corolla',
    company: 'ACME PTE LTD',
    jobPic: '',
    earlyJob: false,
    status: 'ready',
    missing: [],
    notes: [],
    ...over,
  };
}
