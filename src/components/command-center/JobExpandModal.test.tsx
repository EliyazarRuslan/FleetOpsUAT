// @vitest-environment jsdom
/**
 * Characterization of the Kanban quick-view dialog. It stays a quick,
 * read-only dialog: title wiring, close paths, timed exit and the
 * "Edit in table" hand-off must not change.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('./AttachmentGrid', () => ({ default: ({ urls }: { urls: string[] }) => <div data-testid="attachments">{urls.length}</div> }));

import JobExpandModal, { type JobExpandData } from './JobExpandModal';

const JOB: JobExpandData = {
  id: 'J1',
  vehicleNumber: 'SGB1234A',
  vehicleModel: 'Toyota Hiace',
  company: 'Acme Logistics & Warehousing Solutions (Tuas South Avenue) Pte Ltd',
  jobScope: 'Polish\nInterior shampoo',
  jobPic: 'Alice',
  status: 'PENDING',
  taskStatus: 'DONE',
  replacementVehicle: 'SLA9999Z',
  replacementVehicleModel: null,
  rplVehLocation: null,
  pickUpBy: 'Ravi',
  retBy: null,
  remarks: 'Call before arriving',
  contactNumber: '91234567',
  username: 'Bob Tan',
  address: '1 Kaki Bukit Road',
  sendToWorkshop: 'WS A',
  jobTime: '09:30',
  timeSlotLabel: '0930 - 1000',
  photoUrls: ['/uploads/a.jpg'],
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

function setup(job: Partial<JobExpandData> = {}, withEdit = true) {
  const onClose = vi.fn();
  const onEdit = vi.fn();
  render(<JobExpandModal job={{ ...JOB, ...job }} onClose={onClose} onEdit={withEdit ? onEdit : undefined} />);
  act(() => { vi.advanceTimersByTime(0); });
  return { onClose, onEdit };
}

describe('JobExpandModal', () => {
  it('is a modal dialog named by the plate heading', () => {
    setup();
    const dialog = screen.getByRole('dialog', { name: 'SGB1234A' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('job-expand-title');
    expect(screen.getByRole('heading', { level: 2, name: 'SGB1234A' }).id).toBe('job-expand-title');
  });

  it('shows the eyebrow with the slot, the model and the task state', () => {
    setup();
    expect(screen.getByText(/Detailing Job/).textContent).toContain('0930 - 1000');
    expect(screen.getByText('Toyota Hiace')).toBeTruthy();
    expect(screen.getByText(/Task · Done/)).toBeTruthy();
  });

  it('shows every read-only field it showed before (no new fields)', () => {
    setup();
    for (const label of ['Company', 'Job PIC', 'Customer Contact', 'Customer Name', 'Pick-up by', 'Return by', 'Replacement', 'Replacement model', 'Repl. location', 'Send to workshop', 'Job time', 'Job scope', 'Address', 'Remarks']) {
      expect(screen.getByText(label, { exact: true }), label).toBeTruthy();
    }
    expect(screen.getByText('91234567')).toBeTruthy();
    expect(screen.getByTestId('attachments').textContent).toBe('1');
  });

  it('Esc closes after the 220 ms exit animation', () => {
    const { onClose } = setup();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(220); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('backdrop click and the Close buttons close; clicks inside do not', () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText('Toyota Hiace'));
    act(() => { vi.advanceTimersByTime(300); });
    expect(onClose).not.toHaveBeenCalled();
    const [iconClose, footerClose] = screen.getAllByRole('button', { name: 'Close' });
    fireEvent.click(iconClose);
    act(() => { vi.advanceTimersByTime(220); });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(footerClose);
    act(() => { vi.advanceTimersByTime(220); });
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('dialog'));
    act(() => { vi.advanceTimersByTime(220); });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('"Edit in table" hands the job id to onEdit, then closes', () => {
    const { onClose, onEdit } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Edit in table/ }));
    expect(onEdit).toHaveBeenCalledWith('J1');
    expect(onClose).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(220); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('no Edit in table without onEdit', () => {
    setup({}, false);
    expect(screen.queryByRole('button', { name: /Edit in table/ })).toBeNull();
  });

  it('omits empty Address and Remarks rows', () => {
    setup({ address: null, remarks: '' });
    expect(screen.queryByText('Address', { exact: true })).toBeNull();
    expect(screen.queryByText('Remarks', { exact: true })).toBeNull();
  });

  it('shows long values in full (wrapping, never truncated)', () => {
    setup();
    const company = screen.getByText(JOB.company!);
    expect(company.className).toContain('[overflow-wrap:anywhere]');
    expect(document.body.innerHTML).not.toMatch(/\btruncate\b/);
  });

  it('missing values read as an em dash, not a hyphen', () => {
    setup({ retBy: null, rplVehLocation: '  ' });
    expect(screen.getAllByText('Not recorded').length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText('-')).toBeNull();
  });

  it('shows the status through StatusBadge with a readable label and the select tone', () => {
    setup({ status: 'READY_RETURN' });
    expect(screen.getByText('Ready return').className).toContain('--status-neutral-bg');
    cleanup();
    setup({ status: 'COMPLETED', taskStatus: 'TO_DO' });
    expect(screen.getByText('Completed').className).toContain('--status-success-bg');
    expect(screen.getByText('Task · To Do')).toBeTruthy();
  });

  it('labels and values are dt/dd pairs', () => {
    setup();
    const dts = [...document.querySelectorAll('dt')].map((d) => d.textContent);
    expect(dts).toContain('Company');
    expect(document.querySelectorAll('dd').length).toBe(dts.length);
  });
});
