// @vitest-environment jsdom
/**
 * Characterization of the inline Command Center job detail. Written against
 * the pre-refactor markup and kept green through the record-detail
 * presentation change: inline edit, save, cancel/reopen, permission greying
 * and every operational callback must keep their exact payloads.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DetailingJob } from '../_lib/types';

const m = vi.hoisted(() => ({
  editable: null as Set<string> | null,
  logJobAction: vi.fn(async () => undefined),
}));
vi.mock('@/hooks/useEditableFields', () => ({ useEditableFields: () => m.editable }));
vi.mock('../_lib/jobActionLog', () => ({ logJobAction: m.logJobAction }));
vi.mock('./ClaimAllowanceCard', () => ({ default: () => <div data-testid="claim-card" /> }));
vi.mock('./JobJourneyTimeline', () => ({ default: () => <div data-testid="journey" /> }));
vi.mock('./JobHistoryModal', () => ({ default: ({ onClose }: { onClose: () => void }) => <div role="dialog" aria-label="Job history"><button type="button" onClick={onClose}>close history</button></div> }));
vi.mock('@/components/replacements/ReplacementHistoryModal', () => ({ default: ({ initialQuery }: { initialQuery: string }) => <div role="dialog" aria-label="Replacement history">{initialQuery}</div> }));
vi.mock('./job-detail/RunnerProgressSection', () => ({ default: () => <div data-testid="runner-progress" /> }));
vi.mock('./job-detail/VehicleReadingsPanel', () => ({ default: () => <div data-testid="readings" /> }));
vi.mock('./job-detail/CurrentMileageCell', () => ({ default: () => <span>12,345 km</span> }));
vi.mock('./job-detail/FailedHistory', () => ({ default: () => null }));
vi.mock('./job-detail/RescheduleControl', () => ({ default: () => <button type="button">Reschedule</button> }));
vi.mock('./JobAttachments', () => ({ default: () => <div data-testid="attachments" /> }));
vi.mock('./WorkshopScopeEditor', () => ({
  default: (p: { onSendJob: (pair: { workshop: string; scope: string; ccr?: string }, i: number) => void; onReadyToReturn: () => void; onSave: (id: string, k: string, v: string) => void; jobId: string; canEditScopes: boolean; assignBlockedReason: string | null; assignLabel: string }) => (
    <div data-testid="scope-editor" data-can-edit={String(p.canEditScopes)} data-blocked={p.assignBlockedReason ?? ''} data-label={p.assignLabel}>
      <button type="button" onClick={() => p.onSendJob({ workshop: 'WS A', scope: 'Polish', ccr: 'ccr1' }, 0)}>send pair</button>
      <button type="button" onClick={() => p.onReadyToReturn()}>ready pair</button>
      <button type="button" onClick={() => p.onSave(p.jobId, 'workshopScopes', '[]')}>save scopes</button>
    </div>
  ),
}));

import JobDetailExpanded from './JobDetailExpanded';

const JOB = {
  id: 'J1', sn: 1, jobType: null, pitstopOrderId: null,
  jobPic: 'Alice', username: 'Bob Tan', contactNumber: '91234567',
  vehicleNumber: 'SGB1234A', vehicleModel: 'Toyota Hiace',
  replacementVehicle: null, replacementVehicleModel: null, replacementDecision: null,
  backToBack: '', company: 'Acme Logistics Pte Ltd', address: '1 Kaki Bukit Road', jobTime: '09:30', jobScope: 'Polish',
  sendToWorkshop: 'WS A', workshopScopes: [], pickUpBy: null, retBy: '', remarks: '', vehReplRemarks: '', actionTaken: null,
  rplVehLocation: null, userEmail: 'bob@acme.sg', detailId: 'D-1', detailLink: null, jobTiming: null, jobCreationDate: null,
  dateOfActualDetail: null, status: 'PENDING', taskStatus: 'TO_DO', activeRunnerCount: 0, attendedBy: null, photoUrls: [],
} as unknown as DetailingJob;

function setup(job: Partial<DetailingJob> = {}, slotKey = '0930') {
  const handleSave = vi.fn();
  const setSendTarget = vi.fn();
  const j = { ...JOB, ...job } as DetailingJob;
  render(<JobDetailExpanded job={j} date="2026-11-02" slotKey={slotKey} slotLabel="0930 - 1000" handleSave={handleSave} setSendTarget={setSendTarget} />);
  return { handleSave, setSendTarget, job: j };
}

const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true }) }));
beforeEach(() => {
  vi.clearAllMocks();
  m.editable = null;
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('JobDetailExpanded — identity', () => {
  it('shows plate, model, company and the status control', () => {
    setup();
    expect(screen.getAllByText('SGB1234A').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Toyota Hiace/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Acme Logistics Pte Ltd/).length).toBeGreaterThan(0);
    expect((screen.getByRole('combobox', { name: 'Status for SGB1234A' }) as HTMLSelectElement).value).toBe('PENDING');
    for (const title of ['Job Details', 'Vehicle & Notes', 'Job Journey']) expect(screen.getByRole('heading', { name: title })).toBeTruthy();
  });

  it('keeps a READY_RETURN option so the select never misreports', () => {
    setup({ status: 'READY_RETURN' });
    expect((screen.getByRole('combobox', { name: 'Status for SGB1234A' }) as HTMLSelectElement).value).toBe('READY_RETURN');
  });

  it('keeps "— not filed from mobile yet" for an empty Action Taken', () => {
    setup();
    expect(screen.getByText('— not filed from mobile yet')).toBeTruthy();
  });
});

describe('JobDetailExpanded — inline edit and save', () => {
  it('status select stages the new status', () => {
    const { handleSave } = setup();
    fireEvent.change(screen.getByRole('combobox', { name: 'Status for SGB1234A' }), { target: { value: 'COMPLETED' } });
    expect(handleSave).toHaveBeenCalledWith('J1', 'status', 'COMPLETED');
  });

  it('EditCell (company) saves on blur; Escape cancels; reopen starts from stored value', () => {
    const { handleSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit company' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit company' }), { target: { value: 'Draft' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Edit company' }), { key: 'Escape' });
    expect(handleSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Edit company' }));
    const input = screen.getByRole('textbox', { name: 'Edit company' }) as HTMLInputElement;
    expect(input.value).toBe('Acme Logistics Pte Ltd');
    fireEvent.change(input, { target: { value: 'Acme Pte Ltd ' } });
    fireEvent.blur(input);
    expect(handleSave).toHaveBeenCalledWith('J1', 'company', 'Acme Pte Ltd');
  });

  it('every editable job field saves under its own key', () => {
    const { handleSave } = setup();
    for (const field of ['jobPic', 'username', 'contactNumber', 'vehicleModel', 'address', 'retBy', 'backToBack', 'userEmail', 'detailId']) {
      fireEvent.click(screen.getByRole('button', { name: `Edit ${field}` }));
      const input = screen.getByRole('textbox', { name: `Edit ${field}` });
      fireEvent.change(input, { target: { value: `new-${field}` } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(handleSave).toHaveBeenLastCalledWith('J1', field, `new-${field}`);
    }
  });

  it('opening an editor on an empty value seeds an empty draft', () => {
    setup({ backToBack: '', remarks: null });
    fireEvent.click(screen.getByRole('button', { name: 'Edit backToBack' }));
    expect((screen.getByRole('textbox', { name: 'Edit backToBack' }) as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Edit remarks' }));
    expect((screen.getByRole('textbox', { name: 'Edit remarks' }) as HTMLTextAreaElement).value).toBe('');
  });

  it('a fleet #N/A model seeds the raw #N/A in the editor', () => {
    const { handleSave } = setup({ vehicleModel: '#N/A' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit vehicleModel' }));
    const input = screen.getByRole('textbox', { name: 'Edit vehicleModel' }) as HTMLInputElement;
    expect(input.value).toBe('#N/A');
    fireEvent.blur(input);
    expect(handleSave).not.toHaveBeenCalled();
  });

  it('EditArea remarks and vehReplRemarks save on blur', () => {
    const { handleSave } = setup();
    for (const field of ['remarks', 'vehReplRemarks']) {
      fireEvent.click(screen.getByRole('button', { name: `Edit ${field}` }));
      const area = screen.getByRole('textbox', { name: `Edit ${field}` });
      fireEvent.change(area, { target: { value: 'a\nb' } });
      fireEvent.blur(area);
      expect(handleSave).toHaveBeenLastCalledWith('J1', field, 'a\nb');
    }
  });

  it('TimeCell saves HH:MM on blur', () => {
    const { handleSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit jobTime' }));
    const input = screen.getByLabelText('Edit jobTime');
    fireEvent.change(input, { target: { value: '11:30' } });
    fireEvent.blur(input);
    expect(handleSave).toHaveBeenCalledWith('J1', 'jobTime', '11:30');
  });
});

describe('JobDetailExpanded — lifecycle', () => {
  it('Reopen stages PENDING for a completed job', () => {
    const { handleSave } = setup({ status: 'COMPLETED' });
    fireEvent.click(screen.getByRole('button', { name: /Reopen job SGB1234A/ }));
    expect(handleSave).toHaveBeenCalledWith('J1', 'status', 'PENDING');
  });

  it('Reopen is disabled for an open job; Cancel is disabled for a completed one', () => {
    setup();
    expect((screen.getByRole('button', { name: /Reopen job SGB1234A/ }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    setup({ status: 'COMPLETED' });
    expect((screen.getByRole('button', { name: /Cancel job SGB1234A/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Cancel asks for a reason, stages CANCELLED and logs it; no revoke without an active link', () => {
    const { handleSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Cancel job SGB1234A/ }));
    const dialog = screen.getByRole('dialog', { name: 'Cancel job SGB1234A?' });
    fireEvent.change(dialog.querySelector('textarea')!, { target: { value: 'Customer called off' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel job' }));
    expect(handleSave).toHaveBeenCalledWith('J1', 'status', 'CANCELLED');
    expect(m.logJobAction).toHaveBeenCalledWith('J1', 'JOB_CANCELLED', 'Customer called off', 'SGB1234A');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Cancel job SGB1234A?' })).toBeNull();
  });

  it('Cancel with an active runner link also revokes it', () => {
    setup({ activeRunnerCount: 2 });
    fireEvent.click(screen.getByRole('button', { name: /Cancel job SGB1234A/ }));
    const dialog = screen.getByRole('dialog', { name: 'Cancel job SGB1234A?' });
    fireEvent.change(dialog.querySelector('textarea')!, { target: { value: 'No longer needed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel job' }));
    expect(fetchMock).toHaveBeenCalledWith('/api/runner/revoke', expect.objectContaining({ method: 'POST', body: JSON.stringify({ jobId: 'J1', mode: 'CANCEL' }) }));
  });

  it('dismissing the reason dialog changes nothing', () => {
    const { handleSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Cancel job SGB1234A/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(handleSave).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Cancel job SGB1234A?' })).toBeNull();
  });
});

describe('JobDetailExpanded — operational callbacks', () => {
  it('workshop scope editor: assign, ready-to-return and scope save', () => {
    const { handleSave, setSendTarget, job } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'send pair' }));
    expect(setSendTarget).toHaveBeenCalledWith({ job, timeSlot: '0930', scope: 'WS A — Polish', pairIndex: 0, currentCcr: 'ccr1' });
    fireEvent.click(screen.getByRole('button', { name: 'ready pair' }));
    expect(handleSave).toHaveBeenCalledWith('J1', 'status', 'READY_RETURN');
    fireEvent.click(screen.getByRole('button', { name: 'save scopes' }));
    expect(handleSave).toHaveBeenCalledWith('J1', 'workshopScopes', '[]');
  });

  it('breakdown lane switches the editor to SRT and drops the CCR assign gate', () => {
    setup({ replacementDecision: 'NEEDED' }, 'BREAKDOWN');
    const editor = screen.getByTestId('scope-editor');
    expect(editor.dataset.label).toBe('SRT');
    expect(editor.dataset.blocked).toBe('');
  });

  it('History and Repl. History open their modals', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'View history for SGB1234A' }));
    expect(screen.getByRole('dialog', { name: 'Job history' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'close history' }));
    expect(screen.queryByRole('dialog', { name: 'Job history' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View replacement history for SGB1234A' }));
    expect(screen.getByRole('dialog', { name: 'Replacement history' }).textContent).toBe('SGB1234A');
  });
});

describe('JobDetailExpanded — permission denied', () => {
  it('greys every gated field and the scope editor when the role has no grants', () => {
    m.editable = new Set();
    setup();
    for (const field of ['jobPic', 'company', 'username', 'contactNumber', 'vehicleModel', 'jobTime', 'address', 'retBy', 'backToBack', 'userEmail', 'detailId', 'remarks', 'vehReplRemarks']) {
      expect(screen.getByLabelText(`${field} (read-only)`), field).toBeTruthy();
      expect(screen.queryByRole('button', { name: `Edit ${field}` }), field).toBeNull();
    }
    expect(screen.getByTestId('scope-editor').dataset.canEdit).toBe('false');
  });

  it('a partial grant only unlocks the granted field', () => {
    m.editable = new Set(['remarks']);
    setup();
    expect(screen.getByRole('button', { name: 'Edit remarks' })).toBeTruthy();
    expect(screen.getByLabelText('company (read-only)')).toBeTruthy();
  });
});

describe('JobDetailExpanded — presentation', () => {
  it('identity header: eyebrow per lane, status badge in the select tone', () => {
    setup();
    expect(screen.getByRole('heading', { level: 3, name: 'SGB1234A' })).toBeTruthy();
    expect(screen.getByText('Detailing Job')).toBeTruthy();
    expect(screen.getByText('Pending', { selector: 'span' }).className).toContain('--status-neutral-bg');
    cleanup();
    setup({ status: 'READY_RETURN' }, 'BREAKDOWN');
    expect(screen.getByText('Recovery Job')).toBeTruthy();
    expect(screen.getByText('Ready return')).toBeTruthy();
  });

  it('empty values show an em dash with a spoken name', () => {
    setup({ backToBack: '', replacementVehicleModel: null });
    expect(screen.getByRole('button', { name: 'Edit backToBack' }).textContent).toBe('—Not recorded');
    expect(screen.getAllByText('Not recorded').length).toBeGreaterThan(2);
  });

  it('long editable values wrap', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Edit company' }).className).toContain('[overflow-wrap:anywhere]');
  });

  it('mounts no section nav (spec D4)', () => {
    setup();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
  });

  it('header context drops fleet #N/A model and company', () => {
    setup({ vehicleModel: '#N/A', company: ' #n/a ' });
    expect(screen.queryByTestId('record-header-context')).toBeNull();
    cleanup();
    setup({ vehicleModel: '#N/A' });
    expect(screen.getByTestId('record-header-context').textContent).toBe('Acme Logistics Pte Ltd');
  });
});
