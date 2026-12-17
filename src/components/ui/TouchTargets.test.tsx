// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import Dialog from './Dialog';
import Input from './Input';
import Select from './Select';
import MultiSelect from './MultiSelect';
import RowActions from './table/RowActions';
import ErrorState from './ErrorState';
import SaveBar from './SaveBar';
import CaseHistory from './case/CaseHistory';

afterEach(cleanup);

it('scopes shared field sizing to dashboard pages so login and field forms keep their sizes', () => {
  render(<>
    <Input label="Name" />
    <Select label="Status" options={[]} />
    <Input label="Plate" inputSize="lg" />
    <Select label="Type" options={[]} selectSize="lg" />
  </>);
  for (const label of ['Name', 'Status']) {
    expect(screen.getByLabelText(label)).toHaveClass('h-10', 'dashboard:min-h-11', 'dashboard:md:min-h-10');
  }
  for (const label of ['Plate', 'Type']) {
    expect(screen.getByLabelText(label)).toHaveClass('px-3.5', 'dashboard:px-4');
  }
});

it('keeps dashboard sizing on a portaled dialog input outside the shell', () => {
  render(<>
    <div className="dashboard-theme" />
    <Dialog isOpen onClose={() => {}} ariaLabel="Edit vehicle">
      <Input label="Registration" />
    </Dialog>
  </>);
  const field = screen.getByLabelText('Registration');
  expect(screen.getByRole('dialog')).toContainElement(field);
  expect(field.closest('.dashboard-theme')).toBeNull();
  expect(field.matches('body:has(.dashboard-theme) input.dashboard-control')).toBe(true);
  expect(field).toHaveClass('dashboard:min-h-11', 'dashboard:md:min-h-10');
});

it('sizes the multi-select filter and chip removal targets themselves', () => {
  render(<MultiSelect options={[{ label: 'Open', value: 'open' }]} value={['open']} onChange={() => {}} />);
  const filter = screen.getByRole('combobox');
  expect(filter.closest('label')).toHaveClass('min-h-11', 'md:min-h-10');
  expect(filter).toHaveClass('min-h-11');
  expect(screen.getByRole('button', { name: 'Remove Open' })).toHaveClass('size-11');
});

it.each([['row', 8], ['toolbar', 9]] as const)('keeps %s action targets at 44px below md and on coarse pointers', (size, units) => {
  const action = { label: 'Update status', onClick: () => {} };
  render(<RowActions size={size} ariaLabel="More" primary={action} items={[action]} />);
  for (const button of screen.getAllByRole('button')) {
    expect(button).toHaveClass('min-h-11', 'min-w-11', `md:h-${units}`, `md:min-h-${units}`, `md:min-w-${units}`);
    expect(button).toHaveClass('md:pointer-coarse:min-h-11', 'md:pointer-coarse:min-w-11');
    expect(button.className).not.toMatch(/\bsm:(?:min-)?[hw]-/);
  }
  expect(screen.getByRole('button', { name: 'More' })).toHaveClass(`md:w-${units}`);
  expect(screen.getByRole('button', { name: action.label })).not.toHaveClass(`md:w-${units}`);
});

it('uses medium buttons for all three kit Retry actions', () => {
  const retry = () => {};
  render(<>
    <ErrorState what="records" onRetry={retry} />
    <SaveBar saving={false} count={1} error="Failed" onSave={retry} />
    <CaseHistory events={[]} error="Failed" onRetry={retry} />
  </>);
  expect(screen.getAllByRole('button', { name: 'Retry' }).map(button => button.dataset.size))
    .toEqual(['md', 'md', 'md']);
});
