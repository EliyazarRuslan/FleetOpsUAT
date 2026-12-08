import { describe, expect, it } from 'vitest';
import type { JobDraftRow } from '@/lib/aiJobs/draftRules';
import { draftFormValues, draftPayload } from './draftPayload';

const row: JobDraftRow = {
  key: 'r0',
  vehicleNumber: 'SNR995T',
  date: '2026-12-09',
  timeSlot: '0930',
  jobTime: '09:00',
  workshop: '',
  scope: 'Servicing',
  replacementDecision: 'NEEDED',
  replacementVehicleModel: 'Corolla',
  rplVehLocation: 'HQ',
  username: 'Tan',
  userEmail: 'tan@example.com',
  remarks: 'call first',
  vehicleModel: 'Toyota Corolla',
  company: 'ACME PTE LTD',
  jobPic: '',
  earlyJob: true,
  status: 'ready',
  missing: [],
  notes: [],
};

describe('draftFormValues', () => {
  it('maps a draft row onto the New Job form keys', () => {
    expect(draftFormValues(row)).toEqual({
      form: {
        vehicleNumber: 'SNR995T',
        vehicleModel: 'Toyota Corolla',
        company: 'ACME PTE LTD',
        jobPic: '',
        date: '2026-12-09',
        timeSlot: '0930',
        jobTime: '09:00',
        replacementDecision: 'NEEDED',
        replacementVehicleModel: 'Corolla',
        rplVehLocation: 'HQ',
        username: 'Tan',
        userEmail: 'tan@example.com',
        remarks: 'call first',
        status: 'PENDING',
      },
      pairs: [{ workshop: '', scope: 'Servicing' }],
    });
  });
});

describe('draftPayload', () => {
  it('builds the same POST body the form sends', () => {
    const p = draftPayload(row);
    expect(JSON.parse(p.workshopScopes as string)).toEqual([{ workshop: '', scope: 'Servicing' }]);
    expect(p).toMatchObject({
      vehicleNumber: 'SNR995T',
      date: '2026-12-09',
      timeSlot: '0930',
      jobTime: '09:00',
      jobScope: 'Servicing',
      sendToWorkshop: '',
      replacementDecision: 'NEEDED',
      status: 'PENDING',
    });
  });

  it('leaves Job PIC out when blank so the server uses the creator', () => {
    expect(draftPayload(row)).not.toHaveProperty('jobPic');
    expect(draftPayload({ ...row, jobPic: 'Mary Tan' })).toHaveProperty('jobPic', 'Mary Tan');
  });

  it('mirrors a named workshop into Send to Workshop', () => {
    expect(draftPayload({ ...row, workshop: 'Ang Mo Kio' })).toHaveProperty('sendToWorkshop', 'Ang Mo Kio');
  });
});
