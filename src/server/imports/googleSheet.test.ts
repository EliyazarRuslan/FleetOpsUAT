import { describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { decodeJwt } from 'jose';
import { downloadSheetXlsx, parseSheetUrl, SheetPullError, sheetPullConfig } from './googleSheet';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY = { client_email: 'reader@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string };
const TARGET = { spreadsheetId: 'abc_DEF-123', gid: '42' };
const XLSX = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const xlsx = (bytes: Uint8Array = XLSX) => new Response(new Blob([bytes as BlobPart]), { status: 200 });

describe('parseSheetUrl', () => {
  it('reads the spreadsheet id and the tab from a browser link', () => {
    expect(parseSheetUrl('https://docs.google.com/spreadsheets/d/1-SDEh_cY-9/edit?gid=1782489376#gid=1782489376'))
      .toEqual({ spreadsheetId: '1-SDEh_cY-9', gid: '1782489376' });
    expect(parseSheetUrl('https://docs.google.com/spreadsheets/d/abc123/edit#gid=7')).toEqual({ spreadsheetId: 'abc123', gid: '7' });
    expect(parseSheetUrl('https://docs.google.com/spreadsheets/d/abc123/edit')).toEqual({ spreadsheetId: 'abc123', gid: '0' });
  });

  it('refuses anything that is not a Google Sheets link', () => {
    for (const bad of ['', 'not a url', 'http://docs.google.com/spreadsheets/d/abc/edit', 'https://evil.example/spreadsheets/d/abc/edit',
      'https://docs.google.com.evil.example/spreadsheets/d/abc/edit', 'https://docs.google.com/document/d/abc/edit']) {
      expect(parseSheetUrl(bad)).toBeNull();
    }
  });
});

describe('sheetPullConfig', () => {
  it('is off unless both the key file and a valid sheet link are set', () => {
    expect(sheetPullConfig({})).toBeNull();
    expect(sheetPullConfig({ GOOGLE_SHEETS_KEY_FILE: 'C:\\k.json' })).toBeNull();
    expect(sheetPullConfig({ GOOGLE_SHEETS_KEY_FILE: 'C:\\k.json', FLEET_SHEET_URL: 'https://example.com/x' })).toBeNull();
    expect(sheetPullConfig({ GOOGLE_SHEETS_KEY_FILE: ' C:\\k.json ', FLEET_SHEET_URL: 'https://docs.google.com/spreadsheets/d/abc123/edit#gid=5' }))
      .toEqual({ keyFile: 'C:\\k.json', target: { spreadsheetId: 'abc123', gid: '5' } });
  });
});

describe('sheetPullConfig — one sheet link per loader', () => {
  const KEYFILE = { GOOGLE_SHEETS_KEY_FILE: 'C:\\k.json' };
  const POOL = 'https://docs.google.com/spreadsheets/d/1HR0WonX5G7Vrv9jGzuKUOylcH_ritGj39sdc4Y2AzCM/edit?gid=0#gid=0';
  const AVAIL = 'https://docs.google.com/spreadsheets/d/1vQCqZdQGfGp9WYogwUawP4qJcucGFsEfe8mmWWtcwQY/edit?gid=0#gid=0';

  it('pulls the whole replacement pool workbook (its import also reads the Closed Rental List tab)', () => {
    expect(sheetPullConfig({ ...KEYFILE, REPLACEMENT_POOL_SHEET_URL: POOL }, 'replacement-pool'))
      .toEqual({ keyFile: 'C:\\k.json', target: { spreadsheetId: '1HR0WonX5G7Vrv9jGzuKUOylcH_ritGj39sdc4Y2AzCM', gid: null } });
  });

  it('pulls the whole availability workbook (its import reads three tabs), whatever tab the link shows', () => {
    expect(sheetPullConfig({ ...KEYFILE, AVAILABILITY_SHEET_URL: AVAIL }, 'vehicle-availability'))
      .toEqual({ keyFile: 'C:\\k.json', target: { spreadsheetId: '1vQCqZdQGfGp9WYogwUawP4qJcucGFsEfe8mmWWtcwQY', gid: null } });
  });

  it('each loader is off until its own link is set', () => {
    const env = { ...KEYFILE, FLEET_SHEET_URL: POOL };
    expect(sheetPullConfig(env, 'replacement-pool')).toBeNull();
    expect(sheetPullConfig(env, 'vehicle-availability')).toBeNull();
    expect(sheetPullConfig(env)).not.toBeNull();
  });
});

describe('downloadSheetXlsx', () => {
  it('downloads every tab when the target names none', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(json({ access_token: 'tok-1', expires_in: 3600 }))
      .mockResolvedValueOnce(xlsx());
    await downloadSheetXlsx(KEY, { spreadsheetId: 'abc_DEF-123', gid: null }, { fetchFn, now: () => 1_800_000_000_000 });
    expect(fetchFn.mock.calls[1][0]).toBe('https://docs.google.com/spreadsheets/d/abc_DEF-123/export?format=xlsx');
  });

  it('signs in as the service account, then downloads only the configured tab', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(json({ access_token: 'tok-1', expires_in: 3600 }))
      .mockResolvedValueOnce(xlsx());
    const out = await downloadSheetXlsx(KEY, TARGET, { fetchFn, now: () => 1_800_000_000_000 });
    expect([...out]).toEqual([...XLSX]);

    const [tokenUrl, tokenInit] = fetchFn.mock.calls[0];
    expect(tokenUrl).toBe('https://oauth2.googleapis.com/token');
    const claims = decodeJwt(new URLSearchParams(String(tokenInit.body)).get('assertion') ?? '');
    expect(claims).toMatchObject({ iss: KEY.client_email, aud: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/drive.readonly', iat: 1_800_000_000 });

    const [fileUrl, fileInit] = fetchFn.mock.calls[1];
    expect(fileUrl).toBe('https://docs.google.com/spreadsheets/d/abc_DEF-123/export?format=xlsx&gid=42');
    expect(fileInit.headers.Authorization).toBe('Bearer tok-1');
  });

  it('says to share the sheet when Google refuses the robot account', async () => {
    for (const status of [401, 403, 404]) {
      const fetchFn = vi.fn().mockResolvedValueOnce(json({ access_token: 't' })).mockResolvedValueOnce(new Response('', { status }));
      await expect(downloadSheetXlsx(KEY, TARGET, { fetchFn })).rejects.toMatchObject({
        code: 'NO_ACCESS', message: expect.stringContaining(KEY.client_email),
      });
    }
  });

  it('reports a bad key, a non-spreadsheet answer and an oversized sheet plainly', async () => {
    await expect(downloadSheetXlsx(KEY, TARGET, { fetchFn: vi.fn().mockResolvedValueOnce(json({ error: 'invalid_grant' }, 400)) }))
      .rejects.toMatchObject({ code: 'KEY_REJECTED' });
    // A sign-in page instead of a workbook.
    const html = vi.fn().mockResolvedValueOnce(json({ access_token: 't' })).mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    await expect(downloadSheetXlsx(KEY, TARGET, { fetchFn: html })).rejects.toMatchObject({ code: 'NOT_A_WORKBOOK' });
    const big = vi.fn().mockResolvedValueOnce(json({ access_token: 't' })).mockResolvedValueOnce(xlsx(new Uint8Array(2048).fill(0x50)));
    await expect(downloadSheetXlsx(KEY, TARGET, { fetchFn: big, maxBytes: 1024 })).rejects.toMatchObject({ code: 'TOO_LARGE' });
    const down = vi.fn().mockRejectedValueOnce(new Error('ENOTFOUND'));
    await expect(downloadSheetXlsx(KEY, TARGET, { fetchFn: down })).rejects.toMatchObject({ code: 'UNREACHABLE' });
    expect(new SheetPullError('NO_ACCESS', 'x')).toBeInstanceOf(Error);
  });
});
