import { expect, it } from 'vitest';
import { TASK_ROW } from './constants';

it('uses a narrow task-status accent instead of coloring the whole pending row', () => {
  expect(TASK_ROW.TO_DO).not.toContain('bg-amber');
  expect(TASK_ROW.TO_DO).toContain('border-l-[var(--color-primary)]');
  expect(TASK_ROW.DONE).toContain('border-l-[var(--color-success)]');
});
