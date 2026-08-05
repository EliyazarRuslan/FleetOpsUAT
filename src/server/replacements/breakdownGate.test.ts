import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  getReadPool: vi.fn(),
  query: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { NVarChar: () => 'NVarChar' },
}));

import { breakdownCaseAwaitsReplacement } from './breakdownGate';

function poolReturning(recordset: unknown[]) {
  return {
    request: () => ({
      input: vi.fn().mockReturnThis(),
      query: m.query.mockResolvedValue({ recordset }),
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('breakdownCaseAwaitsReplacement', () => {
  it('blocks when the source job is NEEDED with no plate', async () => {
    m.getReadPool.mockResolvedValue(
      poolReturning([{ replacement_decision: 'NEEDED', replacement_vehicle: null }]),
    );
    await expect(breakdownCaseAwaitsReplacement('bc1')).resolves.toBe(true);
  });

  it('allows once the replacement plate is assigned', async () => {
    m.getReadPool.mockResolvedValue(
      poolReturning([{ replacement_decision: 'NEEDED', replacement_vehicle: 'SLK1105A' }]),
    );
    await expect(breakdownCaseAwaitsReplacement('bc1')).resolves.toBe(false);
  });

  it('allows when the decision is NONE', async () => {
    m.getReadPool.mockResolvedValue(
      poolReturning([{ replacement_decision: 'NONE', replacement_vehicle: null }]),
    );
    await expect(breakdownCaseAwaitsReplacement('bc1')).resolves.toBe(false);
  });

  it('allows a case with no source detailing job (NULL join)', async () => {
    m.getReadPool.mockResolvedValue(
      poolReturning([{ replacement_decision: null, replacement_vehicle: null }]),
    );
    await expect(breakdownCaseAwaitsReplacement('bc1')).resolves.toBe(false);
  });

  it('allows when the case row does not exist', async () => {
    m.getReadPool.mockResolvedValue(poolReturning([]));
    await expect(breakdownCaseAwaitsReplacement('missing')).resolves.toBe(false);
  });
});
