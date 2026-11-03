import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { TimeRange, VehicleRef } from '../types';

/**
 * The edit source collapses fc_audit_log rows into per-editor bursts. Pinned
 * here: a Last Servicing correction (PATCH /api/fleet/[id]/servicing) is
 * surfaced as its own headline with the before/after figures and the reason,
 * rather than as a generic "Edited by" row listing two field labels.
 */

const m = vi.hoisted(() => ({ rows: [] as unknown[] }));

vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => ({
    request: () => {
      const ctx = { input: () => ctx, query: async () => ({ recordset: m.rows }) };
      return ctx;
    },
  })),
  sql: { NVarChar: () => 'NVarChar', DateTime2: 'DateTime2' },
}));

import { editSource } from './edit';

const RANGE: TimeRange = { from: new Date('2026-01-01T00:00:00.000Z'), to: new Date('2026-12-01T00:00:00.000Z') };
const ref: VehicleRef = { vehicleNumber: 'SGB1234A', vehicleId: 'veh_1' };
const AT = new Date('2026-10-07T03:15:00.000Z');

function row(over: Record<string, unknown>) {
  return {
    module: 'fleet-listing', record_id: 'SGB1234A', field_name: 'workshop', user_name: null, user_email: 'cce@gbcr.sg',
    action: 'UPDATE', created_at: AT, old_value: null, new_value: null, summary: null, ...over,
  };
}

const SUMMARY = 'Last servicing corrected 119,628 → 116,000 km (2026-08-01 → 2026-09-20) — Workshop invoice shows 116,000 km.';

beforeEach(() => { m.rows = []; });

describe('editSource — last servicing correction', () => {
  it('headlines the correction with the figures and the reason', async () => {
    m.rows = [
      row({ field_name: 'lastServicingDate', old_value: '2026-08-01', new_value: '2026-09-20', summary: SUMMARY }),
      row({ field_name: 'lastServicingMileage', old_value: '119,628', new_value: '116000', summary: SUMMARY }),
    ];
    const [ev, ...rest] = await editSource.fetch(ref, RANGE);
    expect(rest).toHaveLength(0);
    expect(ev.type).toBe('edit');
    expect(ev.title).toBe('Last servicing corrected');
    expect(ev.actor).toBe('cce@gbcr.sg');
    expect(ev.detail).toBe('119,628 → 116,000 km (2026-08-01 → 2026-09-20) — Workshop invoice shows 116,000 km.');
    expect(ev.meta).toMatchObject({ Module: 'Fleet Listing', Reason: 'Workshop invoice shows 116,000 km.', 'Fields changed': 'Last Servicing Date, Last Servicing Mileage' });
    expect(ev.link).toBe('/fleet');
  });

  it('keeps ordinary edits as "Edited by" rows', async () => {
    m.rows = [row({ field_name: 'workshop' }), row({ field_name: 'cceOwner' })];
    const [ev] = await editSource.fetch(ref, RANGE);
    expect(ev.title).toBe('Edited by cce@gbcr.sg');
    expect(ev.detail).toBe('Fleet Listing — Workshop, CCE');
  });
});

describe('editSource — old → new values and people', () => {
  it('reports each changed field with its value before and after', async () => {
    // Newest first: the same field edited twice in one burst keeps the oldest
    // "before" and the newest "after".
    m.rows = [
      row({ field_name: 'workshop', old_value: 'Borneo', new_value: 'Ah Hock' }),
      row({ field_name: 'workshop', old_value: 'Kah Motor', new_value: 'Borneo' }),
      row({ field_name: 'cceOwner', old_value: null, new_value: 'TAN' }),
    ];
    const [ev] = await editSource.fetch(ref, RANGE);
    expect(ev.changes).toEqual([
      { field: 'Workshop', from: 'Kah Motor', to: 'Ah Hock' },
      { field: 'CCE', from: null, to: 'TAN' },
    ]);
    expect(ev.detail).toBe('Fleet Listing — Workshop: Kah Motor → Ah Hock · CCE: — → TAN');
  });

  it('names the editor from the users table and hides the raw record id', async () => {
    m.rows = [row({ user_full_name: 'Tan Ah Kow', record_id: 'cmabc123xyz' })];
    const [ev] = await editSource.fetch(ref, RANGE);
    expect(ev.actor).toBe('Tan Ah Kow');
    expect(ev.title).toBe('Edited by Tan Ah Kow');
    expect(ev.meta).not.toHaveProperty('Record');
  });
});
