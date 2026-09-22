import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { requestBackgroundSync } = vi.hoisted(() => ({ requestBackgroundSync: vi.fn().mockResolvedValue(true) }));
vi.mock('./backgroundSync', () => ({ requestBackgroundSync }));

import { enqueue } from './queue';

afterEach(() => {
  vi.clearAllMocks();
});

describe('enqueue', () => {
  it('asks the worker to replay the queue via Background Sync after a successful put', async () => {
    await enqueue({
      id: 'x1',
      url: '/api/mobile/things/x1',
      method: 'POST',
      body: { hello: 'x1' },
      kind: 'thing',
      createdAt: Date.now(),
    });
    expect(requestBackgroundSync).toHaveBeenCalledTimes(1);
  });
});

// Unit fixtures run as one authenticated owner; real session isolation is covered by the audit regressions.
vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));
