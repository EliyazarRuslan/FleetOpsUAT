// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import Select from './Select';

afterEach(cleanup);

const options = [{ value: 'open', label: 'Open' }];

it('a disabled Select shows the lock and no chevron, value in full ink', () => {
  const { container } = render(
    <Select aria-label="Status" value="open" options={options} disabled onChange={() => {}} />,
  );
  const trigger = screen.getByRole('combobox');
  expect(trigger.parentElement).toHaveAttribute('data-locked', 'true');
  expect(trigger.parentElement).toHaveClass('relative', 'w-full');
  expect(trigger.parentElement).not.toHaveClass('@container');
  expect(trigger.nextElementSibling).toHaveClass('absolute', 'inset-0', 'pointer-events-none', '@container');
  expect(container.querySelector('[data-locked-adornment]')).toHaveClass('hidden', '@min-[96px]:block');
  expect(container.querySelector('[data-select-chevron]')).toBeNull();
  expect(trigger).toHaveClass('dashboard-control', 'bg-muted-bg', 'text-ink', 'cursor-default');
  expect(trigger.className).not.toContain('pr-9');
  expect(screen.getByText('Open').className).not.toContain('text-neutral-');
});

it('keeps a disabled trigger closed on click and key, including when choices are scarce', () => {
  render(<Select options={options} disableWhenFewerThan={2} error="Unavailable" />);
  const trigger = screen.getByRole('combobox');
  expect(trigger).toBeDisabled();
  expect(trigger.className).toContain('var(--color-danger)');
  expect(screen.getByText('Select…')).toHaveClass('kit-select-placeholder');
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(trigger.closest('[data-locked="true"]')).toBeTruthy();
});

it('keeps the chevron and keyboard opening on enabled triggers', () => {
  const { container } = render(<Select options={options} />);
  expect(container.querySelector('[data-select-chevron]')).toBeTruthy();
  expect(container.querySelector('[data-locked-adornment]')).toBeNull();
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  expect(screen.getByRole('listbox')).toBeTruthy();
});

it('closes an open list when disabled and stays closed when re-enabled', () => {
  const { rerender } = render(<Select options={options} />);
  fireEvent.click(screen.getByRole('combobox'));
  expect(screen.getByRole('listbox')).toBeTruthy();
  rerender(<Select options={options} disabled />);
  expect(screen.queryByRole('listbox')).toBeNull();
  rerender(<Select options={options} />);
  expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
});

it('distinguishes a disabled placeholder from a selected value', () => {
  const placeholder = 'Everyone eligible is already an approver';
  render(<Select options={[]} disabled placeholder={placeholder} />);
  expect(screen.getByText(placeholder)).toHaveClass('kit-select-placeholder', 'text-neutral-500');
  expect(screen.getByText(placeholder)).not.toHaveClass('text-ink');
});

it('keeps the leading icon and chevron slot in the same trigger when disabled', () => {
  const props = { value: 'open', options, leading: <svg aria-hidden="true" width="16" height="16" /> };
  const { rerender } = render(<Select {...props} />);
  const trigger = screen.getByRole('combobox');
  const chevron = trigger.querySelector('[data-select-chevron]');
  rerender(<Select {...props} disabled />);
  expect(screen.getByRole('combobox')).toBe(trigger);
  expect(trigger.querySelector('svg[width="16"]')).toBeTruthy();
  expect(trigger.querySelector('[data-legacy-chevron]')).toBe(chevron);
  expect(chevron).toHaveClass('invisible');
  expect(chevron).not.toHaveClass('hidden');
});

it('shows a filter placeholder in ink while regular form hints stay muted', () => {
  const props = { options, placeholder: 'All statuses' };
  const { rerender } = render(<Select {...props} facet />);
  expect(screen.getByText('All statuses')).toHaveClass('text-ink');
  expect(screen.getByText('All statuses')).not.toHaveClass('text-neutral-500');
  rerender(<Select {...props} />);
  expect(screen.getByText('All statuses')).toHaveClass('text-neutral-500');
});
