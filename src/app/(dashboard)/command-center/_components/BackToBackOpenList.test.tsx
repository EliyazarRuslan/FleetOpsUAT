// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackToBackOfficeRow } from '@/lib/backToBack/office';
import BackToBackOpenList from './BackToBackOpenList';

afterEach(cleanup);

const row = (over: Partial<BackToBackOfficeRow> = {}): BackToBackOfficeRow => ({
  id: 77, sourceJobId: 'job-r', sourcePairSeq: 2, bJobId: 'job-b', customerVehicle: 'SNB1234A', plannedVehicle: 'SKA5678B',
  actualVehicle: 'SKC9012C', customerCode: null, company: 'Acme Pte Ltd', reason: 'NOT_ON_SITE', reasonText: null, remark: null,
  photoUrl: null, gpsLat: null, gpsLng: null, createdByMobileUserId: 'mu', createdByName: 'Ravi', createdAt: null,
  status: 'OPEN', closedHow: null, closedAt: null, closedBy: null, chainRootId: null, undoneAt: null, undoneBy: null,
  undoReason: null, daysPending: 1, sourceJobStatus: null, sourceJobRef: null, bJobStatus: 'COMPLETED', bJobRef: null,
  bJobClosed: true, ...over,
});

describe('BackToBackOpenList', () => {
  it('lists every open row with links to both jobs, flagging a closed B job', () => {
    render(<BackToBackOpenList rows={[row(), row({ id: 78, sourceJobId: 'job-2', bJobId: 'job-3', bJobClosed: false, daysPending: 4 })]} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getAllByText('B job closed — confirm A')).toHaveLength(1);
    expect(screen.getByText('4 days')).toBeTruthy();
    expect(screen.getAllByText('Pending reschedule')).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'SNB1234A job' })[0].getAttribute('href')).toBe('/command-center?job=job-r');
    expect(screen.getAllByRole('link', { name: 'SKC9012C job' })[1].getAttribute('href')).toBe('/command-center?job=job-3');
  });

  it('clears the Needs-you filter before opening either job', () => {
    const onOpenJob = vi.fn();
    render(<BackToBackOpenList rows={[row()]} onOpenJob={onOpenJob} />);
    fireEvent.click(screen.getByRole('link', { name: 'SNB1234A job' }));
    fireEvent.click(screen.getByRole('link', { name: 'SKC9012C job' }));
    expect(onOpenJob).toHaveBeenCalledTimes(2);
  });

  it('says so when nothing is open', () => {
    render(<BackToBackOpenList rows={[]} />);
    expect(screen.getByText('No open Back-To-Back.')).toBeTruthy();
  });
});
