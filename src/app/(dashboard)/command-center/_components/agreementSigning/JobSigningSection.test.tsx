// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { JobSigning } from './types';

const m = vi.hoisted(() => ({ data: null as unknown, confirm: vi.fn(), cancel: vi.fn(), void: vi.fn(), retry: vi.fn(), replace: vi.fn() }));
const mutation = (fn: ReturnType<typeof vi.fn>) => ({ mutate: fn, isPending: false });
vi.mock('./useJobSigning', () => ({
  useJobSigning: () => ({
    query: { data: m.data }, confirm: mutation(m.confirm), cancel: mutation(m.cancel),
    voidSigning: mutation(m.void), retry: mutation(m.retry), replace: mutation(m.replace),
  }),
}));
vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import JobSigningSection from './JobSigningSection';

const a4 = { width: 595.44, height: 842.4, cropX: 0, cropY: 0, rotate: 0 };
const signing = (status: string): JobSigning => ({
  active: {
    id: 's1', status, stampStatus: null, originalUrl: '/api/uploads/p1', originalFilename: 'Agreement.pdf', pageCount: 1,
    signPage: null, box: null, signerName: null, signerDesignation: null, signerId: null, witnessName: null, signedAt: null,
    signedUrl: null, unableReason: null, unableNote: null, voidReason: null, voidedAt: null, replacedById: null,
    createdAt: '2026-12-17T00:00:00Z',
  } as JobSigning['active'],
  history: [],
  placement: { pages: [a4], pageImageUrls: ['/p/1?v=s1'], defaultSignPage: 1, defaultBox: { x: 318, y: 570, w: 166, h: 110 } },
});
const tile = { photoId: 'p1', role: 'original' as const, signingId: 's1', status: 'awaiting' as const, stampStatus: null, signerName: null, unableReason: null, noOpenVisit: true, jobFailed: false };
const props = { jobId: 'JOB-1', tiles: [tile], canUpload: true, canVoid: true, placeRequest: 0 };

beforeEach(() => { vi.clearAllMocks(); });
afterEach(cleanup);

describe('JobSigningSection', () => {
  it('renders nothing without an active signing', () => {
    m.data = { active: null, history: [], placement: null };
    const { container } = render(<JobSigningSection {...props} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('uses the tile flags for the badge', () => {
    m.data = signing('awaiting');
    render(<JobSigningSection {...props} />);
    expect(screen.getByText('Awaiting signature — no open visit')).toBeInTheDocument();
  });

  it('opens placement when an upload asks, and confirms through the hook', () => {
    m.data = signing('placing');
    const { rerender } = render(<JobSigningSection {...props} />);
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    rerender(<JobSigningSection {...props} placeRequest={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(m.confirm).toHaveBeenCalledWith({ signPage: 1, box: { x: 318, y: 570, w: 166, h: 110 } }, expect.anything());
  });

  it('opens placement from Place signature box', () => {
    m.data = signing('placing');
    render(<JobSigningSection {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Place signature box' }));
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
  });
});
