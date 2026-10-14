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
