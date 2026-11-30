/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/ui/Toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { toast } from '@/components/ui/Toast';
import FixedUploadSection from './FixedUploadSection';
import { loaderSpec } from './loaders';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const PREVIEW = { success: true, data: { tabs: [], totalRows: 0, sample: { headers: [], rows: [] } } };

describe('FixedUploadSection — Pull from Google Sheet', () => {
  it('pulls this loader’s sheet, then previews it like an uploaded file', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => (url.endsWith('/google-sheet')
      ? new Response(new Uint8Array([0x50, 0x4b, 3, 4]), { status: 200 })
      : new Response(JSON.stringify(PREVIEW), { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    render(<FixedUploadSection spec={loaderSpec('replacement-pool')} endpointBase="/api/replacements/upload" commitNote="note" />);

    fireEvent.click(screen.getByRole('button', { name: 'Pull from Google Sheet' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/replacements/upload/preview', expect.objectContaining({ method: 'POST' })));
    expect(fetchMock.mock.calls[0]).toEqual(['/api/replacements/upload/google-sheet', { method: 'POST' }]);
    const sent = (fetchMock.mock.calls[1][1]?.body as FormData).get('file') as File;
    expect(sent.name).toMatch(/^Replacement pool \(Google Sheet\) \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.xlsx$/);
  });

  it('says why when the pull is refused and stays on Upload', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: false, error: 'Pulling from Google Sheets is not set up on this server.' }), { status: 503 })));
    render(<FixedUploadSection spec={loaderSpec('vehicle-availability')} endpointBase="/api/vehicle-availability/upload" commitNote="note" />);
    fireEvent.click(screen.getByRole('button', { name: 'Pull from Google Sheet' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Pulling from Google Sheets is not set up on this server.'));
    expect(screen.getByRole('button', { name: 'Pull from Google Sheet' })).toBeTruthy();
  });
});
