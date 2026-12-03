// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CreateJobModal from './CreateJobModal';
import JobFormBody from './create-job/JobFormBody';
import ScheduleSection from './create-job/ScheduleSection';
import { ContractRecallRail, FleetSnapshotRail, type FleetInfo } from './FleetRecordRails';

// The modal's side lookups (roster, job types, workshops, fleet autofill) are not under test.
vi.mock('../_lib/useCurrentUserName', () => ({ useCurrentUserName: () => 'Test User' }));
vi.mock('../_lib/useJobTypes', () => ({ useJobTypes: () => [] }));
vi.mock('../_lib/useWorkshops', () => ({ useWorkshops: () => [] }));
vi.mock('../_lib/useCcrRoster', () => ({ useCcrRoster: () => [] }));
vi.mock('../_lib/useFleetAutofill', () => ({
  useFleetAutofill: () => ({ lookupState: 'idle', fleetInfo: null, lookupVehicle: vi.fn() }),
}));
vi.mock('@/components/ui/form/LookupCombobox', () => ({
  default: ({ id, label }: { id: string; label: string }) => <label htmlFor={id}>{label}<input id={id} /></label>,
}));

const FLEET = Object.fromEntries(
  ['intervalMonths', 'intervalKm', 'nextServicingDate', 'dueMonth', 'dueYear', 'ltaOpenDate', 'ltaDueDate', 'vepInstall',
    'obuNumber', 'regDate', 'avpDueDate', 'dpsFmp', 'workshop', 'lastServicingDate', 'lastServicingMileage',
    'nextServicingMileage', 'servicingAppBooked', 'warrantyRemarks', 'vehicleRecall', 'noReplClause', 'recallCampaign',
    'dateOfRecall', 'picContract', 'company'].map((k) => [k, null]),
) as unknown as FleetInfo;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function sectionOf(name: string) {
  return screen.getByRole('heading', { name }).closest('section') as HTMLElement;
}

describe('Add job form — boxed by default (Recovery & Breakdown), flat on Command Center', () => {
  it('Recovery page (no layout): CreateJobModal keeps the card sections on the tinted body', () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CreateJobModal date="2026-12-03" pics={[]} breakdownFlow onClose={vi.fn()} onCreated={vi.fn()} />
      </QueryClientProvider>,
    );
    for (const name of ['Vehicle', 'Schedule', 'Customer', 'Job details', 'Assignment']) {
      const sec = sectionOf(name);
      expect(sec.className, name).toBe('card p-5');
      expect(screen.getByRole('heading', { name }).className, name).toBe('crm-heading');
    }
    const body = sectionOf('Vehicle').parentElement as HTMLElement;
    expect(body.className).toBe('min-w-0 flex-1 space-y-4');
    expect(body.closest('form')?.firstElementChild?.className).toBe('bg-[var(--color-muted-bg)] px-4 py-4 sm:px-6 sm:py-5');
  });

  it('Command Center (layout="flat"): CreateJobModal renders rule-split sections', () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CreateJobModal date="2026-12-03" pics={[]} layout="flat" onClose={vi.fn()} onCreated={vi.fn()} />
      </QueryClientProvider>,
    );
    for (const name of ['Vehicle', 'Schedule', 'Customer', 'Job details', 'Assignment']) {
      const sec = sectionOf(name);
      expect(sec.className, name).not.toContain('card');
      expect(sec.className, name).toContain('py-5');
    }
    expect((sectionOf('Vehicle').parentElement as HTMLElement).className).toContain('divide-y');
  });

  it('a section without layout keeps the old card grid spacing; with flat it tightens', () => {
    render(<ScheduleSection form={{}} set={vi.fn()} breakdownFlow />);
    expect(sectionOf('Schedule').querySelector('.grid')?.className).toContain('mt-4');
    cleanup();
    render(<ScheduleSection form={{}} set={vi.fn()} breakdownFlow layout="flat" />);
    expect(sectionOf('Schedule').querySelector('.grid')?.className).toContain('mt-3');
  });

  it('fleet rails: card boxes by default, ruled columns on flat', () => {
    render(
      <JobFormBody fleetInfo={FLEET} plate="SBA1A">
        <p>body</p>
      </JobFormBody>,
    );
    expect(sectionOf('Contract & Recall').className).toBe('card p-5');
    expect(screen.getByRole('heading', { name: 'SBA1A' }).parentElement?.className).toBe('card p-5');
    cleanup();
    render(
      <>
        <ContractRecallRail info={FLEET} layout="flat" />
        <FleetSnapshotRail info={FLEET} plate="SBA1A" layout="flat" />
      </>,
    );
    expect(sectionOf('Contract & Recall').className).not.toContain('card');
    expect(sectionOf('Contract & Recall').closest('aside')?.className).toContain('border-r');
    expect(screen.getByRole('heading', { name: 'SBA1A' }).closest('aside')?.className).toContain('border-l');
  });
});
