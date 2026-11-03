// GET pdf against the REAL permission engine; only permission rows, the
// session and the document loader are stubbed.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getPermissionMap: vi.fn(),
  load: vi.fn(),
  schema: vi.fn(async () => true),
}));

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(), sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: m.getUserFromRequest,
}));
vi.mock('@/server/fieldPermissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/fieldPermissions')>()),
  getPermissionMap: m.getPermissionMap,
}));
vi.mock('@/server/vendorPortal/schema', () => ({ hasVendorPortalSchema: m.schema }));
vi.mock('@/server/vendorPortal/quotationDocument', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/vendorPortal/quotationDocument')>()),
  loadQuotationDocument: m.load,
}));

import { GET } from './route';
import { QuotationDocumentError } from '@/server/vendorPortal/quotationDocument';

const V2_MARKER = '__system__::__policy__::v2';
const VIEW = 'cce::workshop::__module__';
const MARKUP = 'cce::workshop::__action__:quotation:set-markup';

const req = (variant: string | null = 'CUSTOMER') =>
  new NextRequest(`http://localhost/api/workshop/quotations/5/pdf${variant == null ? '' : `?variant=${variant}`}`);
const ctx = (qid = '5') => ({ params: Promise.resolve({ qid }) });

function as(roles: string[], perms = new Map<string, boolean>()) {
  m.getUserFromRequest.mockResolvedValue({ userId: 9, email: 'x@gb.com', role: roles[0], roles, branchId: null });
  m.getPermissionMap.mockResolvedValue(perms);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.schema.mockResolvedValue(true);
  m.load.mockResolvedValue({ quotation: { id: 5 }, bytes: new Uint8Array([37, 80, 68, 70]), filename: 'QT-5-CUSTOMER.pdf' });
});

describe('GET pdf — legacy permission mode', () => {
  it.each([['cce'], ['manager'], ['super_admin']])('%s may download every variant', async (role) => {
    as([role]);
    for (const v of ['VENDOR_COST', 'CUSTOMER', 'NO_PRICES']) expect((await GET(req(v), ctx())).status).toBe(200);
  });
  it.each([['customer_service'], ['workshop_staff'], ['branch_manager']])('%s: NO_PRICES only', async (role) => {
    as([role]);
    expect((await GET(req('NO_PRICES'), ctx())).status).toBe(200);
    expect((await GET(req('CUSTOMER'), ctx())).status).toBe(403);
    expect((await GET(req('VENDOR_COST'), ctx())).status).toBe(403);
  });
  it.each([['ccr'], ['srt'], ['traffic_controller']])('%s → 403 for every variant', async (role) => {
    as([role]);
    for (const v of ['VENDOR_COST', 'CUSTOMER', 'NO_PRICES']) expect((await GET(req(v), ctx())).status).toBe(403);
    expect(m.load).not.toHaveBeenCalled();
  });
});

describe('GET pdf — v2 permission mode', () => {
  it('view only → NO_PRICES yes, priced variants no (sensitive action)', async () => {
    as(['cce'], new Map([[V2_MARKER, true], [VIEW, true]]));
    expect((await GET(req('NO_PRICES'), ctx())).status).toBe(200);
    expect((await GET(req('CUSTOMER'), ctx())).status).toBe(403);
  });
  it('view + markup grant → priced variants allowed', async () => {
    as(['cce'], new Map([[V2_MARKER, true], [VIEW, true], [MARKUP, true]]));
    expect((await GET(req('VENDOR_COST'), ctx())).status).toBe(200);
  });
  it('markup grant without view → 403', async () => {
    as(['cce'], new Map([[V2_MARKER, true], [MARKUP, true]]));
    expect((await GET(req('CUSTOMER'), ctx())).status).toBe(403);
  });
});

describe('GET pdf — responses', () => {
  beforeEach(() => as(['cce']));

  it('streams the PDF with download + no-store + nosniff headers', async () => {
    const res = await GET(req('CUSTOMER'), ctx());
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="QT-5-CUSTOMER.pdf"');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect(m.load).toHaveBeenCalledWith(5, 'CUSTOMER');
  });
  it.each([[null], ['customer'], ['PRICES'], ['']])('bad variant %s → 400', async (v) => {
    expect((await GET(req(v), ctx())).status).toBe(400);
  });
  it('bad qid → 400', async () => {
    expect((await GET(req(), ctx('abc'))).status).toBe(400);
  });
  it('CUSTOMER with unpriced lines → 409', async () => {
    m.load.mockRejectedValue(new QuotationDocumentError('Set the markup on every line first', 409));
    const res = await GET(req('CUSTOMER'), ctx());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ success: false, error: 'Set the markup on every line first' });
  });
  it('non-vendor quotation → 409; missing → 404', async () => {
    m.load.mockRejectedValueOnce(new QuotationDocumentError('Documents are available for vendor quotations only', 409));
    expect((await GET(req('NO_PRICES'), ctx())).status).toBe(409);
    m.load.mockRejectedValueOnce(new QuotationDocumentError('Quotation not found', 404));
    expect((await GET(req('NO_PRICES'), ctx())).status).toBe(404);
  });
  it('503 until the schema exists', async () => {
    m.schema.mockResolvedValue(false);
    expect((await GET(req(), ctx())).status).toBe(503);
  });
});

describe('vendor isolation', () => {
  it('no /api/vendor route imports the staff quotation documents', () => {
    const root = path.join(process.cwd(), 'src/app/api/vendor');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name)) files.push(p);
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      expect(fs.readFileSync(f, 'utf8')).not.toMatch(/vendorPortal\/(pdf|quotationDocument|staffQuotation|markup|approverContext)\b|staffDto/);
    }
  });
});
