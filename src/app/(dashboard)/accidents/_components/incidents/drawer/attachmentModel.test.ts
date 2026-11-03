import { describe, expect, it } from 'vitest';
import type { CaseAttachmentDto } from '@/lib/accidents/web/types';
import { acceptFor, attachmentSlots, fileView, safeHttpsUrl, statementFileView, uploadForm, videoLinkError } from './attachmentModel';

const base: CaseAttachmentDto = {
  id: 'a1', reportId: null, kind: 'PHOTO', fileName: 'front.jpg', contentType: 'image/jpeg',
  linkUrl: null, hasFile: true, createdAt: '2026-10-20T02:00:00Z',
};

describe('attachmentSlots', () => {
  it('lists every slot in SAS checklist order with its files', () => {
    const slots = attachmentSlots('C1', [
      { ...base, id: 'b', kind: 'OTHER' },
      { ...base, id: 'p2', createdAt: '2026-10-21T00:00:00Z' },
      { ...base, id: 'p1', reportId: 'R1' },
    ]);
    expect(slots.map((s) => s.kind)).toEqual(['PHOTO', 'IC_DL', 'COMPANY_STAMP', 'INSURANCE_CERT', 'POLICE_REPORT', 'VIDEO_LINK', 'OTHER']);
    expect(slots[0].files.map((f) => f.attachment.id)).toEqual(['p1', 'p2']);
    expect(slots[0].files[0].fromStatement).toBe(true);
    expect(slots[0].label).toBe('Damage photos');
    expect(slots[6].files).toHaveLength(1);
  });
});

describe('fileView', () => {
  it('images become thumbnails on the same-origin route', () => {
    expect(fileView('C 1', base)).toEqual({ kind: 'image', href: '/api/accidents/incidents/C%201/attachments/a1', name: 'front.jpg' });
  });

  it('PDFs and unknown types become document links', () => {
    expect(fileView('C1', { ...base, kind: 'OTHER', contentType: 'application/pdf', fileName: null }))
      .toMatchObject({ kind: 'document', name: 'Other' });
  });

  it('NRIC documents never auto-load a thumbnail: an audited link with reveal-nric, else restricted', () => {
    const ic = { ...base, kind: 'IC_DL' as const, fileName: 'ic.jpg' };
    expect(fileView('C1', ic, true)).toEqual({ kind: 'nric', href: '/api/accidents/incidents/C1/attachments/a1', name: 'ic.jpg' });
    expect(fileView('C1', ic)).toEqual({ kind: 'restricted', name: 'ic.jpg' });
    expect(fileView('C1', { ...base, kind: 'POLICE_REPORT', contentType: 'application/pdf', fileName: null }, false))
      .toEqual({ kind: 'restricted', name: 'Police report' });
  });

  it('video links only render when https', () => {
    expect(fileView('C1', { ...base, kind: 'VIDEO_LINK', hasFile: false, linkUrl: 'https://youtu.be/x' })).toMatchObject({ kind: 'link', href: 'https://youtu.be/x' });
    expect(fileView('C1', { ...base, kind: 'VIDEO_LINK', hasFile: false, linkUrl: 'javascript:alert(1)' }).kind).toBe('missing');
  });

  it('a row without a stored file is missing', () => {
    expect(fileView('C1', { ...base, hasFile: false }).kind).toBe('missing');
  });
});

describe('links', () => {
  it('safeHttpsUrl accepts only https', () => {
    expect(safeHttpsUrl('http://x.com')).toBeNull();
    expect(safeHttpsUrl('nonsense')).toBeNull();
    expect(safeHttpsUrl(' https://drive.example.com/v ')).toBe('https://drive.example.com/v');
  });

  it('videoLinkError explains what is wrong', () => {
    expect(videoLinkError('')).toMatch(/Paste/);
    expect(videoLinkError('www.x.com')).toMatch(/https/);
    expect(videoLinkError('https://x.com/v')).toBeNull();
  });
});

describe('uploadForm', () => {
  it('sends kind and file', () => {
    const file = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    const form = uploadForm('IC_DL', file);
    expect(form.get('kind')).toBe('IC_DL');
    expect(form.get('file')).toBeInstanceOf(File);
  });
});

describe('acceptFor', () => {
  it('allows PDFs for documents but not damage photos', () => {
    expect(acceptFor('PHOTO')).not.toContain('pdf');
    expect(acceptFor('POLICE_REPORT')).toContain('application/pdf');
  });
});

describe('statementFileView', () => {
  const file = { id: 'f1', kind: 'IC_DL' as const, fileName: null, contentType: 'image/png', linkUrl: null, createdAt: '2026-10-20T00:00:00Z' };
  it('serves statement files from the statement route', () => {
    expect(statementFileView('C1', 'R1', { ...file, kind: 'PHOTO' })).toEqual({ kind: 'image', href: '/api/accidents/incidents/C1/statements/R1/files/f1', name: 'Damage photos' });
  });
  it('an IC / DL is an audited link with reveal-nric, else restricted', () => {
    expect(statementFileView('C1', 'R1', file, true)).toEqual({ kind: 'nric', href: '/api/accidents/incidents/C1/statements/R1/files/f1', name: 'IC / driving licence' });
    expect(statementFileView('C1', 'R1', file)).toEqual({ kind: 'restricted', name: 'IC / driving licence' });
  });
  it('drops unsafe links', () => {
    expect(statementFileView('C1', 'R1', { ...file, kind: 'VIDEO_LINK', linkUrl: 'http://x' }).kind).toBe('missing');
  });
});
