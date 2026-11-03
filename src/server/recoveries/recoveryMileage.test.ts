import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: { NVarChar: (n: number) => `NVarChar(${n})`, Int: 'Int' } }));

import { recoveryMileageError, writeRecoveryMileage } from './recoveryMileage';
import type { DetailingExecutor } from '@/server/mobile/detailingReportStore';

/** Executor whose single query returns `recordset`; records inputs and SQL. */
function executor(recordset: unknown[] = []) {
  const inputs: Record<string, unknown> = {};
  const queries: string[] = [];
  const db = {
    request: () => {
      const req = {
        input: (name: string, _type: unknown, value: unknown) => { inputs[name] = value; return req; },
        query: async (q: string) => { queries.push(q); return { recordset, rowsAffected: [1] }; },
      };
      return req;
    },
  } as unknown as DetailingExecutor;
  return { db, inputs, queries };
}

describe('recoveryMileageError', () => {
  it('rejects a reading below the vehicle\'s last servicing mileage, quoting the floor', async () => {
    const { db, inputs } = executor([{ last_servicing_mileage: '120000' }]);
    expect(await recoveryMileageError(db, 'job-1', 119999)).toEqual({
      error: 'Current mileage cannot be less than the last servicing mileage (120,000 km)',
      floorKm: 120000,
    });
    expect(inputs.id).toBe('job-1');
  });

  it('accepts a reading at or above the floor', async () => {
    expect(await recoveryMileageError(executor([{ last_servicing_mileage: '120000' }]).db, 'j', 120000)).toBeNull();
    expect(await recoveryMileageError(executor([{ last_servicing_mileage: '120,000 km' }]).db, 'j', 150000)).toBeNull();
  });

  it('has no floor without a readable servicing mileage (no fleet row, blank or #N/A)', async () => {
    for (const rows of [[], [{ last_servicing_mileage: null }], [{ last_servicing_mileage: '' }], [{ last_servicing_mileage: '#N/A' }]]) {
      expect(await recoveryMileageError(executor(rows).db, 'j', 1)).toBeNull();
    }
  });
});

describe('writeRecoveryMileage', () => {
  it('stamps current mileage, time and author, skipping an unchanged value', async () => {
    const { db, inputs, queries } = executor();
    await writeRecoveryMileage(db, 'job-1', 125000, 'Ravi Kumar');
    expect(inputs).toEqual({ id: 'job-1', km: 125000, by: 'Ravi Kumar' });
    expect(queries[0]).toContain('SET current_mileage = @km, current_mileage_at = GETDATE(), current_mileage_by = @by');
    expect(queries[0]).toContain('current_mileage IS NULL OR current_mileage <> @km');
  });

  it('caps the author at the column length', async () => {
    const { db, inputs } = executor();
    await writeRecoveryMileage(db, 'job-1', 1, 'x'.repeat(300));
    expect(String(inputs.by)).toHaveLength(255);
  });
});
