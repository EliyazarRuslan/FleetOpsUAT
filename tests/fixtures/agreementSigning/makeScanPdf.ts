import { degrees, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';

type ScanOptions = {
  pages?: number;
  size?: [number, number];
  rotate?: 0 | 90 | 180 | 270;
  cropOffset?: [number, number];
  vector?: boolean;
  encrypted?: boolean;
  scannerTextBlock?: 'empty' | 'invisibleOcr' | 'visible';
};

async function syntheticJpeg() {
  const ink = { r: 48, g: 48, b: 48 };
  return sharp({ create: { width: 1200, height: 1698, channels: 3, background: 'white' } })
    .composite([
      { left: 80, top: 80, input: { create: { width: 520, height: 48, channels: 3, background: ink } } },
      { left: 650, top: 550, input: { create: { width: 320, height: 4, channels: 3, background: ink } } },
    ])
    .jpeg().toBuffer();
}

export async function makeScanPdf({
  pages = 1, size = [595.44, 842.4], rotate = 0, cropOffset = [0, 0], vector, encrypted, scannerTextBlock,
}: ScanOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [width, height] = size;
  const [x, y] = cropOffset;
  const image = vector ? undefined : await doc.embedJpg(await syntheticJpeg());
  const font = scannerTextBlock ? await doc.embedFont(StandardFonts.Helvetica) : undefined;
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage(size);
    page.setMediaBox(Math.min(0, x), Math.min(0, y), width + Math.abs(x), height + Math.abs(y));
    page.setCropBox(x, y, width, height);
    page.setRotation(degrees(rotate));
    if (image) page.drawImage(image, { x, y, width, height });
    else page.drawText('Synthetic page', { x: x + 10, y: y + height / 2 });
    if (font) {
      const empty = scannerTextBlock === 'empty';
      page.node.setFontDictionary(PDFName.of(empty ? 'F12' : 'F1'), font.ref);
      const block = empty ? 'BT\n/F12 1 Tf\n3 Tr\nET\n'
        : 'BT /F1 12 Tf ' + (scannerTextBlock === 'visible' ? 0 : 3) + ' Tr (HELLO) Tj ET';
      page.node.addContentStream(doc.context.register(doc.context.flateStream(block)));
    }
  }
  if (encrypted) {
    // An encryption marker exercises the loader's refusal without encrypting any data.
    doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Standard', V: 1, R: 2 }));
  }
  return doc.save({ useObjectStreams: !encrypted });
}
