import { degrees, PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

type ScanOptions = {
  pages?: number;
  size?: [number, number];
  rotate?: 0 | 90 | 180 | 270;
  cropOffset?: [number, number];
  vector?: boolean;
  encrypted?: boolean;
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
  pages = 1, size = [595.44, 842.4], rotate = 0, cropOffset = [0, 0], vector, encrypted,
}: ScanOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [width, height] = size;
  const [x, y] = cropOffset;
  const image = vector ? undefined : await doc.embedJpg(await syntheticJpeg());
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage(size);
    page.setMediaBox(Math.min(0, x), Math.min(0, y), width + Math.abs(x), height + Math.abs(y));
    page.setCropBox(x, y, width, height);
    page.setRotation(degrees(rotate));
    if (image) page.drawImage(image, { x, y, width, height });
    else page.drawText('Synthetic page', { x: x + 10, y: y + height / 2 });
  }
  if (encrypted) {
    // An encryption marker exercises the loader's refusal without encrypting any data.
    doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Standard', V: 1, R: 2 }));
  }
  return doc.save({ useObjectStreams: !encrypted });
}
