/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchFleetSheet, sheetFileName } from './fleetSheetPull';

afterEach(() => vi.unstubAllGlobals());

describe('fleetSheetPull', () => {
  it('names the pulled workbook by when it was pulled', () => {
    expect(sheetFileName(new Date(2026, 10, 18, 15, 4))).toBe('Fleet listing (Google Sheet) 2026-11-18 15.04.xlsx');
  });

  it('returns the workbook as a File the upload steps can send', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([0x50, 0x4b, 3, 4]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const file = await fetchFleetSheet(new Date(2026, 0, 2, 3, 4));
    expect(fetchMock).toHaveBeenCalledWith('/api/fleet/upload/google-sheet', { method: 'POST' });
    expect(file.name).toBe('Fleet listing (Google Sheet) 2026-01-02 03.04.xlsx');
    expect(file.size).toBe(4);
  });

  it('passes on the server’s reason when the pull is refused', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: false, error: 'Share it with robot@x as Viewer' }), { status: 502 })));
    await expect(fetchFleetSheet()).rejects.toThrow('Share it with robot@x as Viewer');
  });
});
