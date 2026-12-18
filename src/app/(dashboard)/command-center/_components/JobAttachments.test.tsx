// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const t = vi.hoisted(() => ({ flag: true, success: vi.fn(), warning: vi.fn(), error: vi.fn() }));

vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canDo: () => true }) }));
vi.mock('@/lib/agreementSigning/flag', () => ({ agreementSigningEnabledInBrowserBundle: () => t.flag }));
vi.mock('@/components/ui/Toast', () => ({ toast: { success: t.success, warning: t.warning, error: t.error } }));
vi.mock('./agreementSigning/JobSigningSection', () => ({
  default: ({ placeRequest }: { placeRequest: { seq: number; signingId: string } | null }) => (
    <p data-testid="signing-section">{placeRequest ? `${placeRequest.seq}:${placeRequest.signingId}` : 'none'}</p>
  ),
}));
type TileProps = {
  urls: string[]; children?: React.ReactNode;
  hideRemove?: (url: string) => boolean; renderTileExtra?: (url: string) => React.ReactNode;
};
vi.mock('@/components/ui/case/CaseAttachments', () => ({
  default: ({ urls, children, hideRemove, renderTileExtra }: TileProps) => (
    <div>
      <ul aria-label="Tiles">
        {urls.map(url => (
          <li key={url} data-testid={`tile-${url}`}>
            {hideRemove?.(url) ? 'locked' : 'removable'}
            {renderTileExtra?.(url)}
          </li>
        ))}
      </ul>
      {children}
    </div>
  ),
}));

import JobAttachments from './JobAttachments';

const pdf = (name: string) => new File(['%PDF-'], name, { type: 'application/pdf', lastModified: 1 });
const png = (name: string) => new File(['x'], name, { type: 'image/png', lastModified: 1 });
const fetchMock = vi.fn();

function renderCard(props: Partial<Parameters<typeof JobAttachments>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <JobAttachments jobId="JOB-1" urls={[]} workshopScopes={null} signingEligible {...props} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add attachments' }));
}

function drop(files: File[]) {
  const panel = screen.getByText('Drag files here').closest('[data-drag]') as HTMLElement;
  fireEvent.drop(panel, { dataTransfer: { types: ['Files'], files } });
}

const signBoxes = () => screen.queryAllByRole('checkbox', { name: 'Customer signs this on the CCR phone' });
const created = (body: object) => ({ ok: true, status: 201, json: async () => body });

beforeEach(() => {
  t.flag = true;
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockResolvedValue(created({ success: true, data: { added: 2 } }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('JobAttachments add panel', () => {
  it('opens the drop panel from Add attachments and lists dropped files', () => {
    renderCard();
    expect(screen.getByRole('button', { name: 'Add attachments' })).toHaveAttribute('aria-expanded', 'true');
    drop([pdf('a.pdf'), png('b.png')]);
    expect(screen.getByRole('list', { name: 'Files to upload' })).toHaveTextContent('a.pdf');
    expect(screen.getByRole('button', { name: 'Upload 2 files' })).toBeEnabled();
  });

  it('offers signing for a .PDF drop with no MIME type', () => {
    renderCard();
    drop([new File(['%PDF-'], 'scan.PDF'), png('wrong.pdf')]);
    expect(signBoxes()).toHaveLength(1);
  });

  it('offers signing on PDFs only, and one PDF at a time', () => {
    renderCard();
    drop([pdf('a.pdf'), png('b.png'), pdf('c.pdf')]);
    const [first, second] = signBoxes();
    expect(signBoxes()).toHaveLength(2);
    fireEvent.click(first);
    fireEvent.click(second);
    expect(first).not.toBeChecked();
    expect(second).toBeChecked();
  });

  it('hides the tickbox when the flag is off', () => {
    t.flag = false;
    renderCard();
    drop([pdf('a.pdf')]);
    expect(signBoxes()).toHaveLength(0);
  });

  it('hides the tickbox on a job that is not Open Rental', () => {
    renderCard({ signingEligible: false });
    drop([pdf('a.pdf')]);
    expect(signBoxes()).toHaveLength(0);
  });

  it('hides the tickbox while the job already has an active signing', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true, json: async () => ({ success: true, data: [], signings: [{ signingId: 's1', status: 'awaiting' }] }),
    });
    renderCard({ urls: ['/api/uploads/photo1'] });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/detailing/JOB-1/attachments'));
    drop([pdf('a.pdf')]);
    await waitFor(() => expect(signBoxes()).toHaveLength(0));
  });

  it('sends signFlags with the ticked index', async () => {
    renderCard();
    drop([png('b.png'), pdf('a.pdf')]);
    fireEvent.click(signBoxes()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Upload 2 files' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(form.getAll('files')).toHaveLength(2);
    expect(form.get('signFlags')).toBe('[1]');
  });

  it('keeps the tick on the same PDF when an earlier file is removed', async () => {
    renderCard();
    drop([png('b.png'), pdf('a.pdf')]);
    fireEvent.click(signBoxes()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove b.png' }));
    expect(signBoxes()[0]).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect((fetchMock.mock.calls[0][1].body as FormData).get('signFlags')).toBe('[0]');
  });

  it('sends no signFlags when nothing is ticked', async () => {
    renderCard();
    drop([pdf('a.pdf')]);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect((fetchMock.mock.calls[0][1].body as FormData).has('signFlags')).toBe(false);
  });

  it('asks the signing section to open placement once signing starts', async () => {
    fetchMock.mockResolvedValue(created({ success: true, data: { added: 1 }, signing: { id: 's1', status: 'placing' } }));
    renderCard();
    expect(screen.getByTestId('signing-section')).toHaveTextContent('none');
    drop([pdf('a.pdf')]);
    fireEvent.click(signBoxes()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(screen.getByTestId('signing-section')).toHaveTextContent('1:s1'));
  });

  it('hides Remove on a signing\'s files until voided, and badges them', async () => {
    const tile = (photoId: string, signingId: string, status: string) => ({
      photoId, role: 'original', signingId, status, stampStatus: null, signerName: null, unableReason: null, noOpenVisit: false, jobFailed: false,
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: [], signings: [tile('p1', 's1', 'awaiting'), tile('p2', 's0', 'voided')] }),
    });
    renderCard({ urls: ['/api/uploads/p1', '/api/uploads/p2', '/api/uploads/p3'] });
    await waitFor(() => expect(screen.getByTestId('tile-/api/uploads/p3')).toHaveTextContent('removable'));
    expect(screen.getByTestId('tile-/api/uploads/p1')).toHaveTextContent('locked');
    expect(screen.getByTestId('tile-/api/uploads/p1')).toHaveTextContent('Awaiting');
    expect(screen.getByTestId('tile-/api/uploads/p2')).toHaveTextContent('removable');
    expect(screen.getByTestId('tile-/api/uploads/p2')).toHaveTextContent('Voided');
  });

  it('holds Remove on web uploads while the listing loads', () => {
    fetchMock.mockReturnValueOnce(new Promise(() => {}));
    renderCard({ urls: ['/api/uploads/p1', '/uploads/mobile.jpg'] });
    expect(screen.getByTestId('tile-/api/uploads/p1')).toHaveTextContent('locked');
    expect(screen.getByTestId('tile-/uploads/mobile.jpg')).toHaveTextContent('removable');
  });

  it('leaves the signing section out when the flag is off', () => {
    t.flag = false;
    renderCard();
    expect(screen.queryByTestId('signing-section')).not.toBeInTheDocument();
  });

  it('warns when the files uploaded but signing could not start', async () => {
    fetchMock.mockResolvedValue(created({
      success: true, data: { added: 1 },
      signing: { error: { code: 'AGREEMENT_SIGN_NOT_SCANNED', message: 'Only scanned PDFs can be signed on the phone for now.' } },
    }));
    renderCard();
    drop([pdf('a.pdf')]);
    fireEvent.click(signBoxes()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(t.warning).toHaveBeenCalledWith(
      'Signing not started: Only scanned PDFs can be signed on the phone for now.',
    ));
    expect(t.success).toHaveBeenCalledWith('Uploaded 1 attachment');
    expect(screen.queryByText('Drag files here')).not.toBeInTheDocument();
  });

  it('refuses files over 10 MB before upload', () => {
    renderCard();
    const big = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.pdf', { type: 'application/pdf' });
    drop([big]);
    expect(t.error).toHaveBeenCalledWith('big.pdf: over the 10 MB limit.');
    expect(screen.queryByRole('list', { name: 'Files to upload' })).not.toBeInTheDocument();
  });

  it('drops the tick when the ticked PDF is removed', async () => {
    renderCard();
    drop([pdf('a.pdf'), png('b.png')]);
    fireEvent.click(signBoxes()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect((fetchMock.mock.calls[0][1].body as FormData).has('signFlags')).toBe(false);
  });

  it('adds the same file once, even within one drop', () => {
    renderCard();
    drop([pdf('a.pdf'), pdf('a.pdf')]);
    drop([pdf('a.pdf')]);
    expect(screen.getAllByRole('button', { name: 'Remove a.pdf' })).toHaveLength(1);
  });

  it('refuses past 10 files in one drop and says so', () => {
    renderCard();
    drop(Array.from({ length: 12 }, (_, i) => png(`p${i}.png`)));
    expect(t.error).toHaveBeenCalledWith('Too many files — upload up to 10 at a time.');
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(10);
  });

  it('keeps the picked files when the upload fails', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400, json: async () => ({ success: false, error: 'Empty file' }) });
    renderCard();
    drop([pdf('a.pdf')]);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(t.error).toHaveBeenCalledWith('Empty file'));
    expect(screen.getByRole('button', { name: 'Remove a.pdf' })).toBeInTheDocument();
  });

  it('returns focus to Add attachments after a successful upload', async () => {
    renderCard();
    drop([pdf('a.pdf')]);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add attachments' })).toHaveFocus());
  });

  it('unticks a ticked PDF', async () => {
    renderCard();
    drop([pdf('a.pdf')]);
    fireEvent.click(signBoxes()[0]);
    fireEvent.click(signBoxes()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect((fetchMock.mock.calls[0][1].body as FormData).has('signFlags')).toBe(false);
  });

  it('refuses an empty file before upload', () => {
    renderCard();
    drop([new File([], 'blank.pdf', { type: 'application/pdf' })]);
    expect(t.error).toHaveBeenCalledWith('blank.pdf: the file is empty.');
  });

  it('Cancel clears the picked files, closes the panel and returns focus', () => {
    renderCard();
    drop([pdf('a.pdf')]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Drag files here')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add attachments' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Add attachments' }));
    expect(screen.queryByRole('list', { name: 'Files to upload' })).not.toBeInTheDocument();
  });
});
