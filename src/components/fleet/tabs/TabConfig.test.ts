import { describe, expect, it } from 'vitest';
import { emptyRegisterTabIds, fleetTabItems } from './TabConfig';

describe('fleetTabItems', () => {
  it('drops tabs that moved elsewhere for this user', () => {
    expect(fleetTabItems(['movement-history']).map((t) => t.id)).not.toContain('movement-history');
  });

  it('keeps the movement tab for users who cannot open Vehicle History', () => {
    expect(fleetTabItems().map((t) => t.id)).toContain('movement-history');
  });

  it('attaches counts with the alert tone of the tab', () => {
    const recalls = fleetTabItems([], { recalls: 3 }).find((t) => t.id === 'recalls');
    expect(recalls).toMatchObject({ count: 3, countTone: 'danger' });
  });
});

describe('merged tabs', () => {
  it('folds Active fleet listing into CCE fleet listing', () => {
    expect(fleetTabItems().map((t) => t.id)).not.toContain('fleet-listing');
    expect(fleetTabItems().map((t) => t.id)).toContain('cce-fleet-listing');
  });
});

describe('emptyRegisterTabIds', () => {
  const zeros = { vep: 0, 'car-track': 0, avp: 0, recalls: 0, 'fmp-servicing': 0, 'lta-inspection': 0, 'cce-assignment': 0, obu: 0 };

  it('hides every empty register', () => {
    expect(emptyRegisterTabIds(zeros, 'overdue-summary').sort()).toEqual(
      ['avp', 'car-track', 'cce-assignment', 'fmp-servicing', 'lta-inspection', 'recalls', 'vep'],
    );
  });

  it('keeps registers that have rows', () => {
    expect(emptyRegisterTabIds({ ...zeros, recalls: 2 }, 'overdue-summary')).not.toContain('recalls');
  });

  it('keeps the selected tab even when empty (old links show the empty state)', () => {
    expect(emptyRegisterTabIds(zeros, 'vep')).not.toContain('vep');
  });

  it('only hides on a known zero — missing counts (loading, no permission, failed) keep the tab', () => {
    expect(emptyRegisterTabIds(undefined, 'overdue-summary')).toEqual([]);
    expect(emptyRegisterTabIds({ vep: 0 }, 'overdue-summary')).toEqual(['vep']);
  });

  it('never hides the always-on tabs or OBU (its Add lives on the tab)', () => {
    const hidden = emptyRegisterTabIds({ ...zeros, 'overdue-summary': 0, 'cce-fleet-listing': 0, 'idle-vehicle': 0, 'movement-history': 0 }, 'avp');
    for (const id of ['overdue-summary', 'cce-fleet-listing', 'idle-vehicle', 'movement-history', 'obu']) {
      expect(hidden).not.toContain(id);
    }
  });
});
