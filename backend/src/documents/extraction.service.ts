import { Injectable, Logger } from '@nestjs/common';
import { ExtractionResult, parseGemBidText } from './gem-parser';

@Injectable()
export class ExtractionService {
  private readonly logger = new Logger('Extraction');

  /**
   * Reads the bid PDF. If the PDF can't be read (scanned image, password, damaged file),
   * the upload still goes ahead with every field empty, and Sales fills them in by hand.
   */
  async extract(pdf: Buffer): Promise<ExtractionResult> {
    try {
      // Loaded lazily: pdf-parse runs a debug script if required at the top level.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const pdfParse = require('pdf-parse/lib/pdf-parse.js');
      const { text } = await pdfParse(pdf);
      // TODO: if result.missing is not empty, send result.rawText to an AI model as a fallback.
      return parseGemBidText(text ?? '');
    } catch (e) {
      this.logger.warn(`Could not read the bid PDF, fields left empty: ${(e as Error).message}`);
      return parseGemBidText('');
    }
  }
}
