// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { DateField, DateTimeField } from './DateField';

afterEach(cleanup);

for (const Field of [DateField, DateTimeField]) {
  it.each(['disabled', 'readOnly'])('%s ' + Field.name + ' keeps its label, focus and error treatment', (flag) => {
    const props = { id: 'due', label: 'Due', value: '', onChange: () => {}, error: 'Required' };
    const { rerender } = render(<Field {...props} />);
    const field = screen.getByLabelText('Due');
    expect(field.closest('[data-locked]')).toBeNull();
    rerender(<Field {...props} {...{ [flag]: true }} />);
    expect(screen.getByLabelText('Due')).toBe(field);
    expect(field).toHaveClass('kit-text-field', 'focus-visible:outline-focus', 'border-[var(--color-danger)]');
    expect(field.parentElement).toHaveAttribute('data-locked', 'true');
    expect(field.parentElement?.querySelector('[data-locked-adornment]')).toBeTruthy();
    expect(screen.getByRole('alert').closest('[data-locked]')).toBeNull();
  });
}
