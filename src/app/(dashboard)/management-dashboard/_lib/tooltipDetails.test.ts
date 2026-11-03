import { describe, expect, it } from 'vitest';
import { completionDetails, createdDetails, manpowerDetails, outcomeDetails } from './tooltipDetails';

const bucket = { created: 1200, completed: 900, cancelled: 50, failed: 10, open: 240 };

describe('tooltip details', () => {
  it('outcome rates carry the counts behind every rate', () => {
    expect(outcomeDetails(bucket)).toEqual([
      { label: 'Created', value: '1,200' },
      { label: 'Completed', value: '900' },
      { label: 'Cancelled', value: '50' },
      { label: 'Failed', value: '10' },
      { label: 'Still open', value: '240' },
    ]);
  });

  it('jobs created adds what happened to them', () => {
    expect(createdDetails(bucket).map((d) => d.label)).toEqual(['Completed', 'Cancelled', 'Still open']);
  });

  it('manpower adds the jobs raised', () => {
    expect(manpowerDetails({ jobs: 37 })).toEqual([{ label: 'Jobs raised', value: '37' }]);
  });

  it('crew completion adds completed of handled', () => {
    expect(completionDetails({ completed: 8, assigned: 10 })).toEqual([
      { label: 'Completed', value: '8' },
      { label: 'Handled', value: '10' },
    ]);
  });

  it('reads missing values as 0', () => {
    expect(manpowerDetails({})).toEqual([{ label: 'Jobs raised', value: '0' }]);
  });
});
