import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPrivateUploadKey, uploadDiskPath } from './privateUploads';

const roots = { publicRoot: path.resolve('/srv/app/public/uploads'), privateRoot: path.resolve('/srv/app/private-uploads') };

describe('isPrivateUploadKey', () => {
  it('matches the accident bucket however it is cased or encoded', () => {
    expect(isPrivateUploadKey('accident-reports/r1/x.pdf')).toBe(true);
    expect(isPrivateUploadKey('/uploads/Accident-Reports/r1/x.pdf')).toBe(true);
    expect(isPrivateUploadKey('%61ccident-reports/r1/x.pdf')).toBe(true);
    expect(isPrivateUploadKey('accident-reports%2Fr1%2Fx.pdf')).toBe(true);
    expect(isPrivateUploadKey('vehicle-condition/accident-reports/x.jpg')).toBe(false);
  });

  it('matches the damage settlement bucket however it is cased or encoded', () => {
    expect(isPrivateUploadKey('damage-settlements/a1/x.pdf')).toBe(true);
    expect(isPrivateUploadKey('/uploads/Damage-Settlements/a1/x.pdf')).toBe(true);
    expect(isPrivateUploadKey('%64amage-settlements/a1/x.pdf')).toBe(true);
    expect(isPrivateUploadKey('damage-settlements%2Fa1%2Fx.pdf')).toBe(true);
    expect(isPrivateUploadKey('vehicle-condition/damage-settlements/x.jpg')).toBe(false);
  });

  it('matches the pre-open QC bucket however it is cased or encoded', () => {
    expect(isPrivateUploadKey('preopen-qc/x/y.pdf')).toBe(true);
    expect(isPrivateUploadKey('uploads/Preopen-QC/x.pdf')).toBe(true);
    expect(isPrivateUploadKey('/uploads/Preopen-QC/x.pdf')).toBe(true);
    expect(isPrivateUploadKey('%70reopen-qc/x.pdf')).toBe(true);
    expect(isPrivateUploadKey('preopen-qc%2Fc1%2Fx.pdf')).toBe(true);
    expect(isPrivateUploadKey('preopen-qcx/a.pdf')).toBe(false);
    expect(isPrivateUploadKey('vehicle-condition/preopen-qc/x.jpg')).toBe(false);
  });
});

describe('uploadDiskPath', () => {
  it('puts private buckets under the private root, never public/', () => {
    expect(uploadDiskPath('accident-reports/r1/mu/f.jpg', roots)).toBe(path.join(roots.privateRoot, 'accident-reports', 'r1', 'mu', 'f.jpg'));
    expect(uploadDiskPath('/uploads/Accident-Reports/r1/f.jpg', roots)).toBe(path.join(roots.privateRoot, 'Accident-Reports', 'r1', 'f.jpg'));
  });

  it('keeps settlement PDFs under the private root', () => {
    expect(uploadDiskPath('damage-settlements/a1/f.pdf', roots)).toBe(path.join(roots.privateRoot, 'damage-settlements', 'a1', 'f.pdf'));
  });

  it('keeps pre-open QC Log PDFs under the private root', () => {
    expect(uploadDiskPath('preopen-qc/c1/f.pdf', roots)).toBe(path.join(roots.privateRoot, 'preopen-qc', 'c1', 'f.pdf'));
    expect(uploadDiskPath('/uploads/Preopen-QC/c1/f.pdf', roots)).toBe(path.join(roots.privateRoot, 'Preopen-QC', 'c1', 'f.pdf'));
  });

  it('keeps every other bucket under public/uploads', () => {
    expect(uploadDiskPath('breakdown-photos/unlinked/a.jpg', roots)).toBe(path.join(roots.publicRoot, 'breakdown-photos', 'unlinked', 'a.jpg'));
  });

  it('refuses traversal out of the root', () => {
    expect(uploadDiskPath('accident-reports/../../etc/passwd', roots)).toBeNull();
    expect(uploadDiskPath('../x.jpg', roots)).toBeNull();
    expect(uploadDiskPath('', roots)).toBeNull();
  });
});
