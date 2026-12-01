// Pulls a Google Sheet (one tab, or the whole workbook) as an .xlsx workbook,
// signed in as a Google service account. The workbook is what File → Download
// → Excel gives a person, so it goes through the same preview and commit as an
// upload.
//
// Each Data Load loader has its own sheet, fixed by the server's configuration
// (FLEET_SHEET_URL, REPLACEMENT_POOL_SHEET_URL, AVAILABILITY_SHEET_URL); nothing
// a browser sends decides which address is fetched.
import { readFile } from 'node:fs/promises';
import { importPKCS8, SignJWT } from 'jose';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const SHEET_PATH = /^\/spreadsheets\/d\/([A-Za-z0-9_-]{5,120})(?:\/|$)/;
const DEFAULT_MAX_BYTES = 25 * 1024 * 1024; // same ceiling as an uploaded workbook
const TIMEOUT_MS = 60_000;

export type SheetPullCode = 'NOT_CONFIGURED' | 'KEY_UNREADABLE' | 'KEY_REJECTED' | 'NO_ACCESS' | 'NOT_A_WORKBOOK' | 'TOO_LARGE' | 'UNREACHABLE';

/** A pull that could not be done, with a message fit to show the admin. */
export class SheetPullError extends Error {
  constructor(readonly code: SheetPullCode, message: string) {
    super(message);
    this.name = 'SheetPullError';
  }
}

export interface SheetTarget {
  spreadsheetId: string;
  /** The tab's id (`gid` in the link); "0" is the first tab. null = every tab. */
  gid: string | null;
}

/** The Data Load loaders that can pull their workbook from a Google Sheet. */
export type SheetSource = 'fleet' | 'replacement-pool' | 'vehicle-availability';

/**
 * Where each loader's sheet link lives, and whether it needs the whole
 * workbook: the availability import reads three tabs by name, the others one.
 */
const SOURCES: Record<SheetSource, { urlEnv: string; wholeWorkbook: boolean }> = {
  fleet: { urlEnv: 'FLEET_SHEET_URL', wholeWorkbook: false },
  // Whole workbook: the import also reads the "Closed Rental List" tab.
  'replacement-pool': { urlEnv: 'REPLACEMENT_POOL_SHEET_URL', wholeWorkbook: true },
  'vehicle-availability': { urlEnv: 'AVAILABILITY_SHEET_URL', wholeWorkbook: true },
};

export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
}

export interface SheetPullConfig {
  keyFile: string;
  target: SheetTarget;
}

/** Spreadsheet id + tab from a docs.google.com link; null for anything else. */
export function parseSheetUrl(raw: string): SheetTarget | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return null;
  const id = SHEET_PATH.exec(url.pathname)?.[1];
  if (!id) return null;
  const gid = /(?:^|[#&?])gid=(\d{1,20})/.exec(`${url.search}${url.hash}`)?.[1] ?? '0';
  return { spreadsheetId: id, gid };
}

/** A loader's pull settings, or null when it is not set up on this server. */
export function sheetPullConfig(
  env: Record<string, string | undefined> = process.env,
  source: SheetSource = 'fleet',
): SheetPullConfig | null {
  const keyFile = env.GOOGLE_SHEETS_KEY_FILE?.trim();
  const { urlEnv, wholeWorkbook } = SOURCES[source];
  const target = parseSheetUrl(env[urlEnv] ?? '');
  if (!keyFile || !target) return null;
  return { keyFile, target: wholeWorkbook ? { ...target, gid: null } : target };
}

/** Reads the service-account key file. The key never leaves the server. */
export async function readServiceAccountKey(keyFile: string): Promise<ServiceAccountKey> {
  try {
    const parsed = JSON.parse(await readFile(keyFile, 'utf8')) as Partial<ServiceAccountKey>;
    if (typeof parsed.client_email === 'string' && typeof parsed.private_key === 'string') {
      return { client_email: parsed.client_email, private_key: parsed.private_key };
    }
  } catch {
    // fall through — one message for a missing, unreadable or malformed file
  }
  throw new SheetPullError('KEY_UNREADABLE', 'The Google key file on the server is missing or not a service-account key.');
}

interface PullOptions {
  fetchFn?: typeof fetch;
  now?: () => number;
  maxBytes?: number;
}

async function accessToken(key: ServiceAccountKey, fetchFn: typeof fetch, nowMs: number): Promise<string> {
  const iat = Math.floor(nowMs / 1000);
  let assertion: string;
  try {
    assertion = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(key.client_email)
      .setAudience(TOKEN_URL)
      .setIssuedAt(iat)
      .setExpirationTime(iat + 600)
      .sign(await importPKCS8(key.private_key, 'RS256'));
  } catch {
    throw new SheetPullError('KEY_UNREADABLE', 'The Google key file on the server could not be used to sign in.');
  }
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => null)) as { access_token?: unknown } | null;
  if (!res.ok || typeof body?.access_token !== 'string') {
    throw new SheetPullError('KEY_REJECTED', 'Google did not accept the service-account key. It may have been deleted or disabled.');
  }
  return body.access_token;
}

/** The configured tab (or every tab, gid null) as .xlsx bytes. Throws {@link SheetPullError}. */
export async function downloadSheetXlsx(key: ServiceAccountKey, target: SheetTarget, opts: PullOptions = {}): Promise<Uint8Array> {
  const fetchFn = opts.fetchFn ?? fetch;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  try {
    const token = await accessToken(key, fetchFn, (opts.now ?? Date.now)());
    const tab = target.gid === null ? '' : `&gid=${target.gid}`;
    const url = `https://docs.google.com/spreadsheets/d/${target.spreadsheetId}/export?format=xlsx${tab}`;
    const res = await fetchFn(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      throw new SheetPullError('NO_ACCESS', `Google refused the sheet. Share it with ${key.client_email} as Viewer, and check the sheet link in the server settings.`);
    }
    if (!res.ok) throw new SheetPullError('UNREACHABLE', `Google answered ${res.status} for the sheet. Try again in a minute.`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new SheetPullError('TOO_LARGE', `The sheet is larger than ${Math.round(maxBytes / (1024 * 1024))}MB as an Excel file.`);
    }
    // An .xlsx is a zip ("PK"); anything else is a sign-in or error page.
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw new SheetPullError('NOT_A_WORKBOOK', 'Google did not return a spreadsheet. Check the sheet link and its sharing.');
    }
    return bytes;
  } catch (error) {
    if (error instanceof SheetPullError) throw error;
    throw new SheetPullError('UNREACHABLE', 'The server could not reach Google. Check its internet access to googleapis.com and docs.google.com.');
  }
}

/** A loader's sheet set up on this server, as .xlsx bytes. */
export async function pullConfiguredSheet(source: SheetSource): Promise<Uint8Array> {
  const config = sheetPullConfig(process.env, source);
  if (!config) throw new SheetPullError('NOT_CONFIGURED', 'Pulling from Google Sheets is not set up on this server.');
  return downloadSheetXlsx(await readServiceAccountKey(config.keyFile), config.target);
}

/** The fleet sheet set up on this server, as .xlsx bytes. */
export async function pullConfiguredFleetSheet(): Promise<Uint8Array> {
  return pullConfiguredSheet('fleet');
}
