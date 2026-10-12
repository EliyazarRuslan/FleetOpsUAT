import { describe, expect, it } from 'vitest';
import { breachHref, breachLine, groupByVehicle, type SlaBreach } from './slaBreaches';

const b = (over: Partial<SlaBreach>): SlaBreach => ({
  id: 'x', type: 'WAITLIST_AGED', severity: 'warn', vehicleNo: 'SAB1A', customer: null,
  thresholdMinutes: 0, actualMinutes: 0, message: '', href: '/command-center', ...over,
});

describe('groupByVehicle', () => {
  it('folds breaches for the same plate into one group, in API order', () => {
    const groups = groupByVehicle([
      b({ id: '1', vehicleNo: 'SAB1A', severity: 'breach' }),
      b({ id: '2', vehicleNo: 'SCD2B' }),
      b({ id: '3', vehicleNo: 'sab1a ', type: 'RTR_AGED' }),
    ]);
    expect(groups.map((g) => g.vehicleNo)).toEqual(['SAB1A', 'SCD2B']);
    expect(groups[0].items.map((i) => i.id)).toEqual(['1', '3']);
    expect(groups[0].severity).toBe('breach');
    expect(groups[1].severity).toBe('warn');
  });
  it('keeps breaches without a plate apart', () => {
    const groups = groupByVehicle([b({ id: '1', vehicleNo: null }), b({ id: '2', vehicleNo: null })]);
    expect(groups).toHaveLength(2);
  });
  it('takes the first customer seen', () => {
    const [g] = groupByVehicle([b({ id: '1' }), b({ id: '2', customer: 'Acme' })]);
    expect(g.customer).toBe('Acme');
  });
});

describe('breachHref', () => {
  it('deep-links a planner job to its date and job', () => {
    expect(breachHref(b({ caseId: 'J1', jobDate: '2026-10-01' })))
      .toBe('/command-center?date=2026-10-01&job=J1');
  });
  it('keeps the API href for other cases or missing ids', () => {
    expect(breachHref(b({ type: 'RECOVERY_IDLE', caseId: 'C1', href: '/recoveries' }))).toBe('/recoveries');
    expect(breachHref(b({ href: '/command-center?date=2026-10-01' }))).toBe('/command-center?date=2026-10-01');
  });
});

describe('breachLine', () => {
  it('formats the age as a duration', () => {
    expect(breachLine(b({ type: 'RECOVERY_IDLE', actualMinutes: 75 }))).toBe('Recovery idle 1h 15m · no dispatch yet');
    expect(breachLine(b({ type: 'WAITLIST_AGED', actualMinutes: 9 * 1440 }))).toBe('On the wait list 9d · needs a slot or closing');
  });
  it('falls back to the API message for unknown types', () => {
    expect(breachLine(b({ type: 'OTHER', message: 'Something' }))).toBe('Something');
  });
});
