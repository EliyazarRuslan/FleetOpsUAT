import { beforeEach, describe, expect, it, vi } from 'vitest';

const submitOrQueueMock = vi.fn();
vi.mock('./submitOrQueue', () => ({ submitOrQueue: (...a: unknown[]) => submitOrQueueMock(...a) }));

import { submitCustomerReadingOrQueue, submitReplacementReadingOrQueue } from './vehicleReading';

const READING = { odometer: 5012, energy: 'EV' as const, batteryPct: 90, fuelEighths: null, photoTakenAt: null, clientReadingId: 'rd_1' };

beforeEach(() => submitOrQueueMock.mockReset());

describe('submitReplacementReadingOrQueue', () => {
  it('posts the check with a stable per-job, per-checkpoint queue id', async () => {
    submitOrQueueMock.mockResolvedValue({ status: 'sent', data: {} });
    expect(await submitReplacementReadingOrQueue('J9', 'HANDOVER', READING)).toBe('sent');
    expect(submitOrQueueMock.mock.calls[0][0]).toMatchObject({
      id: 'unowned:J9:reading:HANDOVER',
      url: '/api/mobile/assignments/J9/vehicle-reading',
      body: { role: 'REPLACEMENT', checkpoint: 'HANDOVER', reading: READING },
      kind: 'vehicle-reading',
    });
  });

  it('reports queued when parked for replay', async () => {
    submitOrQueueMock.mockResolvedValue({ status: 'queued' });
    expect(await submitReplacementReadingOrQueue('J9', 'RETURN', READING)).toBe('queued');
  });
});

describe('submitCustomerReadingOrQueue', () => {
  it('posts the customer COLLECTED check under its own queue id', async () => {
    submitOrQueueMock.mockResolvedValue({ status: 'sent', data: {} });
    expect(await submitCustomerReadingOrQueue('J9', 'COLLECTED', READING, 2)).toBe('sent');
    expect(submitOrQueueMock.mock.calls[0][0]).toMatchObject({
      id: 'unowned:J9:reading:USER:COLLECTED:2',
      body: { role: 'USER', checkpoint: 'COLLECTED', visitSeq: 2, reading: READING },
      kind: 'vehicle-reading',
    });
  });

  it('posts the customer RETURN check under a queue id of its own, so it never replaces a queued COLLECTED', async () => {
    submitOrQueueMock.mockResolvedValue({ status: 'queued' });
    expect(await submitCustomerReadingOrQueue('J9', 'RETURN', READING, 3)).toBe('queued');
    expect(submitOrQueueMock.mock.calls[0][0]).toMatchObject({
      id: 'unowned:J9:reading:USER:RETURN:3',
      body: { role: 'USER', checkpoint: 'RETURN', visitSeq: 3, reading: READING },
      kind: 'vehicle-reading',
    });
  });
});
