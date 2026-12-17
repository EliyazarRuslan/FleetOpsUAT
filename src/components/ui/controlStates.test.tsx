// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import Button from './Button';
import MultiSelect from './MultiSelect';
import ResponsiveTable from './ResponsiveTable';
import SearchInput from './SearchInput';
import Select from './Select';

afterEach(cleanup);

it('distinguishes disabled actions from locked fields and keeps both focus outlines', () => {
  render(<>
    <Button disabled>Save</Button>
    <Select disabled options={[{ value: 'a', label: 'Alpha' }]} value="a" />
  </>);
  for (const control of [screen.getByRole('button'), screen.getByRole('combobox')]) {
    expect(control.classList).toContain('focus-visible:outline-focus');
    expect(control.className).not.toMatch(/focus-visible:ring-/);
  }
  expect(screen.getByRole('button').hasAttribute('data-pill')).toBe(true);
  expect(screen.getByRole('button').classList).toContain('disabled:bg-disabled-bg');
  expect(screen.getByRole('button').classList).toContain('disabled:text-disabled-fg');
  expect(screen.getByRole('combobox').classList).toContain('text-ink');
  expect(screen.getByRole('combobox').classList).not.toContain('disabled:text-disabled-fg');
});

it('gives search and multi-select a single focus owner around input and buttons', () => {
  render(<>
    <SearchInput value="Alpha" onChange={() => {}} onClear={() => {}} />
    <MultiSelect options={[{ value: 'a', label: 'Alpha' }]} value={['a']} onChange={() => {}} />
  </>);
  for (const input of [screen.getByRole('textbox'), screen.getByRole('combobox')]) {
    const wrapper = input.closest('.control-composite');
    expect(wrapper?.querySelector('button')).toBeTruthy();
    expect(wrapper?.querySelector('[class*="focus-visible:ring-"]')).toBeNull();
  }
});

it('insets focus on sortable headers inside the clipped table', () => {
  render(<ResponsiveTable data={['Alpha']} rowKey={(row) => row} mobileCard={(row) => row}
    columns={[{ key: 'name', header: 'Name', cell: (row) => row, sortable: true }]}
    onSortChange={() => {}} />);
  expect(screen.getByRole('columnheader').classList).toContain('focus-visible:-outline-offset-2');
});

it('keeps text-only button variants free of a disabled fill', () => {
  render(<>
    <Button variant="ghost" disabled>Skip</Button>
    <Button variant="link" disabled>More</Button>
    <Button disabled>Save</Button>
  </>);
  expect(screen.getByRole('button', { name: 'Skip' }).classList).toContain('disabled:bg-transparent');
  expect(screen.getByRole('button', { name: 'Skip' }).classList).not.toContain('disabled:bg-disabled-bg');
  expect(screen.getByRole('button', { name: 'More' }).classList).toContain('disabled:bg-transparent');
  expect(screen.getByRole('button', { name: 'More' }).classList).not.toContain('disabled:bg-disabled-bg');
  expect(screen.getByRole('button', { name: 'Save' }).classList).toContain('disabled:bg-disabled-bg');
  for (const name of ['Skip', 'More']) {
    expect(screen.getByRole('button', { name }).classList).toContain('disabled:text-disabled-fg');
  }
});
