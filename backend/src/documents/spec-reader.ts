import { inflateSync } from 'zlib';

/**
 * Text of a technical specification PDF, for spec-parser.ts.
 *
 * A PDF with a text layer is read directly. Most tech specs are scanned or photographed pages,
 * which have only pictures: those pages are read with OCR (Tesseract, on this server; nothing is
 * sent anywhere). Each picture is read three ways (as it is, enlarged, and enlarged with the
 * contrast evened out), because a photo of a page reads differently each way; spec-parser.ts
 * takes the value most passes agree on.
 */

const MAX_IMAGES = 10;
const TIME_LIMIT_MS = 4 * 60_000;

export async function pdfText(pdf: Buffer): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pdfParse = require('pdf-parse/lib/pdf-parse.js');
  const { text } = await pdfParse(pdf);
  return text ?? '';
}

/** The page pictures in a PDF, as files sharp can open (JPEG as stored, others as raw pixels). */
async function pdfImages(pdf: Buffer): Promise<{ data: Buffer; raw?: { width: number; height: number; channels: 1 | 3 } }[]> {
  const { PDFDocument, PDFName, PDFRawStream, PDFNumber } = await import('pdf-lib');
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const out: { data: Buffer; raw?: { width: number; height: number; channels: 1 | 3 } }[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const num = (v: any): number => (v instanceof PDFNumber ? v.asNumber() : Number(String(v)));
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.get(PDFName.of('Subtype'))?.toString() !== '/Image') continue;
    const width = num(d.get(PDFName.of('Width')));
    const height = num(d.get(PDFName.of('Height')));
    if (!(width >= 400 && height >= 400)) continue; // logos, stamps, masks
    const filter = d.get(PDFName.of('Filter'))?.toString() ?? '';
    const bits = num(d.get(PDFName.of('BitsPerComponent')));
    const space = d.get(PDFName.of('ColorSpace'))?.toString() ?? '';
    try {
      if (filter.includes('DCTDecode') && !filter.includes('Flate')) {
        out.push({ data: Buffer.from(obj.contents) });
      } else if (filter === '/FlateDecode' && bits === 8 && /DeviceRGB|DeviceGray/.test(space) && !d.get(PDFName.of('DecodeParms'))) {
        const channels = space.includes('Gray') ? 1 : 3;
        const data = inflateSync(Buffer.from(obj.contents));
        if (data.length === width * height * channels) out.push({ data, raw: { width, height, channels } });
      }
      // Other kinds (JBIG2, CCITT fax, predictor-encoded) are left out: Sales enters the specs
    } catch {
      // A picture that can't be decoded is skipped
    }
    if (out.length >= MAX_IMAGES) break;
  }
  return out;
}

/** OCR text of every page picture, three passes each. Empty when the PDF has no pictures. */
export async function ocrText(pdf: Buffer): Promise<string> {
  const images = await pdfImages(pdf);
  if (!images.length) return '';
  const sharp = (await import('sharp')).default;
  const Tesseract = (await import('tesseract.js')).default;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const eng = require('@tesseract.js-data/eng') as { langPath: string };
  // The English model ships with the app (no download from the internet)
  const worker = await Tesseract.createWorker('eng', 1, { langPath: eng.langPath, gzip: true, cacheMethod: 'none' });
  const started = Date.now();
  const parts: string[] = [];
  try {
    for (const img of images) {
      const base = () => sharp(img.data, img.raw ? { raw: img.raw } : undefined).greyscale();
      const passes: [() => Promise<Buffer>, string][] = [
        [() => base().png().toBuffer(), '3'],
        [() => base().resize({ width: 2400 }).normalise().png().toBuffer(), '6'],
        [() => base().resize({ width: 2400 }).clahe({ width: 64, height: 64, maxSlope: 3 }).threshold(150).png().toBuffer(), '6'],
      ];
      for (const [prepare, psm] of passes) {
        if (Date.now() - started > TIME_LIMIT_MS) return parts.join('\n');
        await worker.setParameters({ tessedit_pageseg_mode: psm as never });
        const { data } = await worker.recognize(await prepare());
        parts.push(data.text);
      }
    }
  } finally {
    await worker.terminate();
  }
  return parts.join('\n');
}

/** Text to read the specs from: the text layer if the PDF has one, else OCR of its pictures. */
export async function specText(pdf: Buffer): Promise<{ text: string; ocr: boolean }> {
  let text = '';
  try {
    text = await pdfText(pdf);
  } catch {
    // No readable text layer: OCR below
  }
  if (text.replace(/\s/g, '').length >= 200) return { text, ocr: false };
  return { text: await ocrText(pdf), ocr: true };
}
