// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import MultiSelect from './MultiSelect';

afterEach(cleanup);

it('keeps disabled chips and filter legible without covering the trailing magnifier', () => {
  const { container } = render(
    <MultiSelect disabled options={[{ value: 'a', label: 'Alpha' }]} value={['a']} onChange={() => {}} />,
  );
  const input = screen.getByRole('combobox');
  const box = input.closest('label');
  expect(box).toHaveClass('bg-muted-bg', 'text-ink', 'cursor-default');
  expect(screen.getByText('Alpha')).toHaveClass('text-ink', 'bg-muted-bg');
  expect(input).toHaveClass('text-ink', 'cursor-default');
  expect(input).not.toHaveClass('disabled:text-disabled-fg');
  expect(input.nextElementSibling?.tagName).toBe('svg');
  expect(container.querySelector('[data-locked-adornment]')).toBeNull();
});
