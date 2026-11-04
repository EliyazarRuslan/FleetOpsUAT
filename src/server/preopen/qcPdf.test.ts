import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { renderStage1Form } from './detail';
import { MAX_QC_PHOTOS, buildQcLayout, type QcLayoutDetail } from './qcPdfLayout';
import { renderQcPdf } from './qcPdf';
import type { PreopenActionRow } from './rows';

vi.mock('@/lib/db', () => ({ sql: {}, getPool: vi.fn(), getReadPool: vi.fn() }));
vi.spyOn(console, 'error').mockImplementation(() => {});

const CHECK_ID = '6f1c1d1e-0000-4000-8000-000000000001';

const action = (over: Partial<PreopenActionRow> = {}): PreopenActionRow => ({
  id: 'a-1', checkId: CHECK_ID, source: 'DERIVED', category: 'KIT', label: 'Jack — missing', fieldRef: 'field:kit.jack',
  markIds: [], status: 'DONE', assigneeNote: null, doneNote: 'Replaced from store', waiveReason: null,
  doneBy: 5, doneByName: 'Cee Cee', doneAt: '2026-11-04T03:00:00.000Z',
  verifiedBy: 9, verifiedByName: 'Quinn Lead', verifiedAt: '2026-11-04T05:00:00.000Z',
  workshopJobId: null, sort: 0, createdBy: null, createdAt: null, updatedAt: null,
  ...over,
});

const photo = (id: string, kind: string, over: Record<string, unknown> = {}) => ({
  id, markId: null, kind, angle: null, url: `/uploads/vehicle-condition/${id}.jpg`, originalHref: null,
  takenAt: null, gpsLat: null, gpsLng: null, ...over,
});

const FORM = {
  'bodywork.touchUp': 'YES',
  'bodywork.panelAlignment': 'NO',
  'interior.seats': 'NEEDS_CLEANING',
  'interior.carpet': 'OK',
  'kit.jack': 'MISSING',
  'kit.warningTriangle': 'PRESENT',
  'electrical.headlamps': 'OK',
  'electrical.warningLights': 'ON',
  'electrical.warningLights.detail': 'Engine',
  'electrical.fluidLeak': 'NONE',
  'tyres.dotFL': '1224',
  'tyres.treadFL': 4.5,
  'tyres.sidewallFL': 'OK',
  'tyres.dotSP': '0119',
  'tyres.sidewallSP': 'DAMAGED',
};

const detail = (over: Partial<QcLayoutDetail> = {}): QcLayoutDetail => ({
  ref: 'POC-2026-00012',
  vehicleNumber: 'SBZ1234A',
  submittedByName: 'Field Ong',
  submittedAt: '2026-11-04T01:30:00.000Z',
  formSections: renderStage1Form(FORM),
  actions: [
    action(),
    action({
      id: 'a-2', category: 'BODYWORK', label: 'Front bumper — 1 mark (scratch)', status: 'WAIVED', doneNote: null,
      waiveReason: 'Within tolerance per fleet', workshopJobId: 'job-77', doneByName: null, doneBy: 12,
    }),
  ],
  stage1: {
    marks: [{ id: 'm1', zone: 'Front bumper', damageType: 'SCRATCH' }],
    photos: [
      photo('p-mark', 'MARK', { markId: 'm1' }),
      photo('p-front', 'WALKAROUND', { angle: 'FRONT' }),
      photo('p-dash', 'DASHBOARD'),
      photo('p-item', 'OTHER', { angle: 'ITEM-1' }),
      photo('p-rear', 'WALKAROUND', { angle: 'REAR' }),
    ],
  },
  ...over,
});

const SIGNER = { name: 'Quinn Lead', signedAt: '2026-11-04T06:00:00.000Z' };

/** Every string drawn on the pages (pdf-lib writes standard-font text as <hex> Tj in flate streams). */
async function pdfText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const out: string[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    let content: string;
    try {
      content = Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1');
    } catch {
      try { content = inflateSync(obj.contents).toString('latin1'); } catch { continue; }
    }
    for (const m of content.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) out.push(Buffer.from(m[1], 'hex').toString('latin1'));
  }
  return out.join('\n');
}

const jpg = () => sharp({ create: { width: 60, height: 40, channels: 3, background: '#888' } }).jpeg().toBuffer();

describe('buildQcLayout', () => {
  it('carries the ref, plate, submitter and the signer', () => {
    const l = buildQcLayout(detail(), SIGNER);
    expect(l.ref).toBe('POC-2026-00012');
    expect(l.title).toBe('PRE-OPEN QC LOG SUMMARY');
    expect(l.details).toEqual(expect.arrayContaining([
      ['Vehicle', 'SBZ1234A'],
      ['Pre-open ref', 'POC-2026-00012'],
      ['Submitted by', 'Field Ong'],
      ['Submitted at', '04 Nov 2026, 09:30 SGT'],
    ]));
    expect(l.identity).toContain('SBZ1234A');
    expect(l.signature).toEqual({ name: 'Quinn Lead', signedAt: '04 Nov 2026, 14:00 SGT' });
  });

  it('lists only the Stage 1 answers that are not OK (tyres apart)', () => {
    const l = buildQcLayout(detail(), SIGNER);
    expect(l.findings).toEqual([
      ['Bodywork & exterior', 'Bodywork touch-up needed', 'Yes'],
      ['Interior & cabin', 'Seats', 'Needs cleaning'],
      ['Breakdown & emergency kit', 'Jack', 'Missing'],
      ['Operational & electrical', 'Dashboard warning lights', 'On: Engine'],
    ]);
  });

  it('prints DOT, tread and sidewall per wheel, dashes for blanks', () => {
    const l = buildQcLayout(detail(), SIGNER);
    expect(l.tyres).toEqual([
      ['Front left', '1224', '4.5 mm', 'OK'],
      ['Front right', '-', '-', '-'],
      ['Rear left', '-', '-', '-'],
      ['Rear right', '-', '-', '-'],
      ['Spare', '0119', '-', 'Damaged'],
    ]);
  });

  it('actions show doer and verifier separately, with note, waive reason and workshop job', () => {
    const [done, waived] = buildQcLayout(detail(), SIGNER).actions;
    expect(done).toEqual({
      label: 'Jack - missing',
      category: 'Kit',
      status: 'Done',
      done: ['Cee Cee', '04 Nov 2026, 11:00 SGT', 'Note: Replaced from store'],
      verified: ['Quinn Lead', '04 Nov 2026, 13:00 SGT'],
      workshop: '-',
    });
    expect(waived.status).toBe('Waived');
    expect(waived.done).toEqual(['User #12', '04 Nov 2026, 11:00 SGT', 'Reason: Within tolerance per fleet']);
    expect(waived.workshop).toBe('job-77');
  });

  it('takes walk-around photos first, then mark photos, capped at 12', () => {
    const l = buildQcLayout(detail(), SIGNER);
    expect(l.photos).toEqual([
      { url: '/uploads/vehicle-condition/p-front.jpg', caption: 'Photo 1 · Walk-around · Front' },
      { url: '/uploads/vehicle-condition/p-rear.jpg', caption: 'Photo 2 · Walk-around · Rear' },
      { url: '/uploads/vehicle-condition/p-mark.jpg', caption: 'Photo 3 · Mark 1 · Front bumper · scratch' },
    ]);
    const many = Array.from({ length: 20 }, (_, i) => photo(`w${i}`, 'WALKAROUND', { angle: 'FRONT' }));
    const capped = buildQcLayout(detail({ stage1: { marks: [], photos: many } }), SIGNER);
    expect(MAX_QC_PHOTOS).toBe(12);
    expect(capped.photos).toHaveLength(12);
  });

  it('no Stage 1 condition → no photos; missing names read as a dash', () => {
    const l = buildQcLayout(detail({ stage1: null, submittedByName: null, submittedAt: null }), SIGNER);
    expect(l.photos).toEqual([]);
    expect(l.details).toEqual(expect.arrayContaining([['Submitted by', '-'], ['Submitted at', '-']]));
  });

  it('makes emoji and control characters safe in every string', () => {
    const l = buildQcLayout(detail({
      actions: [action({ label: 'Seat 🚗 tear\u0007\u001b', doneNote: 'ok\u0000 👍' })],
    }), { name: 'Q\u0000 🙂', signedAt: SIGNER.signedAt });
    const all = JSON.stringify(l);
    expect(all).not.toMatch(/[\u0000-\u0008\u000b-\u001f]/);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(l.actions[0].label).toBe('Seat ? tear');
  });
});

describe('renderQcPdf', () => {
  it('renders the masthead, actions, typed signature and page numbers', async () => {
    const img = await jpg();
    const layout = buildQcLayout(detail(), SIGNER);
    const bytes = await renderQcPdf(layout, [img, img, img]);
    expect(Buffer.from(bytes).subarray(0, 4).toString('latin1')).toBe('%PDF');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getTitle()).toBe('POC-2026-00012 Pre-Open QC Log Summary');
    expect(doc.getPageCount()).toBe(2);
    const text = await pdfText(bytes);
    expect(text).toContain('GOLDBELL CAR RENTAL');
    expect(text).toContain('PRE-OPEN QC LOG SUMMARY');
    expect(text).toContain('Jack - missing');
    expect(text).toContain('Cee Cee');
    expect(text).toContain('Signed by Quinn Lead');
    expect(text).toContain('QC Lead · 04 Nov 2026, 14:00 SGT');
    expect(text).toContain('SIGNED ELECTRONICALLY IN FLEETOPS');
    expect(text).toContain('Page 2 of 2');
    expect(text).toContain('POC-2026-00012');
    expect(text).toContain('PHOTO EVIDENCE (3)');
  });

  it('skips un-embeddable images without throwing; no photos → one page', async () => {
    const img = await jpg();
    const layout = buildQcLayout(detail(), SIGNER);
    const bytes = await renderQcPdf(layout, [null, Buffer.from('not an image'), img]);
    expect(await pdfText(bytes)).toContain('PHOTO EVIDENCE (1)');
    const none = await renderQcPdf(buildQcLayout(detail({ stage1: null }), SIGNER), []);
    expect((await PDFDocument.load(none)).getPageCount()).toBe(1);
  });

  it('survives long labels, emoji and control characters across pages', async () => {
    const actions = Array.from({ length: 30 }, (_, i) => action({ id: `a-${i}`, label: `Item ${i} 🚗\u001b ${'long '.repeat(40)}` }));
    const bytes = await renderQcPdf(buildQcLayout(detail({ actions, stage1: null }), SIGNER), []);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(await pdfText(bytes)).toContain(`Page ${doc.getPageCount()} of ${doc.getPageCount()}`);
  });
});
