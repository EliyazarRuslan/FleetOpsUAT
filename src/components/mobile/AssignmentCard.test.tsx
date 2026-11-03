// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssignmentCard as Card } from '@/lib/mobile/types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import AssignmentCard from './AssignmentCard';

afterEach(cleanup);

const early = (state: 'SCHEDULED' | 'ON_TIME', departedAt: string | null = null) =>
  ({ state, departedAt, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false });
const card = (earlyJob: ReturnType<typeof early> | null) =>
  ({ type: 'DETAILING', category: 'DETAILING', id: 'job-1', vehicleNumber: 'GBF7285T', earlyJob }) as unknown as Card;

describe('AssignmentCard — Early Job badge', () => {
  it('shows the $25 badge while the Early Job is scheduled', () => {
    render(<AssignmentCard assignment={card(early('SCHEDULED'))} />);
    expect(screen.getByText('$25 Early Job — depart before 08:30')).toBeTruthy();
  });

  it('hides it once departed, and on plain jobs', () => {
    render(<AssignmentCard assignment={card(early('ON_TIME', '2026-10-14T00:12:00.000Z'))} />);
    expect(screen.queryByText(/Early Job/)).toBeNull();
    cleanup();
    render(<AssignmentCard assignment={card(null)} />);
    expect(screen.queryByText(/Early Job/)).toBeNull();
  });
});

describe('AssignmentCard — Early Job tag is secondary', () => {
  it('keeps the one primary signal and adds the tag beside it', () => {
    render(<AssignmentCard assignment={card(early('SCHEDULED'))} queueState="needs-retry" />);
    expect(screen.getByText('$25 Early Job — depart before 08:30')).toBeTruthy();
    expect(screen.getAllByText(/Needs retry/).length).toBeGreaterThan(0);
  });

  it('shows no tag on a breakdown card', () => {
    const bd = { type: 'BREAKDOWN', category: 'BREAKDOWN', id: 'b1', vehicleNumber: 'X1', summary: 's', earlyJob: early('SCHEDULED') } as unknown as Card;
    render(<AssignmentCard assignment={bd} />);
    expect(screen.queryByText(/Early Job/)).toBeNull();
  });
});

