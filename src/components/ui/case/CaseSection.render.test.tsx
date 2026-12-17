// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import CaseSection from './CaseSection';
import { useCaseEdit } from './useCaseEdit';
import type { CaseField } from './caseFields';

afterEach(cleanup);

const FIELDS: CaseField[] = [
  {
    key: 'claimType',
    label: 'Claim type',
    value: 'Own damage',
    edit: {
      render: ({ id, label, value, onChange, disabled }) => (
        <>
          <label htmlFor={id}>{label}</label>
          <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
            <option value="OD">Own damage</option>
            <option value="TP">Third party</option>
          </select>
        </>
      ),
    },
  },
];

function Section({ onSave }: { onSave: (c: Record<string, string>) => void }) {
  const edit = useCaseEdit({ values: { claimType: 'OD' }, onSave });
  return <CaseSection title="Case" fields={FIELDS} edit={edit} />;
}

it('renders a custom editor in edit mode and saves its value', async () => {
  const onSave = vi.fn();
  render(<Section onSave={onSave} />);
  expect(screen.getByText('Own damage')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Edit case details' }));
  fireEvent.change(screen.getByLabelText('Claim type'), { target: { value: 'TP' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Case' }));
  await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith({ claimType: 'TP' }));
});

it('locks the built-in editors while saving and puts the notes lock at the top', () => {
  function SavingSection() {
    const edit = useCaseEdit({ values: { name: 'A', notes: 'B' }, onSave: vi.fn() });
    return <CaseSection title="Case" fields={[
      { key: 'name', label: 'Name', value: 'A', edit: {} },
      { key: 'notes', label: 'Notes', value: 'B', edit: { kind: 'textarea' } },
    ]} edit={{ ...edit, editing: true, saving: true }} />;
  }
  render(<SavingSection />);
  for (const field of screen.getAllByRole('textbox')) {
    expect(field.classList).toContain('kit-text-field');
    expect(field.parentElement?.dataset.locked).toBe('true');
    const lock = field.parentElement?.querySelector('[data-locked-adornment]');
    expect(lock?.classList).toContain(field.tagName === 'TEXTAREA' ? 'top-3' : 'top-1/2');
  }
});
