/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import type { ComponentProps, ReactNode } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';
import AssignmentsBody from './AssignmentsBody';

const queue = { items: [] as QueuedItem[] };

vi.mock('@/lib/offline/useOfflineQueue', () => ({
  useOfflineQueue: () => ({ items: queue.items, online: true, pending: queue.items.length, failed: 0, storageError: false }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: ComponentProps<'a'> & { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const job = (id: string, over: Partial<DetailingCard> = {}): AssignmentCard =>
  ({
    type: 'DETAILING',
    category: 'DETAILING',
    id,
    dispatchId: `D-${id}`,
    timeSlot: 'AM',
    detailNo: null,
    jobRef: null,
    vehicleNumber: `PLATE-${id}`,
    vehicleModel: 'Hilux',
    addressOfDetail: '1 Main Rd',
    purposeOfDetail: 'Servicing',
    detailDate: '2026-10-13',
    startTime: null,
    dispatchedAt: '2026-10-13',
    visitStarted: false,
    workshopPairs: [],
    ...over,
  }) as AssignmentCard;

type Props = ComponentProps<typeof AssignmentsBody>;
const props = (over: Partial<Props> = {}): Props => ({
  tab: 'active',
  isLoading: false,
  isError: false,
  errorMessage: '',
  assignments: [],
  completedGroups: [],
  shownCount: 0,
  filtersActive: false,
  checkedAt: Date.now(),
  online: true,
  onRefresh: vi.fn(),
  onClearFilters: vi.fn(),
  onShowTab: vi.fn(),
  ...over,
});

beforeEach(() => {
  queue.items = [];
});

afterEach(() => {
  cleanup();
});

describe('AssignmentsBody — honest states', () => {
  it('empty + online + loaded → up to date, with last-checked time and a secondary destination', () => {
    render(<AssignmentsBody {...props()} />);
    expect(screen.getByText("You're up to date — no jobs assigned right now")).toBeInTheDocument();
    expect(screen.getByText(/^Last checked /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'See finished visits' })).toBeInTheDocument();
  });

  it('a failed request is never "up to date"', () => {
    render(<AssignmentsBody {...props({ isError: true, errorMessage: 'Network down', assignments: undefined })} />);
    expect(screen.queryByText(/up to date/)).toBeNull();
    expect(screen.getByText("Couldn't load your jobs")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('offline with nothing cached is not "up to date" either', () => {
    render(<AssignmentsBody {...props({ online: false })} />);
    expect(screen.queryByText(/up to date/)).toBeNull();
    expect(screen.getByText("Can't check for jobs while offline")).toBeInTheDocument();
  });

  it('a failed refresh keeps cached jobs with a stale notice', () => {
    render(<AssignmentsBody {...props({ isError: true, assignments: [job('a')] })} />);
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't refresh — showing jobs from your last check.");
    expect(screen.getByRole('button', { name: 'PLATE-a, open job' })).toBeInTheDocument();
  });
});

describe('AssignmentsBody — ordering', () => {
  it('Continue your visit comes first when a visit is started', () => {
    render(
      <AssignmentsBody
        {...props({ assignments: [job('a', { startTime: '08:00' }), job('b', { visitStarted: true })] })}
      />,
    );
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe('Continue your visit');
    expect(headings).not.toContain('Next up');
    const continueSection = screen.getByRole('region', { name: 'Continue your visit' });
    expect(within(continueSection).getByRole('button', { name: 'Continue visit' })).toBeInTheDocument();
    expect(within(continueSection).getByText('PLATE-b')).toBeInTheDocument();
  });

  it('otherwise Next up is the earliest scheduled job, with the reason', () => {
    render(
      <AssignmentsBody
        {...props({ assignments: [job('late', { startTime: '15:00' }), job('early', { startTime: '09:00' })] })}
      />,
    );
    const next = screen.getByRole('region', { name: 'Next up' });
    expect(within(next).getByText('PLATE-early')).toBeInTheDocument();
    expect(within(next).getByText(/Earliest scheduled/)).toBeInTheDocument();
  });

  it('queued work on a job is "Saved on this phone", never submitted', () => {
    queue.items = [
      { id: 'q', url: '/x', method: 'POST', body: { dispatchId: 'D-a' }, kind: 'detailing-report', createdAt: 1 },
    ];
    render(<AssignmentsBody {...props({ assignments: [job('a')] })} />);
    expect(screen.getByText('Saved on this phone')).toBeInTheDocument();
    expect(screen.queryByText(/Submitted/)).toBeNull();
  });
});
