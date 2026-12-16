// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import Input from './Input';
import Select from './Select';
import MultiSelect from './MultiSelect';
import RowActions from './table/RowActions';
import ErrorState from './ErrorState';
import SaveBar from './SaveBar';
import CaseHistory from './case/CaseHistory';

afterEach(cleanup);

it('scopes shared field sizing to dashboard ancestors so login and field forms keep their sizes', () => {
  render(<>
    <Input label="Name" />
    <Select label="Status" options={[]} />
    <Input label="Plate" inputSize="lg" />
    <Select label="Type" options={[]} selectSize="lg" />
  </>);
  for (const label of ['Name', 'Status']) {
    expect(screen.getByLabelText(label)).toHaveClass('h-10', 'dashboard:min-h-11', 'dashboard:sm:min-h-10');
  }
  for (const label of ['Plate', 'Type']) {
    expect(screen.getByLabelText(label)).toHaveClass('px-3.5', 'dashboard:px-4');
  }
});

it('sizes the multi-select filter and chip removal targets themselves', () => {
  render(<MultiSelect options={[{ label: 'Open', value: 'open' }]} value={['open']} onChange={() => {}} />);
  expect(screen.getByRole('combobox')).toHaveClass('min-h-11');
  expect(screen.getByRole('button', { name: 'Remove Open' })).toHaveClass('size-11');
});

it('gives row targets a phone minimum and keeps the desktop width flexible for labels', () => {
  const action = { label: 'Update status', onClick: () => {} };
  render(<RowActions ariaLabel="More" primary={action} items={[action]} />);
  for (const button of screen.getAllByRole('button')) {
    expect(button).toHaveClass('min-h-11', 'min-w-11', 'sm:h-8', 'sm:min-h-8', 'sm:min-w-8');
  }
  expect(screen.getByRole('button', { name: 'More' })).toHaveClass('sm:w-8');
  expect(screen.getByRole('button', { name: action.label })).not.toHaveClass('sm:w-8');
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
