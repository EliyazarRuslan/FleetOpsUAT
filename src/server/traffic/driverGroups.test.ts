import { describe, expect, it } from 'vitest';
import { groupByDriver, personKey } from './driverGroups';

describe('personKey', () => {
  it('ignores case and stray spaces', () => {
    expect(personKey('  Ben  Chua Wei Kiat ')).toBe(personKey('ben chua wei kiat'));
  });
});

describe('groupByDriver', () => {
  it('puts spelling-identical names that differ only in case or spacing on one driver card', () => {
    const jobs = [
      { id: 1, coordinatorName: 'Ben Chua' },
      { id: 2, coordinatorName: 'ben chua ' },
      { id: 3, coordinatorName: 'Ben  Chua' },
      { id: 4, coordinatorName: 'Imran Rahmat' },
    ];
    const { drivers, unassigned } = groupByDriver(jobs);
    expect(unassigned).toEqual([]);
    expect(drivers.map((d) => [d.name, d.jobs.map((j) => j.id)])).toEqual([
      ['Ben Chua', [1, 2, 3]],
      ['Imran Rahmat', [4]],
    ]);
  });

  it('treats blank names as unassigned', () => {
    const { drivers, unassigned } = groupByDriver([{ id: 1, coordinatorName: '  ' }, { id: 2, coordinatorName: null }]);
    expect(drivers).toEqual([]);
    expect(unassigned.map((j) => j.id)).toEqual([1, 2]);
  });
});
