import { expect, it } from 'vitest';
import { timeAgo, compareRecoveryCases } from './breakdownTone';

it.each([[0, '0m ago'], [45, '45m ago'], [125, '2h 5m ago'], [1440, '1d 0h ago'], [11211, '7d 18h ago'], [-1, '0m ago']])('formats case age %s readably', (minutes, expected) => {
  expect(timeAgo(Number(minutes))).toBe(expected);
});

it('puts unclaimed cases first, oldest first within each group', () => {
  const cases = [
    { holderName: 'Driver', minutesSinceReport: 900 },
    { holderName: null, minutesSinceReport: 10 },
    { holderName: null, minutesSinceReport: 500 },
    { holderName: 'Driver', minutesSinceReport: 20 },
  ];
  expect([...cases].sort(compareRecoveryCases)).toEqual([cases[2], cases[1], cases[0], cases[3]]);
});
