// npx tsx scripts/agreement-signing/render-stamp-sample.ts <output.pdf>
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { defaultBox } from '../../src/server/agreementSigning/defaultBox';
import { stampAgreement } from '../../src/server/agreementSigning/stamp';
import { makeScanPdf } from '../../tests/fixtures/agreementSigning/makeScanPdf';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function main() {
  const output = process.argv[2];
  if (!output) throw new Error('Pass the output PDF path as the first argument.');
  const original = await makeScanPdf({ scannerTextBlock: 'empty' });
  const signaturePng = await sharp(Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="600" height="240">
      <rect width="600" height="240" fill="white"/>
      <path fill="none" stroke="midnightblue" stroke-width="6" stroke-linecap="round"
        d="M50 163 Q155 -20 202 62 C238 125 65 220 101 109 Q125 39 175 142
           T267 82 Q234 193 298 120 T325 139 Q377 116 395 66 T392 141 L503 104
           M112 188 Q355 143 557 159"/>
    </svg>`)).png().toBuffer();
  const pdf = await stampAgreement({
    original, signPage: 1, box: defaultBox({ width: 595.44, height: 842.4 }), signaturePng,
    signer: { name: 'Sample Hirer', designation: 'Manager', nric: { last4: '123A' } },
    witnessName: 'Sample Witness',
    signedAt: new Date('2026-12-17T01:15:00Z'), receivedAt: new Date('2026-12-17T01:18:00Z'),
    record: {
      jobId: 'DEMO-001', plate: 'TEST123', filename: 'synthetic-scan.pdf',
      originalSha256: sha256(original), signatureSha256: sha256(signaturePng),
    },
  });
  await writeFile(output, pdf);
}

main().catch(error => {
  console.error('[agreement-signing] Could not generate sample', error);
  process.exitCode = 1;
});
