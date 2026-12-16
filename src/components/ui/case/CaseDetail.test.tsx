// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import CaseHeader from './CaseHeader';
import CaseSection from './CaseSection';
import CaseHistory from './CaseHistory';
import CaseAttachments from './CaseAttachments';
import { fromJourney } from './historyEvents';
import { useCaseEdit } from './useCaseEdit';
import type { CaseField } from './caseFields';

afterEach(cleanup);

describe('CaseHeader', () => {
  it('shows the plate, model, status and one primary action', () => {
    const onClick = vi.fn();
    render(<CaseHeader plate="SNC1234A" model="Toyota Corolla Altis" status={<span>Open</span>} primaryAction={{ label: 'Close case', onClick }} />);
    expect(screen.getByText('SNC1234A').className).toContain('whitespace-nowrap');
    expect(screen.getByText('Toyota Corolla Altis')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close case' }));
    expect(onClick).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /More actions/ })).toBeNull();
  });

  it('puts extra actions behind a named menu button', () => {
    render(<CaseHeader plate="SNC1" menu={[{ label: 'Exchange voucher', onClick: vi.fn() }]} />);
    expect(screen.getByRole('button', { name: 'More actions for SNC1' })).toBeTruthy();
  });
});

const FIELDS: CaseField[] = [
  { key: 'jobPic', value: 'Ann', edit: {} },
  { key: 'remarks', value: '', edit: { kind: 'textarea' }, wide: true },
  { key: 'company', value: 'Acme' },
];

function EditableSection({ onSave }: { onSave: (c: Record<string, string>) => void }) {
  const edit = useCaseEdit({ values: { jobPic: 'Ann', remarks: '' }, onSave });
  return <CaseSection title="Job" fields={FIELDS} edit={edit} />;
}

describe('CaseSection', () => {
  it('reads by default with human labels and hides empty fields', () => {
    render(<CaseSection title="Job" fields={FIELDS} />);
    expect(screen.getByText('Job PIC')).toBeTruthy();
    expect(screen.queryByText('Remarks')).toBeNull();
    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull();
  });

  it('Edit opens labelled inputs; Save sends the changes and returns to read mode', async () => {
    const onSave = vi.fn();
    render(<EditableSection onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit job details' }));
    const pic = screen.getByLabelText('Job PIC') as HTMLInputElement;
    expect(pic.value).toBe('Ann');
    expect(screen.getByLabelText('Remarks')).toBeTruthy();
    fireEvent.change(pic, { target: { value: 'Ben' } });
    expect(screen.getByText('1 unsaved change')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save Job' }));
    await screen.findByText('Ben');
    expect(onSave).toHaveBeenCalledWith({ jobPic: 'Ben' });
    expect(screen.queryByLabelText('Job PIC')).toBeNull();
  });

  it('Cancel drops the edits', () => {
    const onSave = vi.fn();
    render(<EditableSection onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit job details' }));
    fireEvent.change(screen.getByLabelText('Job PIC'), { target: { value: 'Ben' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel editing Job' }));
    expect(screen.getByText('Ann')).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('CaseHistory', () => {
  it('shows a loading placeholder, then events newest first', () => {
    const { rerender } = render(<CaseHistory events={[]} loading />);
    expect(screen.getByRole('status', { name: 'Loading history' })).toBeTruthy();
    rerender(<CaseHistory events={fromJourney([{ at: '2026-10-02T00:00:00Z', kind: 'COMPLETED', label: 'Completed' }])} />);
    expect(screen.getByText('Completed')).toBeTruthy();
  });

  it('shows the error with a retry', () => {
    const onRetry = vi.fn();
    render(<CaseHistory events={[]} error="Could not load history." onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('CaseAttachments', () => {
  it('shows removal progress inside the compact disc only for the pending tile', () => {
    render(<CaseAttachments urls={['/uploads/a.jpg', '/uploads/b.pdf']} label="x" onRemove={vi.fn()} removingUrl="/uploads/a.jpg" />);
    const pending = screen.getByRole('button', { name: 'Remove attachment 1' });
    expect(pending.matches(':disabled.touch-hit.size-6')).toBe(true);
    expect(pending.closest('li')?.getAttribute('aria-busy')).toBe('true');
    expect(pending.contains(screen.getByRole('status', { name: 'Loading' }))).toBe(true);
    expect(screen.getByRole('button', { name: 'Remove attachment 2' }).matches(':enabled')).toBe(true);
  });

  it('shows a skeleton per thumbnail until it loads, and opens the lightbox', () => {
    const { container } = render(<CaseAttachments urls={['/uploads/a.jpg', 'javascript:x', '/uploads/b.pdf']} label="SNC1 evidence" />);
    expect(container.querySelectorAll('.skeleton')).toHaveLength(1);
    fireEvent.load(screen.getByAltText('SNC1 evidence — attachment 1 of 1'));
    expect(container.querySelectorAll('.skeleton')).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Open document 2 in a new tab' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge photo 1 of 1' }));
    expect(screen.getByRole('dialog', { name: 'SNC1 evidence — photo viewer' })).toBeTruthy();
  });

  it('shows placeholder tiles while the list loads, then the empty text', () => {
    const { rerender } = render(<CaseAttachments urls={[]} label="x" loading />);
    expect(screen.getByRole('status', { name: 'Loading attachments' })).toBeTruthy();
    rerender(<CaseAttachments urls={[]} label="x" emptyText="No photos captured." />);
    expect(screen.getByText('No photos captured.')).toBeTruthy();
  });
});
