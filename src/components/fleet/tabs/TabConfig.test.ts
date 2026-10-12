import { describe, expect, it } from 'vitest';
import { fleetTabItems } from './TabConfig';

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
