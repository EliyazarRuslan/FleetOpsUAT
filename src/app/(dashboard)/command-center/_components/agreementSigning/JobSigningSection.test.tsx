// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { stubLoadedImages } from './previewImageStub.testutil';
import type { JobSigning } from './types';

const m = vi.hoisted(() => ({
  data: null as unknown, isError: false, isFetching: false, refetch: vi.fn(), enabled: [] as boolean[],
  confirm: vi.fn(), cancel: vi.fn(), void: vi.fn(), retry: vi.fn(), replace: vi.fn(), toastError: vi.fn(),
}));
const mutation = (fn: ReturnType<typeof vi.fn>) => ({ mutate: fn, isPending: false });
vi.mock('./useJobSigning', () => ({
  useJobSigning: (_jobId: string, enabled: boolean) => {
    m.enabled.push(enabled);
    return {
      query: { data: m.data, isError: m.isError, isFetching: m.isFetching, refetch: m.refetch },
      confirm: mutation(m.confirm), cancel: mutation(m.cancel),
      voidSigning: mutation(m.void), retry: mutation(m.retry), replace: mutation(m.replace),
    };
  },
}));
vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: m.toastError } }));

import JobSigningSection from './JobSigningSection';

const a4 = { width: 595.44, height: 842.4, cropX: 0, cropY: 0, rotate: 0 };
const signing = (status: string, id = 's1'): JobSigning => ({
  active: {
    id, status, stampStatus: null, originalUrl: '/api/uploads/p1', originalFilename: 'Agreement.pdf', pageCount: 1,
    signPage: null, box: null, signerName: null, signerDesignation: null, signerId: null, witnessName: null, signedAt: null,
    signedUrl: null, unableReason: null, unableNote: null, voidReason: null, voidedAt: null, replacedById: null,
    createdAt: '2026-12-17T00:00:00Z',
  } as JobSigning['active'],
  history: [],
  placement: { pages: [a4], pageImageUrls: ['/p/1?v=s1'], defaultSignPage: 1, defaultBox: { x: 318, y: 570, w: 166, h: 110 } },
});
const tile = { photoId: 'p1', role: 'original' as const, signingId: 's1', status: 'awaiting' as const, stampStatus: null, signerName: null, unableReason: null, noOpenVisit: true, jobFailed: false };
const props = { jobId: 'JOB-1', tiles: [tile], canUpload: true, canVoid: true, placeRequest: null };
const ask = (seq: number, signingId = 's1') => ({ seq, signingId });

let unstub: () => void = () => {};
beforeEach(() => {
  vi.clearAllMocks();
  m.isError = false;
  m.isFetching = false;
  m.enabled = [];
  unstub = stubLoadedImages();
});
afterEach(() => {
  cleanup();
  unstub();
});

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
    rerender(<JobSigningSection {...props} placeRequest={ask(1)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(m.confirm).toHaveBeenCalledWith({ signPage: 1, box: { x: 318, y: 570, w: 166, h: 110 } }, expect.anything());
  });

  it('opens placement from Place signature box', () => {
    m.data = signing('placing');
    render(<JobSigningSection {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Place signature box' }));
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
  });

  it('waits for the newly uploaded signing before opening placement', () => {
    m.data = signing('placing', 's1');
    const { rerender } = render(<JobSigningSection {...props} placeRequest={ask(1, 's2')} />);
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    m.data = signing('placing', 's2');
    rerender(<JobSigningSection {...props} placeRequest={ask(1, 's2')} />);
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
  });

  it('ignores cached data once the query is disabled', () => {
    m.data = signing('placing');
    const { container } = render(<JobSigningSection {...props} tiles={[]} />);
    expect(m.enabled.at(-1)).toBe(false);
    expect(container).toBeEmptyDOMElement();
  });

  it('offers a retry when the signing fails to load', () => {
    m.data = undefined;
    m.isError = true;
    render(<JobSigningSection {...props} />);
    expect(screen.getByRole('alert')).toHaveTextContent("The rental agreement couldn't be loaded.");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(m.refetch).toHaveBeenCalled();
  });

  it('says why placement cannot open without page previews', () => {
    m.data = { ...signing('placing'), placement: null };
    const { rerender } = render(<JobSigningSection {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Place signature box' }));
    expect(m.toastError).toHaveBeenCalledWith(expect.stringContaining("couldn't be made"));
    rerender(<JobSigningSection {...props} placeRequest={ask(1)} />);
    expect(screen.getByRole('alert')).toHaveTextContent("couldn't be made");
    fireEvent.click(screen.getByRole('button', { name: 'Cancel signing' }));
    expect(m.cancel).toHaveBeenCalled();
  });

  it('warns when a refresh fails but keeps the last known signing', () => {
    m.data = signing('awaiting');
    m.isError = true;
    render(<JobSigningSection {...props} />);
    expect(screen.getByText('Awaiting signature — no open visit')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('may be out of date');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(m.refetch).toHaveBeenCalled();
  });

  it('opens placement for the replacement once it loads', () => {
    m.data = signing('awaiting');
    m.replace.mockImplementation((_file: File, opts: { onSuccess: (d: { id: string }) => void }) => opts.onSuccess({ id: 's2' }));
    const { rerender, container } = render(<JobSigningSection {...props} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['%PDF-'], 'new.pdf', { type: 'application/pdf' })] } });
    m.data = signing('placing', 's2');
    rerender(<JobSigningSection {...props} />);
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
  });
});
