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
  expect(trigger.parentElement).toHaveClass('relative', '@container', 'w-full');
  expect(container.querySelector('[data-locked-adornment]')).toHaveClass('hidden', '@min-[96px]:block');
  expect(container.querySelector('[data-select-chevron]')).toBeNull();
  expect(trigger).toHaveClass('dashboard-control', 'bg-muted-bg', 'text-ink', 'cursor-default');
  expect(trigger.className).toMatch(/@min-\[96px\]:\S*pr-9/);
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

it('preserves intrinsic label width outside the locked container in a flex row', () => {
  const placeholder = 'Everyone eligible is already an approver';
  const { container } = render(
    <div className="flex">
      <Select className="min-w-56" options={[]} disabled placeholder={placeholder} />
    </div>,
  );
  const sizer = container.querySelector('[data-select-width]');
  expect(sizer).toHaveAttribute('data-select-width', placeholder);
  expect(sizer).toHaveAttribute('aria-hidden', 'true');
  expect(sizer?.closest('[data-locked]')).toBeNull();
  expect(screen.getAllByText(placeholder)).toHaveLength(1);
});
