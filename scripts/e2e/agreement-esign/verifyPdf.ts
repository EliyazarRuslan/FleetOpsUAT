/**
 * Signed-PDF proof: downloads the original, signed copy and signature PNG the
 * way the office reads them (signed-in session), renders the stamped page and
 * the signing-record page to PNG, extracts their text, recomputes SHA-256 of
 * every file and compares with the DB and the record page, and measures the
 * signature box for a white block (the scan's grey hatch must survive).
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { chromium } from 'playwright';
import { BASE_URL, PROOF_DIR, readState } from './env';
import { savedAuth } from './browser';
import { signingsFor, type SigningFact } from './facts';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const DPI = 150;
const PT = DPI / 72;

async function fetchAs(url: string): Promise<Buffer> {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ baseURL: BASE_URL, storageState: savedAuth('office') });
    const res = await ctx.request.get(url);
    if (!res.ok()) throw new Error(`GET ${url} → ${res.status()}`);
    return Buffer.from(await res.body());
  } finally { await browser.close(); }
}

function render(pdf: string, page: number, out: string): string {
  execFileSync('pdftoppm', ['-f', String(page), '-l', String(page), '-r', String(DPI), '-png', '-singlefile', pdf, out]);
  return `${out}.png`;
}

function text(pdf: string, page: number): string {
  return execFileSync('pdftotext', ['-f', String(page), '-l', String(page), '-layout', pdf, '-'], { encoding: 'utf8' });
}

/** Share of near-white pixels inside the box (PDF points, bottom-left origin) of a rendered page. */
async function whiteShare(png: string, box: { x: number; y: number; w: number; h: number }, pageH: number, crop: string) {
  const region = {
    left: Math.round(box.x * PT), top: Math.round((pageH - box.y - box.h) * PT),
    width: Math.round(box.w * PT), height: Math.round(box.h * PT),
  };
  const img = sharp(png).extract(region);
  await img.clone().toFile(crop);
  const { data, info } = await img.clone().greyscale().raw().toBuffer({ resolveWithObject: true });
  let white = 0;
  for (let i = 0; i < data.length; i += info.channels) if (data[i] >= 250) white++;
  return { share: white / (data.length / info.channels), region };
}

/** The server stamps after it answers the sign: wait (bounded) for the signed copy to land. */
const STAMP_WAIT_MS = 30_000;
async function stampedRow(jobId: string, given?: SigningFact): Promise<SigningFact | undefined> {
  const deadline = Date.now() + STAMP_WAIT_MS;
  for (;;) {
    const rows = await signingsFor(jobId);
    const row = given ? rows.find(r => r.id === given.id) ?? given : rows.filter(r => r.status === 'signed').pop();
    if ((row?.signed_url && row.signature_url) || Date.now() > deadline) return row;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}

export interface PdfCheck { name: string; pass: boolean; detail: string }

export async function verifySigned(jobKey: string, signing?: SigningFact): Promise<PdfCheck[]> {
  const state = readState();
  const job = state.jobs[jobKey];
  if (!job) throw new Error(`no job ${jobKey}`);
  const row = await stampedRow(job.id, signing);
  if (!row || !row.signed_url || !row.signature_url) throw new Error(`job ${jobKey} has no signed copy yet`);
  const dir = path.join(PROOF_DIR, 'pdf');
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, `job${jobKey}-${row.id}`);
  const original = await fetchAs(row.original_url);
  const signed = await fetchAs(row.signed_url);
  const signature = await fetchAs(row.signature_url);
  fs.writeFileSync(`${base}-original.pdf`, original);
  fs.writeFileSync(`${base}-signed.pdf`, signed);
  fs.writeFileSync(`${base}-signature.png`, signature);

  const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [`${base}-signed.pdf`], { encoding: 'utf8' }))?.[1] ?? 0);
  const signPage = row.sign_page ?? pages - 1;
  const stampedPng = render(`${base}-signed.pdf`, signPage, `${base}-signed-p${signPage}`);
  const recordPng = render(`${base}-signed.pdf`, pages, `${base}-signed-p${pages}-record`);
  const originalPng = render(`${base}-original.pdf`, signPage, `${base}-original-p${signPage}`);
  const stampedText = text(`${base}-signed.pdf`, signPage);
  const recordText = text(`${base}-signed.pdf`, pages);
  fs.writeFileSync(`${base}-signed-p${signPage}.txt`, stampedText);
  fs.writeFileSync(`${base}-signed-p${pages}-record.txt`, recordText);

  const box = { x: Number(row.box_x), y: Number(row.box_y), w: Number(row.box_w), h: Number(row.box_h) };
  const before = await whiteShare(originalPng, box, 842.4, `${base}-box-original.png`);
  const after = await whiteShare(stampedPng, box, 842.4, `${base}-box-signed.png`);
  // Wider crop around the Hirer block for a human-readable close-up.
  const closeBox = { x: box.x - 10, y: box.y - 125, w: box.w + 30, h: box.h + 160 };
  await whiteShare(stampedPng, closeBox, 842.4, `${base}-hirer-closeup.png`);

  const checks: PdfCheck[] = [];
  const add = (name: string, pass: boolean, detail: string) => checks.push({ name, pass, detail });
  const origSha = sha(original), signedSha = sha(signed), sigSha = sha(signature);
  add('original SHA-256 = DB original_sha256', origSha === row.original_sha256.trim().toLowerCase(), `${origSha} vs ${row.original_sha256}`);
  add('signed copy SHA-256 = DB signed_sha256', signedSha === (row.signed_sha256 ?? '').trim().toLowerCase(), `${signedSha} vs ${row.signed_sha256}`);
  add('signature PNG SHA-256 = DB signature_sha256', sigSha === (row.signature_sha256 ?? '').trim().toLowerCase(), `${sigSha} vs ${row.signature_sha256}`);
  const flat = recordText.replace(/\s+/g, '');
  add('record page shows the recomputed original SHA-256', flat.includes(origSha), 'searched record page text');
  add('record page shows the recomputed signature SHA-256', flat.includes(sigSha), 'searched record page text');
  add('signed PDF has one extra page (signing record)', pages === (Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [`${base}-original.pdf`], { encoding: 'utf8' }))?.[1]) + 1), `${pages} pages`);
  for (const [label, value] of [['name', row.signer_name], ['designation', row.signer_designation], ['masked NRIC', `XXXXX${row.signer_nric_last4}`], ['witness', row.witness_name]] as const) {
    add(`stamped page shows ${label} "${value}"`, Boolean(value) && stampedText.includes(String(value)), `pdftotext page ${signPage}`);
  }
  add('stamped page shows no full NRIC (only XXXXX + last 4)', !/\b[STFGM]\d{7}[A-Z]\b/.test(stampedText + recordText), 'regex for a full NRIC');
  const date = /\d{1,2} \w{3} \d{4},? \d{2}:\d{2}|\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}/.exec(stampedText);
  add('stamped page shows a signing date/time', Boolean(date), date ? date[0] : 'none found');
  add('record page says "Signed electronically on FleetOps CCR app"', recordText.includes('Signed electronically on FleetOps CCR app'), '');
  // White-block check: the stamp may add ink but must not paint the box white.
  add('no white block over the signature box', after.share <= before.share + 0.02, `near-white share in box: original ${(before.share * 100).toFixed(1)}%, signed ${(after.share * 100).toFixed(1)}%`);

  const out = { at: new Date().toISOString(), job: job.id, signing: row.id, files: { stampedPng, recordPng, originalPng }, checks };
  fs.writeFileSync(`${base}-checks.json`, JSON.stringify(out, null, 2));
  for (const c of checks) console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}  (${c.detail})`);
  return checks;
}
