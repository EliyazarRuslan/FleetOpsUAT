/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ContactListInput from './ContactListInput';

afterEach(cleanup);

function Harness({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <ContactListInput idPrefix="t" value={value} onChange={setValue} />
      <output data-testid="stored">{value}</output>
    </>
  );
}

const rows = () => screen.getAllByLabelText('Contact number') as HTMLInputElement[];

describe('ContactListInput', () => {
  it('Add another number shows a new blank row', () => {
    render(<Harness initial="95495371" />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add another number' }));
    expect(rows().map((r) => r.value)).toEqual(['95495371', '']);
    expect(screen.queryByRole('button', { name: '+ Add another number' })).not.toBeInTheDocument();
  });

  it('typing into the new row stores both numbers', () => {
    render(<Harness initial="95495371" />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add another number' }));
    fireEvent.change(rows()[1], { target: { value: '81234567' } });
    expect(screen.getByTestId('stored')).toHaveTextContent('95495371 / 81234567');
    expect(rows()).toHaveLength(2);
  });

  it('removing the blank row goes back to one number', () => {
    render(<Harness initial="95495371" />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add another number' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove this number' })[1]);
    expect(rows().map((r) => r.value)).toEqual(['95495371']);
    expect(screen.getByTestId('stored').textContent).toBe('95495371');
  });

  it('does not offer a sixth row', () => {
    render(<Harness initial="1 / 2 / 3 / 4 / 5" />);
    expect(rows()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: '+ Add another number' })).not.toBeInTheDocument();
  });
});

it('locks each disabled web row without replacing the input or losing caller styling', () => {
  const props = { idPrefix: 't', value: '123 / 456', onChange: () => {}, inputClassName: 'h-10 w-full' };
  const { rerender } = render(<ContactListInput {...props} />);
  const before = rows();
  rerender(<ContactListInput {...props} disabled />);
  rows().forEach((row, i) => {
    expect(row).toBe(before[i]);
    expect(row).toHaveClass('kit-text-field', 'h-10', 'w-full');
    expect(row.parentElement).toHaveAttribute('data-locked', 'true');
    expect(row.parentElement?.querySelector('[data-locked-adornment]')).toBeTruthy();
  });
});
