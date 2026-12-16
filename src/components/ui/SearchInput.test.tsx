// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import SearchInput from './SearchInput';

afterEach(cleanup);

it.each(['disabled', 'readOnly'])('locks a %s search only when the trailing slot is free', (flag) => {
  const props = { [flag]: true, onClear: vi.fn(), onChange: vi.fn() };
  const { container, rerender } = render(<SearchInput {...props} value="" />);
  const input = screen.getByRole('textbox');
  expect(input).toHaveClass('kit-text-field', 'bg-muted-bg', 'text-ink', 'cursor-default');
  expect(input.parentElement).toHaveAttribute('data-locked', 'true');
  expect(container.querySelector('[data-locked-adornment]')).toBeTruthy();
  rerender(<SearchInput {...props} value="ABC" />);
  expect(screen.getByRole('textbox')).toBe(input);
  expect(input).toHaveClass('bg-muted-bg', 'text-ink', 'cursor-default');
  expect(screen.getByRole('button', { name: 'Clear search' })).toBeTruthy();
  expect(container.querySelector('[data-locked-adornment]')).toBeNull();
});
