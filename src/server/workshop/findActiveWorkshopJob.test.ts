import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ findFirst: vi.fn() }));
vi.mock('@/server/db', () => ({ db: { workshopJob: { findFirst: m.findFirst } } }));

import { WORKSHOP_TERMINAL_STATUSES, findActiveWorkshopJob } from './findActiveWorkshopJob';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('findActiveWorkshopJob', () => {
  it('looks up the newest non-terminal job for the vehicle regardless of workshop', async () => {
    const job = { id: 'W-1', jobId: 'J-1', status: 'ONGOING', workshopName: 'WS-A' };
    m.findFirst.mockResolvedValueOnce(job);

    await expect(findActiveWorkshopJob('veh-1')).resolves.toEqual(job);
    expect(m.findFirst).toHaveBeenCalledWith({
      where: { vehicleId: 'veh-1', status: { notIn: [...WORKSHOP_TERMINAL_STATUSES] } },
      orderBy: { checkedInAt: 'desc' },
      select: { id: true, jobId: true, status: true, workshopName: true },
    });
  });

  it('returns null when the vehicle has no active job', async () => {
    m.findFirst.mockResolvedValueOnce(null);
    await expect(findActiveWorkshopJob('veh-2')).resolves.toBeNull();
  });

  it('treats only COMPLETED and CANCELLED as terminal', () => {
    expect([...WORKSHOP_TERMINAL_STATUSES]).toEqual(['COMPLETED', 'CANCELLED']);
  });
});
