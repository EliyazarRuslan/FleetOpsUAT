// @vitest-environment jsdom
/**
 * Characterization of production's inline Command Center job detail, run
 * before and after the record-detail presentation port (RecordHeader /
 * RecordSection / RecordField): inline edit and save, permission greying,
 * identity, history buttons and the Early Job toggle keep their behaviour.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { editFieldLabel, readOnlyFieldLabel } from '@/lib/format/fieldLabel';
import type { DetailingJob } from '../_lib/types';

const m = vi.hoisted(() => ({ editable: null as Set<string> | null }));
vi.mock('@/hooks/useEditableFields', () => ({ useEditableFields: () => m.editable }));
vi.mock('../_lib/jobActionLog', () => ({ logJobAction: vi.fn(async () => undefined) }));
vi.mock('./ClaimAllowanceCard', () => ({ default: () => <div data-testid="claim-card" /> }));
vi.mock('./job-detail/SameTripCard', () => ({ default: () => <div data-testid="same-trip" /> }));
vi.mock('./JobJourneyTimeline', () => ({ default: () => <div data-testid="journey" /> }));
vi.mock('./JobHistoryModal', () => ({ default: () => <div role="dialog" aria-label="Job history" /> }));
vi.mock('@/components/replacements/ReplacementHistoryModal', () => ({ default: ({ initialQuery }: { initialQuery: string }) => <div role="dialog" aria-label="Replacement history">{initialQuery}</div> }));
vi.mock('./job-detail/RunnerProgressSection', () => ({ default: () => <div data-testid="runner-progress" /> }));
vi.mock('./job-detail/VehicleReadingsPanel', () => ({ default: () => <div data-testid="readings" /> }));
vi.mock('./job-detail/CurrentMileageCell', () => ({ default: () => <span>12,345 km</span> }));
vi.mock('./job-detail/FailedHistory', () => ({ default: () => null }));
vi.mock('./job-detail/RescheduleControl', () => ({ default: () => <button type="button">Reschedule</button> }));
vi.mock('./early-jobs/EarlyJobToggle', () => ({ default: () => <button type="button">Early Job</button> }));
vi.mock('./job-detail/LookupEditCell', () => ({
  default: ({ field, value, disabled, jobId, onSave }: { field: string; value: string; disabled?: boolean; jobId: string; onSave: (id: string, k: string, v: string) => void }) => (
    <input aria-label={disabled ? `${field} lookup (read-only)` : `${field} lookup`} defaultValue={value} disabled={disabled} onBlur={(e) => onSave(jobId, field, e.target.value)} />
  ),
}));
vi.mock('./JobAttachments', () => ({ default: () => <div data-testid="attachments" /> }));
vi.mock('./WorkshopScopeEditor', () => ({
  default: (p: { canEditScopes: boolean }) => <div data-testid="scope-editor" data-can-edit={String(p.canEditScopes)} />,
}));

import JobDetailExpanded from './JobDetailExpanded';

const JOB = {
  id: 'J1', jobPic: 'Alice', username: 'Bob Tan', contactNumber: '91234567',
  vehicleNumber: 'SGB1234A', vehicleModel: 'Toyota Hiace', replacementVehicle: null, replacementVehicleModel: null,
  replacementDecision: null, backToBack: '', company: 'Acme Logistics Pte Ltd', address: '1 Kaki Bukit Road',
  jobTime: '09:30', jobScope: 'Polish', sendToWorkshop: 'WS A', workshopScopes: [], retBy: '', remarks: '',
  vehReplRemarks: '', actionTaken: null, rplVehLocation: null, userEmail: 'bob@acme.sg', detailId: 'D-1',
  status: 'PENDING', taskStatus: 'TO_DO', activeRunnerCount: 0, attendedBy: null, photoUrls: [],
} as unknown as DetailingJob;

function setup(job: Partial<DetailingJob> = {}, slotKey = '0930') {
  const handleSave = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  render(
    <QueryClientProvider client={client}>
      <JobDetailExpanded job={{ ...JOB, ...job } as DetailingJob} date="2026-11-02" slotKey={slotKey} slotLabel="0930 - 1000" handleSave={handleSave} setSendTarget={vi.fn()} />
    </QueryClientProvider>,
  );
  return { handleSave };
}

const EDIT_CELLS = ['username', 'contactNumber', 'vehicleModel', 'address', 'retBy', 'backToBack', 'userEmail', 'detailId'];

beforeEach(() => {
  m.editable = null;
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true }) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('JobDetailExpanded — identity', () => {
  it('shows plate, model, company, the status control and the sections', () => {
    setup();
    expect(screen.getAllByText('SGB1234A').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Toyota Hiace/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Acme Logistics Pte Ltd/).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('Status for SGB1234A').length).toBeGreaterThan(0);
    for (const title of ['Job details', 'Vehicle and notes']) expect(screen.getByRole('heading', { name: title })).toBeTruthy();
  });

  it('says "Not filed from the phone yet" for an empty Action taken and the Early Job toggle beside Job Time', () => {
    setup();
    expect(screen.getByText('Not filed from the phone yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Early Job' })).toBeTruthy();
  });
});

describe('JobDetailExpanded — inline edit and save', () => {
  it('every editable job field saves under its own key', () => {
    const { handleSave } = setup();
    for (const field of EDIT_CELLS) {
      fireEvent.click(screen.getByRole('button', { name: editFieldLabel(field) }));
      const input = screen.getByRole('textbox', { name: editFieldLabel(field) });
      fireEvent.change(input, { target: { value: `new-${field}` } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(handleSave).toHaveBeenLastCalledWith('J1', field, `new-${field}`);
    }
  });

  it('master-list fields (Job PIC, company) save through their lookups', () => {
    const { handleSave } = setup();
    const pic = screen.getByLabelText('jobPic lookup');
    fireEvent.change(pic, { target: { value: 'Carol' } });
    fireEvent.blur(pic);
    expect(handleSave).toHaveBeenLastCalledWith('J1', 'jobPic', 'Carol');
    const company = screen.getByLabelText('company lookup');
    fireEvent.change(company, { target: { value: 'Beta' } });
    fireEvent.blur(company);
    expect(handleSave).toHaveBeenLastCalledWith('J1', 'company', 'Beta');
  });

  it('remarks and veh repl remarks save on blur', () => {
    const { handleSave } = setup();
    for (const field of ['remarks', 'vehReplRemarks']) {
      fireEvent.click(screen.getByRole('button', { name: editFieldLabel(field) }));
      const area = screen.getByRole('textbox', { name: editFieldLabel(field) });
      fireEvent.change(area, { target: { value: `note ${field}` } });
      fireEvent.blur(area);
      expect(handleSave).toHaveBeenLastCalledWith('J1', field, `note ${field}`);
    }
  });
});

describe('JobDetailExpanded — permission denied', () => {
  it('greys every gated field and the scope editor when the role has no grants', () => {
    m.editable = new Set();
    setup();
    for (const field of EDIT_CELLS) expect(screen.getByLabelText(readOnlyFieldLabel(field))).toBeTruthy();
    expect(screen.getByLabelText('jobPic lookup (read-only)')).toBeTruthy();
    expect(screen.getByTestId('scope-editor').getAttribute('data-can-edit')).toBe('false');
  });

  it('a partial grant only unlocks the granted field', () => {
    m.editable = new Set(['retBy']);
    setup();
    expect(screen.getByRole('button', { name: editFieldLabel('retBy') })).toBeTruthy();
    expect(screen.getByLabelText(readOnlyFieldLabel('address'))).toBeTruthy();
  });
});

describe('JobDetailExpanded — related records', () => {
  it('History and Replacement history open their modals', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'View history for SGB1234A' }));
    expect(screen.getByRole('dialog', { name: 'Job history' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View replacement history for SGB1234A' }));
    expect(screen.getByRole('dialog', { name: 'Replacement history' }).textContent).toBe('SGB1234A');
  });
});

describe('JobDetailExpanded — flat layout', () => {
  it('splits the body into rule-divided detail columns (stacked until 80rem, then 3fr / 2fr — from CSS)', () => {
    setup();
    const cols = screen.getByRole('heading', { name: 'Job details' }).closest('.flat-cols');
    expect(cols).toBeTruthy();
    expect(cols?.classList.contains('flat-cols-detail')).toBe(true);
    expect(cols?.classList.contains('flat-cols-2')).toBe(false);
    expect(cols?.children).toHaveLength(2);
  });

  it('keeps the right column order: Vehicle and notes, Same trip, Claim and allowance', () => {
    setup();
    const vehicle = screen.getByRole('heading', { name: 'Vehicle and notes' });
    const sameTrip = screen.getByTestId('same-trip');
    const claim = screen.getByTestId('claim-card');
    const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(vehicle, sameTrip)).toBe(true);
    expect(before(sameTrip, claim)).toBe(true);
  });

  it('has no box wrapper around the detail', () => {
    setup();
    expect(document.querySelector('.cc-card, .cc-panel')).toBeNull();
  });
});
