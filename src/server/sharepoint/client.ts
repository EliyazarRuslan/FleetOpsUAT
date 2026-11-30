/**
 * Microsoft Graph client for SharePoint document library uploads.
 *
 * Auth: Entra app client-credentials (AZURE_AD_TENANT_ID / CLIENT_ID / CLIENT_SECRET)
 * with Sites.Selected (or Sites.ReadWrite.All) on the PowerAppForm site.
 *
 * Layout root: Shared Documents / {SHAREPOINT_ROOT_FOLDER} / {vehicle|_unlinked} / {category}/
 */
import { ClientSecretCredential } from '@azure/identity';
import { fetchWithTimeout, type FetchWithTimeoutInit } from '@/server/http/fetchWithTimeout';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const GRAPH_SCOPE = 'https://graph.microsoft.com/.default';

/** Simple PUT upload limit — above this we use an upload session. */
const SIMPLE_UPLOAD_MAX = 4 * 1024 * 1024;

export function isSharePointEnabled(): boolean {
  return /^(1|true|yes|on)$/i.test(process.env.SHAREPOINT_ENABLED ?? '');
}

function requireEnv(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is required when SHAREPOINT_ENABLED=true`);
  return v;
}

function siteHost(): string {
  return process.env.SHAREPOINT_SITE_HOST?.trim() || 'goldbellcorp.sharepoint.com';
}

function sitePath(): string {
  return process.env.SHAREPOINT_SITE_PATH?.trim() || '/sites/PowerAppForm';
}

function driveName(): string {
  return process.env.SHAREPOINT_DRIVE_NAME?.trim() || 'Documents';
}

export function sharePointRootFolder(): string {
  return process.env.SHAREPOINT_ROOT_FOLDER?.trim() || 'FleetOps';
}

let credential: ClientSecretCredential | null = null;
let cachedToken: { value: string; expiresAt: number } | null = null;
let cachedSiteId: string | null = null;
let cachedDriveId: string | null = null;

function getCredential(): ClientSecretCredential {
  if (credential) return credential;
  const tenantId = requireEnv('AZURE_AD_TENANT_ID');
  const clientId = requireEnv('AZURE_AD_CLIENT_ID');
  const clientSecret = requireEnv('AZURE_AD_CLIENT_SECRET');
  credential = new ClientSecretCredential(tenantId, clientId, clientSecret);
  return credential;
}

async function getAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) return cachedToken.value;
  const tok = await getCredential().getToken(GRAPH_SCOPE);
  if (!tok?.token) throw new Error('Failed to acquire Graph access token');
  cachedToken = {
    value: tok.token,
    expiresAt: tok.expiresOnTimestamp ?? now + 3_500_000,
  };
  return cachedToken.value;
}

/** Metadata calls (folders, item lookups) — Graph normally answers in < 1 s. */
const GRAPH_META_TIMEOUT_MS = 30_000;
/** One upload PUT: a whole small file, or one 3.2 MB session chunk. */
const GRAPH_UPLOAD_TIMEOUT_MS = 60_000;
/** Buffered whole-file download. */
const GRAPH_DOWNLOAD_TIMEOUT_MS = 120_000;
/** Streamed content: only the wait for headers is bounded; the body may stream. */
const GRAPH_STREAM_HEADERS_TIMEOUT_MS = 30_000;

type GraphTiming = Pick<FetchWithTimeoutInit, 'timeoutMs' | 'until'>;

async function graphFetch(
  pathname: string,
  init?: RequestInit,
  timing: GraphTiming = { timeoutMs: GRAPH_META_TIMEOUT_MS },
): Promise<Response> {
  const token = await getAccessToken();
  const url = pathname.startsWith('http') ? pathname : `${GRAPH}${pathname}`;
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init?.body && !headers.has('Content-Type') && !(init.body instanceof Buffer) && !(init.body instanceof Uint8Array)) {
    headers.set('Content-Type', 'application/json');
  }
  return fetchWithTimeout(url, { ...init, headers, ...timing });
}

async function graphJson<T>(pathname: string, init?: RequestInit): Promise<T> {
  const res = await graphFetch(pathname, init);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Graph ${init?.method ?? 'GET'} ${pathname} → ${res.status}: ${body.slice(0, 400)}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function resolveSiteId(): Promise<string> {
  if (cachedSiteId) return cachedSiteId;
  const host = siteHost();
  const path = sitePath().replace(/^\//, '');
  const data = await graphJson<{ id: string }>(
    `/sites/${encodeURIComponent(host)}:/${path}`,
  );
  cachedSiteId = data.id;
  return cachedSiteId;
}

export async function resolveDriveId(): Promise<string> {
  if (cachedDriveId) return cachedDriveId;
  const siteId = await resolveSiteId();
  const wanted = driveName().toLowerCase();
  const list = await graphJson<{ value: Array<{ id: string; name: string }> }>(
    `/sites/${siteId}/drives`,
  );
  const match =
    list.value.find((d) => d.name.toLowerCase() === wanted) ??
    list.value.find((d) => d.name.toLowerCase() === 'documents') ??
    list.value[0];
  if (!match) throw new Error(`No drive found on site (looking for ${driveName()})`);
  cachedDriveId = match.id;
  return cachedDriveId;
}

/** Encode a drive path for Graph `/root:/path:` URLs (keep slashes). */
function encodeDrivePath(pathSegments: string[]): string {
  return pathSegments
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join('/');
}

interface DriveItem {
  id: string;
  name?: string;
  webUrl?: string;
  file?: { mimeType?: string };
  folder?: Record<string, unknown>;
}

/**
 * Create one folder and return its id. Several uploads for the same vehicle
 * arrive together (a burst of photos), all find the folder missing and all try
 * to create it: one wins and the rest are told the name is taken (409). That is
 * not a failure — the folder is there now, so it is read back and used.
 */
async function createFolder(createUrl: string, name: string, folderUrl: string, label: string): Promise<string> {
  const res = await graphFetch(createUrl, {
    method: 'POST',
    body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
  });
  if (res.ok) return ((await res.json()) as DriveItem).id;
  const body = await res.text().catch(() => '');
  const failure = new Error(`Graph POST folder ${label} → ${res.status}: ${body.slice(0, 300)}`);
  if (res.status !== 409) throw failure;
  const existing = await graphFetch(folderUrl);
  if (!existing.ok) throw failure;
  return ((await existing.json()) as DriveItem).id;
}

/**
 * Ensure each folder segment exists under the drive root (create if missing).
 * Returns the leaf folder's driveItem id.
 */
export async function ensureFolder(pathSegments: string[]): Promise<string> {
  const driveId = await resolveDriveId();
  const segments = pathSegments.filter(Boolean);
  if (segments.length === 0) {
    const root = await graphJson<DriveItem>(`/drives/${driveId}/root`);
    return root.id;
  }

  let parentId: string | null = null;
  const built: string[] = [];

  for (const segment of segments) {
    built.push(segment);
    const pathKey = encodeDrivePath(built);
    const existing = await graphFetch(`/drives/${driveId}/root:/${pathKey}`);
    if (existing.ok) {
      const item = (await existing.json()) as DriveItem;
      parentId = item.id;
      continue;
    }
    if (existing.status !== 404) {
      const body = await existing.text().catch(() => '');
      throw new Error(`Graph GET folder ${built.join('/')} → ${existing.status}: ${body.slice(0, 300)}`);
    }

    // Create under parent (or under root).
    const createUrl: string = parentId
      ? `/drives/${driveId}/items/${parentId}/children`
      : `/drives/${driveId}/root/children`;
    parentId = await createFolder(createUrl, segment, `/drives/${driveId}/root:/${pathKey}`, built.join('/'));
  }

  if (!parentId) throw new Error('ensureFolder failed to resolve leaf');
  return parentId;
}

export interface UploadedDriveItem {
  id: string;
  webUrl: string;
  name: string;
  mimeType: string | null;
}

/** Upload bytes into an existing folder (by path segments from drive root). */
export async function uploadFile(
  folderPathSegments: string[],
  filename: string,
  bytes: Buffer,
  contentType: string,
): Promise<UploadedDriveItem> {
  const driveId = await resolveDriveId();
  await ensureFolder(folderPathSegments);
  const fullPath = encodeDrivePath([...folderPathSegments, filename]);

  if (bytes.length <= SIMPLE_UPLOAD_MAX) {
    const res = await graphFetch(
      `/drives/${driveId}/root:/${fullPath}:/content`,
      {
        method: 'PUT',
        headers: { 'Content-Type': contentType || 'application/octet-stream' },
        body: new Uint8Array(bytes),
      },
      { timeoutMs: GRAPH_UPLOAD_TIMEOUT_MS },
    );
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Graph upload ${filename} → ${res.status}: ${body.slice(0, 400)}`);
    }
    const item = (await res.json()) as DriveItem;
    return {
      id: item.id,
      webUrl: item.webUrl ?? '',
      name: item.name ?? filename,
      mimeType: item.file?.mimeType ?? contentType,
    };
  }

  // Large file: create upload session then PUT chunks.
  const session = await graphJson<{ uploadUrl: string }>(
    `/drives/${driveId}/root:/${fullPath}:/createUploadSession`,
    {
      method: 'POST',
      body: JSON.stringify({
        item: {
          '@microsoft.graph.conflictBehavior': 'rename',
          name: filename,
        },
      }),
    },
  );

  const chunkSize = 320 * 1024 * 10; // 3.2 MB (multiple of 320 KiB)
  let offset = 0;
  let finalItem: DriveItem | null = null;
  while (offset < bytes.length) {
    const end = Math.min(offset + chunkSize, bytes.length);
    const chunk = bytes.subarray(offset, end);
    const res = await fetchWithTimeout(session.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Length': String(chunk.length),
        'Content-Range': `bytes ${offset}-${end - 1}/${bytes.length}`,
      },
      body: new Uint8Array(chunk),
      timeoutMs: GRAPH_UPLOAD_TIMEOUT_MS,
    });
    if (!res.ok && res.status !== 202) {
      const body = await res.text().catch(() => '');
      throw new Error(`Graph chunk upload → ${res.status}: ${body.slice(0, 400)}`);
    }
    if (res.status === 201 || res.status === 200) {
      finalItem = (await res.json()) as DriveItem;
    }
    offset = end;
  }
  if (!finalItem) throw new Error('Upload session completed without drive item');
  return {
    id: finalItem.id,
    webUrl: finalItem.webUrl ?? '',
    name: finalItem.name ?? filename,
    mimeType: finalItem.file?.mimeType ?? contentType,
  };
}

/**
 * Open a drive item's content as a streaming Response, forwarding an optional
 * HTTP Range header. Graph answers the `/content` call with a 302 to a
 * pre-authenticated download URL; fetch follows it and keeps `Range`, so the
 * upstream reply is 206 for partial requests. Caller owns the body.
 */
export async function openDriveItemContent(driveItemId: string, range: string | null): Promise<Response> {
  const driveId = await resolveDriveId();
  const headers: Record<string, string> = {};
  if (range) headers.Range = range;
  const res = await graphFetch(
    `/drives/${driveId}/items/${driveItemId}/content`,
    { headers, redirect: 'follow' },
    { timeoutMs: GRAPH_STREAM_HEADERS_TIMEOUT_MS, until: 'headers' },
  );
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Graph stream ${driveItemId} → ${res.status}: ${body.slice(0, 300)}`);
  }
  return res;
}

export async function downloadFile(driveItemId: string): Promise<{
  buffer: Buffer;
  contentType: string;
  fileName: string | null;
}> {
  const driveId = await resolveDriveId();
  const [meta, res] = await Promise.all([
    graphJson<DriveItem>(`/drives/${driveId}/items/${driveItemId}`),
    graphFetch(`/drives/${driveId}/items/${driveItemId}/content`, undefined, {
      timeoutMs: GRAPH_DOWNLOAD_TIMEOUT_MS,
    }),
  ]);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Graph download ${driveItemId} → ${res.status}: ${body.slice(0, 300)}`);
  }
  const ab = await res.arrayBuffer();
  return {
    buffer: Buffer.from(ab),
    contentType:
      meta.file?.mimeType ||
      res.headers.get('Content-Type') ||
      'application/octet-stream',
    fileName: meta.name ?? null,
  };
}

/** Move a drive item into a folder path (creating the folder tree if needed). */
export async function moveItem(
  driveItemId: string,
  newFolderPathSegments: string[],
  newName?: string,
): Promise<UploadedDriveItem> {
  const [driveId, parentId] = await Promise.all([
    resolveDriveId(),
    ensureFolder(newFolderPathSegments),
  ]);
  const body: Record<string, unknown> = {
    parentReference: { id: parentId },
  };
  if (newName) body.name = newName;
  const item = await graphJson<DriveItem>(`/drives/${driveId}/items/${driveItemId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  return {
    id: item.id,
    webUrl: item.webUrl ?? '',
    name: item.name ?? newName ?? driveItemId,
    mimeType: item.file?.mimeType ?? null,
  };
}

/**
 * Delete a drive item. SharePoint moves it to the site recycle bin (kept there
 * for 93 days), so a delete can still be undone from the site. An item that is
 * already gone counts as done.
 */
export async function deleteDriveItem(driveItemId: string): Promise<'deleted' | 'missing'> {
  const driveId = await resolveDriveId();
  const pathname = `/drives/${driveId}/items/${encodeURIComponent(driveItemId)}`;
  const res = await graphFetch(pathname, { method: 'DELETE' });
  if (res.status === 404) return 'missing';
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Graph DELETE ${pathname} → ${res.status}: ${body.slice(0, 400)}`);
  }
  return 'deleted';
}

