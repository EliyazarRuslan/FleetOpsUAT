import { describe, expect, it } from 'vitest';
import { findBoardJob } from './findBoardJob';

type Detail = Parameters<typeof findBoardJob>[0];
const job = (id: string) => ({ id }) as never;

describe('findBoardJob', () => {
  it('finds a job in any lane or the returned list', () => {
    const detail = { slots: { AM: [job('a')], BREAKDOWN: [job('b')] }, returned: [job('c')] } as unknown as Detail;
    expect(findBoardJob(detail, 'b')?.id).toBe('b');
    expect(findBoardJob(detail, 'c')?.id).toBe('c');
  });
  it('returns null when missing or before the first fetch', () => {
    expect(findBoardJob(undefined, 'a')).toBeNull();
    expect(findBoardJob({ slots: {} } as unknown as Detail, 'a')).toBeNull();
  });
});
