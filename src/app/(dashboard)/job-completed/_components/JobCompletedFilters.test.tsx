// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JobCompletedFilters from './JobCompletedFilters';

afterEach(cleanup);

const base = {
  search: { input: '', onChange: () => {}, clear: () => {} },
  range: { from: '', to: '' },
  onRange: () => {},
};

describe('JobCompletedFilters Back-To-Back toggle', () => {
  it('reflects state and reports changes', () => {
    const onBackToBack = vi.fn();
    const { rerender } = render(<JobCompletedFilters {...base} backToBack={false} onBackToBack={onBackToBack} />);
    const box = screen.getByLabelText('Back-To-Back only') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(onBackToBack).toHaveBeenCalledWith(true);
    rerender(<JobCompletedFilters {...base} backToBack onBackToBack={onBackToBack} />);
    expect((screen.getByLabelText('Back-To-Back only') as HTMLInputElement).checked).toBe(true);
  });
});
