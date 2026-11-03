import { describe, expect, it } from 'vitest';
import { NextResponse } from 'next/server';
import { readUploadForm, UPLOAD_CAP } from './routeParts';

const upload = (headers: Record<string, string>, body: BodyInit = new FormData()) =>
  new Request('http://x/upload', { method: 'POST', headers, body });

describe('readUploadForm — Content-Length checked before the body is read (M5)', () => {
  it('413 when the declared length is over the route cap, without buffering the body', async () => {
    const req = upload({ 'content-length': String(UPLOAD_CAP.file + 1), 'content-type': 'multipart/form-data; boundary=x' }, 'x');
    let read = false;
    Object.defineProperty(req, 'formData', { value: async () => { read = true; return new FormData(); } });
    const res = await readUploadForm(req, UPLOAD_CAP.file);
    expect(res).toBeInstanceOf(NextResponse);
    expect((res as NextResponse).status).toBe(413);
    expect(read).toBe(false);
  });

  it('411 when no length is declared', async () => {
    const req = upload({ 'content-type': 'multipart/form-data; boundary=x' }, 'x');
    req.headers.delete('content-length');
    const res = await readUploadForm(req, UPLOAD_CAP.file);
    expect((res as NextResponse).status).toBe(411);
  });

  it('a body under the cap is parsed', async () => {
    const fd = new FormData();
    fd.append('file', new File([new Uint8Array([1, 2, 3])], 'a.jpg', { type: 'image/jpeg' }));
    const probe = new Request('http://x', { method: 'POST', body: fd });
    const bytes = new Uint8Array(await probe.arrayBuffer());
    const req = upload({ 'content-type': probe.headers.get('content-type') ?? '', 'content-length': String(bytes.byteLength) }, bytes);
    const out = await readUploadForm(req, UPLOAD_CAP.file);
    expect(out).not.toBeInstanceOf(NextResponse);
  });
});
