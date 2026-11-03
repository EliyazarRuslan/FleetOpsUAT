import { describe, expect, it } from 'vitest';
import { jobExpandFields } from './jobExpandFields';

const base = { id: 'j1', vehicleNumber: 'SBA1A', vehicleModel: null, company: null, jobScope: null, jobPic: null, status: 'PENDING', replacementVehicle: null };

describe('jobExpandFields', () => {
  it('drops empty and blank values', () => {
    const fields = jobExpandFields({ ...base, company: 'Acme', jobPic: '  ', remarks: '' });
    expect(fields.map((f) => f.label)).toEqual(['Company']);
  });

  it('keeps grid order and marks long text full width', () => {
    const fields = jobExpandFields({ ...base, jobScope: 'Polish', company: 'Acme', contactNumber: '9123', remarks: 'Call first' });
    expect(fields).toEqual([
      { label: 'Company', value: 'Acme' },
      { label: 'Customer contact', value: '9123', mono: true },
      { label: 'Job scope', value: 'Polish', wide: true },
      { label: 'Remarks', value: 'Call first', wide: true },
    ]);
  });

  it('shows the runner task as words, not a second status', () => {
    expect(jobExpandFields({ ...base, taskStatus: 'DONE' })).toEqual([{ label: 'Task', value: 'Done' }]);
    expect(jobExpandFields({ ...base, taskStatus: 'TODO' })).toEqual([{ label: 'Task', value: 'To do' }]);
  });
});
