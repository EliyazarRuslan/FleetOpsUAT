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

it('marks the search wrapper and defaults to a 44px phone and 40px desktop field', () => {
  render(<SearchInput />);
  const input = screen.getByRole('textbox');
  expect(input.parentElement).toHaveAttribute('data-toolbar-search');
  expect(input.parentElement).toHaveClass('min-w-[180px]');
  expect(input).toHaveClass('min-h-11', 'sm:min-h-10');
});

it('keeps the compact desktop option and a full phone target', () => {
  render(<SearchInput inputSize="sm" />);
  expect(screen.getByRole('textbox')).toHaveClass('min-h-11', 'sm:min-h-8');
});

it('reserves room for a 44px phone and 32px desktop clear button', () => {
  render(<SearchInput value="ABC" onChange={vi.fn()} onClear={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Clear search' })).toHaveClass('size-11', 'sm:size-8');
  expect(screen.getByRole('textbox')).toHaveClass('pr-12', 'sm:pr-9');
});
