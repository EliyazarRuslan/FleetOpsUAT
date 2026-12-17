// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import MultiSelect from './MultiSelect';

afterEach(cleanup);

it('keeps disabled chips and filter legible with a 14px lock in the magnifier slot', () => {
  const { container } = render(
    <MultiSelect disabled options={[{ value: 'a', label: 'Alpha' }]} value={['a']} onChange={() => {}} />,
  );
  const input = screen.getByRole('combobox');
  const box = input.closest('label');
  expect(box).toHaveClass('bg-muted-bg', 'text-ink', 'cursor-default');
  expect(screen.getByText('Alpha')).toHaveClass('text-ink', 'bg-muted-bg');
  expect(input).toHaveClass('text-ink', 'cursor-default');
  expect(input).not.toHaveClass('disabled:text-disabled-fg');
  const lock = container.querySelector('[data-locked-adornment] svg');
  expect(lock).toHaveAttribute('width', '14');
  expect(lock).toHaveAttribute('height', '14');
  expect(input.nextElementSibling).toHaveClass('dashboard:hidden');
});

it('retains the magnifier when enabled', () => {
  const { container } = render(<MultiSelect options={[]} value={[]} onChange={() => {}} />);
  expect(screen.getByRole('combobox').nextElementSibling).not.toHaveClass('dashboard:hidden');
  expect(container.querySelector('[data-locked-adornment]')).toBeNull();
});
