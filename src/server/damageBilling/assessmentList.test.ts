import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { callsMatching, dbModule, onSql, resetDb } from './__fixtures__/fakeDb';
import { ASSESS_PAGE_SIZE, listToAssess } from './assessmentList';
import { DamageBillingError } from './errors';
import { RENTAL_VOUCHER_TYPES } from './inputs';
import { resetDamageBillingSchemaCache } from './schema';

const P = (await dbModule.getReadPool()) as never;
const LIST = /OFFSET @offset ROWS/;
const COUNTS = /AS to_assess/;

beforeEach(() => {
  resetDb();
  resetDamageBillingSchemaCache();
});

describe('listToAssess', () => {
  it('locked close-rental check-ins with something billable, newest first, paged, every value bound', async () => {
    onSql(LIST, [{
      condition_id: 'c1', voucher_id: 42, vehicle_number: 'SGX1234A', agreement_no: 'AG-1', captured_at: new Date(0),
      locked_at: new Date(0), new_marks: 2, fuel_short: 3, ev_short: null, dirty: 1, missing_items: 0, warning_lights: 0,
      assessment_id: null, total_count: 61,
    }]);
    onSql(COUNTS, [{ to_assess: 61, needs_manager: 2, open: 5, open_count: 5 }]);
    const out = await listToAssess(P, { filter: 'to-assess', page: 2 });
    const call = callsMatching(LIST)[0];
    expect(call.sql).toContain("c.role = 'CHECK_IN' AND c.section_key = 'close' AND c.locked_at IS NOT NULL");
    expect(call.sql).toContain('AND a.id IS NULL');
    expect(call.sql).toMatch(/ORDER BY c\.locked_at DESC, c\.id DESC/);
    expect(call.sql).toContain(`JSON_VALUE(j.fd, '$."close.remoteKeySet"') IN (`);
    // D3: the hint needs the Open leg to have recorded the item present.
    expect(call.sql).toContain(`JSON_VALUE(j.fd, '$."open.remoteKeySet"')) IN (@pi`);
    expect(call.sql).toContain('ISJSON(v.form_data) = 1');
    expect(call.inputs).toMatchObject({ offset: ASSESS_PAGE_SIZE, page_size: ASSESS_PAGE_SIZE, lights_on: 'ON', vt0: RENTAL_VOUCHER_TYPES[0] });
    expect(out).toMatchObject({ total: 61, page: 2, counts: { toAssess: 61, needsManager: 2, open: 5 } });
    expect(out.rows[0]).toMatchObject({ conditionId: 'c1', newMarks: 2, fuelShortfallEighths: 3, dirty: true, missingItems: false, assessment: null });
  });

  it('EV is billable only below the return target (80, or the hand-out % when lower), target bound', async () => {
    onSql(LIST, [{ condition_id: 'c2', voucher_id: 7, ev_short: 20, total_count: 1 }]);
    onSql(COUNTS, [{ to_assess: 1, needs_manager: 0, open: 0, open_count: 0 }]);
    const out = await listToAssess(P, { filter: 'to-assess', page: 1 });
    const call = callsMatching(LIST)[0];
    // No check-out baseline row → ev_short is NULL, so the EV branch never lists it (nothing was shown on the phone).
    expect(call.sql).toContain(
      "CASE WHEN c.energy = 'EV' AND b.id IS NOT NULL THEN (CASE WHEN b.energy = 'EV' AND b.battery_pct < @ev_target THEN b.battery_pct ELSE @ev_target END) - c.battery_pct END AS ev_short",
    );
    expect(call.sql).toContain('OR f.ev_short > 0');
    expect(call.sql).not.toContain('ev_drop');
    expect(call.inputs).toMatchObject({ ev_target: 80 });
    expect(out.rows[0]).toMatchObject({ conditionId: 'c2', evShortfallPct: 20 });
  });

  it('a key-count drop (Qty 2 at open, Qty 1 at close) is a billable-checklist predicate with bound values', async () => {
    onSql(LIST, []);
    onSql(COUNTS, [{ to_assess: 0, needs_manager: 0, open: 0, open_count: 0 }]);
    await listToAssess(P, { filter: 'to-assess', page: 1 });
    const call = callsMatching(LIST)[0];
    expect(call.sql).toMatch(/JSON_VALUE\(j\.fd, '\$\."open\.remoteKeySet"'\)\) = @kd0_o AND JSON_VALUE\(j\.fd, '\$\."close\.remoteKeySet"'\) = @kd0_c/);
    expect(call.inputs).toMatchObject({ kd0_o: 'Qty 2', kd0_c: 'Qty 1' });
  });

  it('a one-leg Close reads its Open answers from the linked Open voucher (D1): join + COALESCE, values bound', async () => {
    onSql(LIST, []);
    onSql(COUNTS, [{ to_assess: 0, needs_manager: 0, open: 0, open_count: 0 }]);
    await listToAssess(P, { filter: 'to-assess', page: 1 });
    for (const call of [callsMatching(LIST)[0], callsMatching(COUNTS)[0]]) {
      // The link (details.openVoucherNo = 'VF-000123') back to a row id, only on a one-leg Close.
      expect(call.sql).toContain(`CROSS APPLY (SELECT LTRIM(RTRIM(JSON_VALUE(j.fd, '$."details.openVoucherNo"'))) AS open_no) lk`);
      expect(call.sql).toMatch(
        /LEFT JOIN fc_vehicle_voucher_forms ov\s+ON v\.voucher_type IN \(@cl0, @cl1, @cl2, @cl3\) AND lk\.open_no LIKE 'VF-\[0-9\]%'\s+AND ov\.id = TRY_CAST\(SUBSTRING\(lk\.open_no, 4, 20\) AS INT\) AND ov\.voucher_type IN \(@vt0,/,
      );
      // A voided Open is no Open (D3): only a live linked voucher joins; the statuses are constants.
      expect(call.sql).toMatch(/AND ov\.voucher_type IN \([^)]*\) AND ov\.status IN \('DRAFT', 'SIGNED'\)\s+CROSS APPLY/);
      expect(call.sql).toContain('CROSS APPLY (SELECT CASE WHEN ISJSON(ov.form_data) = 1 THEN ov.form_data END AS fd) oj');
      // Open answers: the linked voucher first, the voucher's own open.* (two-section) otherwise.
      expect(call.sql).toContain(
        `COALESCE(JSON_VALUE(oj.fd, '$."open.remoteKeySet"'), JSON_VALUE(j.fd, '$."open.remoteKeySet"')) IN (@pi`,
      );
      expect(call.sql).toMatch(
        /COALESCE\(JSON_VALUE\(oj\.fd, '\$\."open\.remoteKeySet"'\), JSON_VALUE\(j\.fd, '\$\."open\.remoteKeySet"'\)\) = @kd0_o AND JSON_VALUE\(j\.fd, '\$\."close\.remoteKeySet"'\) = @kd0_c/,
      );
      expect(call.sql).not.toMatch(/'VF-0/);
      expect(call.inputs).toMatchObject({
        cl0: 'rental-st-close-passenger', cl1: 'rental-st-close-commercial', cl2: 'rental-lt-close-passenger', cl3: 'rental-lt-close-commercial',
      });
    }
  });

  it.each([
    ['needs-manager', "a.status = 'PENDING_MANAGER'"],
    ['open', "a.status IN ('DRAFT', 'PENDING_MANAGER', 'READY')"],
  ] as const)('%s filters by assessment status', async (filter, clause) => {
    onSql(LIST, [{ condition_id: 'c1', voucher_id: 1, assessment_id: 'a1', ref: 'DMG-2026-00001', status: 'PENDING_MANAGER', total: '10.90', needs_manager: 1, total_count: 1 }]);
    const out = await listToAssess(P, { filter, page: 1 });
    expect(callsMatching(LIST)[0].sql).toContain(clause);
    expect(out.rows[0].assessment).toMatchObject({ id: 'a1', status: 'PENDING_MANAGER', total: 10.9, needsManager: true });
  });

  it('all: no status filter; empty page → total 0 and zero counts', async () => {
    const out = await listToAssess(P, { filter: 'all', page: 1 });
    expect(callsMatching(LIST)[0].sql).not.toContain('AND a.id IS NULL');
    expect(out).toMatchObject({ rows: [], total: 0, counts: { toAssess: 0, needsManager: 0, open: 0 } });
  });

  it('schema missing → NOT_READY', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    onSql(/OBJECT_ID\('fc_damage_assessment_options'\) IS NOT NULL/, [{ ready: 0 }]);
    await expect(listToAssess(P, { filter: 'all', page: 1 })).rejects.toBeInstanceOf(DamageBillingError);
    err.mockRestore();
  });
});
