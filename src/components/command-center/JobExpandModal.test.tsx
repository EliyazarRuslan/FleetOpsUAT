// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import JobExpandModal from './JobExpandModal';

afterEach(cleanup);

const job = {
  id: 'j1', vehicleNumber: 'SBA1A', vehicleModel: null, company: 'Acme', jobScope: null, jobPic: null,
  status: 'IN_PROGRESS', taskStatus: 'DONE', replacementVehicle: null,
};

describe('JobExpandModal', () => {
  it('shows one readable status and hides empty fields', () => {
    render(<JobExpandModal job={job} onClose={vi.fn()} />);
    expect(screen.getAllByText('In progress')).toHaveLength(1);
    expect(screen.queryByText('Job PIC')).toBeNull();
    expect(screen.getByText('Acme')).toBeTruthy();
  });

  it('Edit job hands the id to onEdit', () => {
    const onEdit = vi.fn();
    render(<JobExpandModal job={job} onClose={vi.fn()} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit job' }));
    expect(onEdit).toHaveBeenCalledWith('j1');
  });

  it('keeps production\'s modal grid: two columns on phones, three from sm, label-section labels', () => {
    render(<JobExpandModal job={{ ...job, remarks: 'Long note' }} onClose={vi.fn()} />);
    const grid = screen.getByText('Acme').closest('dl')!;
    expect(grid.className).toContain('grid-cols-2');
    expect(grid.className).toContain('sm:grid-cols-3');
    expect(grid.className).not.toContain('grid-cols-1');
    const label = screen.getByText('Company');
    expect(label.tagName).toBe('DT');
    expect(label.className).toContain('label-section');
    expect(label.className).not.toContain('label-th');
  });
});
