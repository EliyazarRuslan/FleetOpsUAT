import { describe, expect, it, vi } from 'vitest';
import { sql } from '@/lib/db';
import { createDetailingReport, findDetailingReport, completeDetailingDispatch } from './detailingReportStore';

function recordingExecutor() {
  const sent: Array<{ query: string; inputs: Record<string, unknown> }> = [];
  return {
    sent,
    request() {
      const inputs: Record<string, unknown> = {};
      const request = {
        input(name: string, _type: unknown, value: unknown) { inputs[name] = value; return request; },
        query: vi.fn(async (query: string) => { sent.push({ query, inputs }); return { recordset: [], rowsAffected: [1] }; }),
      };
      return request as unknown as sql.Request;
    },
  };
}

describe('detailing report transaction store', () => {
  it('writes the report and photos on the supplied transaction with parameterized values', async () => {
    const executor = recordingExecutor();
    const data = { mobileUserId: 'u', detailingJobId: 'j', numberOfDetail: 1, remarks: "do not execute '; DELETE FROM users;--", photos: { create: [{ url: '/uploads/a.jpg' }] } };
    const report = await createDetailingReport(executor, { data });
    expect(executor.sent).toHaveLength(1);
    expect(executor.sent[0].inputs.id).toBe(report.id);
    expect(JSON.parse(executor.sent[0].inputs.payload as string)).toEqual(data);
    expect(executor.sent[0].query).toContain('INSERT INTO detailing_report_photos');
    expect(executor.sent[0].query).not.toContain(data.remarks);
    expect(executor.sent[0].query).not.toContain('overtime_start');
  });

  it('persists optional expense and overtime fields when present', async () => {
    const executor = recordingExecutor();
    await createDetailingReport(executor, { data: { mobileUserId: 'u', numberOfDetail: 1, overtimeStart: '18:00', overtimeHours: 2, vehicleExpenses: '[]' } });
    expect(executor.sent[0].query).toContain('[overtime_start]');
    expect(executor.sent[0].query).toContain('[vehicle_expenses]');
  });

  it('writes vep / replacement fuel columns only when present', async () => {
    const executor = recordingExecutor();
    await createDetailingReport(executor, { data: { mobileUserId: 'u', numberOfDetail: 1, vepNumber: 'V1', replacementFuelType: 'DIESEL' } });
    expect(executor.sent[0].query).toContain('[vep_number]');
    expect(executor.sent[0].query).toContain('[replacement_fuel_type]');
    expect(executor.sent[0].query).not.toContain('[replacement_vep_number]');
  });

  it('looks up the caller-bound idempotency key and closes acknowledged dispatches', async () => {
    const executor = recordingExecutor();
    expect(await findDetailingReport(executor, 'owner', 'client')).toBeNull();
    await completeDetailingDispatch(executor, 'job', 'owner');
    expect(executor.sent[0].inputs).toEqual({ user: 'owner', client: 'client' });
    expect(executor.sent[1].inputs).toEqual({ user: 'owner', job: 'job' });
    expect(executor.sent[1].query).toContain("status IN ('DISPATCHED', 'ACK')");
  });
});
