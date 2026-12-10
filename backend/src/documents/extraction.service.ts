import { Injectable, Logger } from '@nestjs/common';
import { ExtractionResult, parseGemBid } from './gem-parser';
import { layoutText, TextPiece } from './pdf-layout';
import { OrderFields, parseSupplyOrder } from './order-parser';

@Injectable()
export class ExtractionService {
  private readonly logger = new Logger('Extraction');

  /**
   * Reads the bid PDF. If the PDF can't be read (scanned image, password, damaged file),
   * the upload still goes ahead with every field empty, and Sales fills them in by hand.
   */
  /** Plain text and page-order (layout) text of a PDF. Throws if the PDF can't be read. */
  private async texts(pdf: Buffer): Promise<{ text: string; layout: string }> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfParse = require('pdf-parse/lib/pdf-parse.js');
    const pages: TextPiece[][] = [];
    const pagerender = async (pageData: any) => {
      const content = await pageData.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false });
      pages.push(content.items.map((it: any) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0 })));
      let lastY: number | undefined;
      let text = '';
      for (const it of content.items) {
        text += lastY === it.transform[5] || lastY === undefined ? it.str : `\n${it.str}`;
        lastY = it.transform[5];
      }
      return text;
    };
    const { text } = await pdfParse(pdf, { pagerender });
    return { text: text ?? '', layout: layoutText(pages) };
  }

  /**
   * Reads a supply order PDF (GeM contract or the buyer's letter) for the Add supply order form.
   * Page-order text first (GeM tables read right there), plain text fills any gaps. Unreadable → {}.
   */
  async readOrder(pdf: Buffer): Promise<OrderFields> {
    try {
      const { text, layout } = await this.texts(pdf);
      return { ...parseSupplyOrder(text), ...Object.fromEntries(Object.entries(parseSupplyOrder(layout)).filter(([, v]) => v != null)) };
    } catch (e) {
      this.logger.warn(`Could not read the supply order PDF: ${(e as Error).message}`);
      return {};
    }
  }

  async extract(pdf: Buffer): Promise<ExtractionResult> {
    try {
      // Loaded lazily: pdf-parse runs a debug script if required at the top level.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const pdfParse = require('pdf-parse/lib/pdf-parse.js');
      // Keep each text piece's position too, so the text can also be read in page order
      // (needed for PDFs edited after download). See pdf-layout.ts.
      const pages: TextPiece[][] = [];
      const pagerender = async (pageData: any) => {
        const content = await pageData.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false });
        pages.push(content.items.map((it: any) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0 })));
        // Same as pdf-parse's own page render: stored order, new line when the baseline changes.
        let lastY: number | undefined;
        let text = '';
        for (const it of content.items) {
          text += lastY === it.transform[5] || lastY === undefined ? it.str : `\n${it.str}`;
          lastY = it.transform[5];
        }
        return text;
      };
      const { text } = await pdfParse(pdf, { pagerender });
      // TODO: if result.missing is not empty, send result.rawText to an AI model as a fallback.
      return parseGemBid(text ?? '', layoutText(pages));
    } catch (e) {
      this.logger.warn(`Could not read the bid PDF, fields left empty: ${(e as Error).message}`);
      return parseGemBid('');
    }
  }
}
