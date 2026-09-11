import { expect, it } from 'vitest';
import { resolveRange } from './range';
it('includes the entire final Singapore date using an exclusive next-midnight bound', () => {
  expect(resolveRange({ preset: 'custom', from: '2026-09-01', to: '2026-09-02' }, null)).toEqual({ since: '2026-08-31T16:00:00.000Z', before: '2026-09-02T16:00:00.000Z' });
});
