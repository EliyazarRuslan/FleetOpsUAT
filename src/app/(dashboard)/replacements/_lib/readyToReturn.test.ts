import { expect, it } from 'vitest';
import { hasReadyToReturnDate } from './readyToReturn';

it.each([null, '', 'not a date', '2026-02-30', '1'])('rejects missing or invalid date %s', value => {
  expect(hasReadyToReturnDate(value)).toBe(false);
});
it.each(['2020-01-02', '2030-12-25', '2026-09-11T00:00:00.000Z'])('includes recorded date %s without inferring overdue status', value => {
  expect(hasReadyToReturnDate(value)).toBe(true);
});
