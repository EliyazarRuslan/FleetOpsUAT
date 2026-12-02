import { describe, expect, it } from 'vitest';
import { jobMatchesNeedsYou, withBackToBackFlags } from './needsYou';

const job = (over: Record<string, unknown> = {}) => ({
  id: 'job-r', jobPic: 'Mei', replacementVehicle: 'SKA1', jobScope: 'Servicing', status: 'READY_RETURN', ...over,
});

describe('Back-To-Back Needs-you filter', () => {
  it('matches only marked jobs, whatever their status', () => {
    expect(jobMatchesNeedsYou(job({ backToBackOpen: true }), '0930', 'back-to-back')).toBe(true);
    expect(jobMatchesNeedsYou(job({ backToBackOpen: true, status: 'COMPLETED' }), '0930', 'back-to-back')).toBe(true);
    expect(jobMatchesNeedsYou(job(), '0930', 'back-to-back')).toBe(false);
  });

  it('marks the source and B jobs; keeps the same array when nothing matches', () => {
    const jobs = [job(), job({ id: 'job-x' })];
    expect(withBackToBackFlags(jobs, new Set())).toBe(jobs);
    expect(withBackToBackFlags(jobs, new Set(['nope']))).toBe(jobs);
    const marked = withBackToBackFlags(jobs, new Set(['job-r']));
    expect(marked.map((j) => j.backToBackOpen)).toEqual([true, undefined]);
    expect(jobs[0]).not.toHaveProperty('backToBackOpen');
  });
});
