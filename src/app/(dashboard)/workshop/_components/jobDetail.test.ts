import { describe, expect, it } from 'vitest';
import { jobPlanPayload, jobPlanValues } from './jobDetail';

describe('jobPlanValues', () => {
  it('turns the stored plan into edit values', () => {
    expect(jobPlanValues({ estimatedReadyAt: '2026-10-15T12:00:00.000Z', nextWorkshopJob: null })).toEqual({ estimatedReadyAt: '2026-10-15', nextWorkshopJob: '' });
  });
});

describe('jobPlanPayload', () => {
  it('sends only the changed fields, cleared ones as null', () => {
    expect(jobPlanPayload({ estimatedReadyAt: '2026-10-20' })).toEqual({ estimatedReadyAt: '2026-10-20T12:00:00.000Z' });
    expect(jobPlanPayload({ nextWorkshopJob: '' })).toEqual({ nextWorkshopJob: null });
    expect(jobPlanPayload({ estimatedReadyAt: '', nextWorkshopJob: 'Tyres' })).toEqual({ estimatedReadyAt: null, nextWorkshopJob: 'Tyres' });
  });
});
