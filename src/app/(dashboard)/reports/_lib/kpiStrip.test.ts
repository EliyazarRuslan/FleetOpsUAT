import { describe, expect, it } from 'vitest';
import { kpiStripItems } from './kpiStrip';

describe('kpiStripItems', () => {
  it('formats available figures and marks missing ones as unknown', () => {
    const items = kpiStripItems([
      { label: 'Jobs', value: 1234, format: 'int', available: true },
      { label: 'Spend', value: 0, format: 'int', available: false },
    ]);
    expect(items[0]).toMatchObject({ label: 'Jobs', value: '1,234' });
    expect(items[0].sub).toBeUndefined();
    expect(items[1]).toMatchObject({ label: 'Spend', value: '—', sub: 'Not in this report' });
  });
});
