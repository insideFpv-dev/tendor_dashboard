import { Injectable } from '@nestjs/common';
import { ExtractionResult, parseGemBidText } from './gem-parser';

@Injectable()
export class ExtractionService {
  async extract(pdf: Buffer): Promise<ExtractionResult> {
    // Loaded lazily: pdf-parse runs a debug script if required at the top level.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfParse = require('pdf-parse/lib/pdf-parse.js');
    const { text } = await pdfParse(pdf);
    const result = parseGemBidText(text);

    // TODO: if result.missing is not empty, send result.rawText to an AI model
    // as a fallback and merge its answers before returning.
    return result;
  }
}
