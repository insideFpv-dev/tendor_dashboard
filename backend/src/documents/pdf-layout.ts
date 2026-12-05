/**
 * Rebuilds a PDF page's text in reading order (top to bottom, left to right) from the
 * positions of its text pieces.
 *
 * pdf-parse returns text in the order it is stored in the file. That matches the page for
 * PDFs straight from GeM, but a PDF edited afterwards (in Acrobat, an online editor, etc.)
 * stores the changed text at the end of the page, far from its label. Ordering by position
 * puts each value back next to its label.
 *
 * No dependencies, so it can be unit-tested on its own.
 */

export interface TextPiece {
  str: string;
  x: number; // left edge, PDF points
  y: number; // baseline, PDF points (bigger = higher on the page)
  w: number; // width, PDF points
}

/** Pieces whose baselines are this close (points) are on the same line. */
const SAME_LINE = 3;

export function layoutText(pages: TextPiece[][]): string {
  return pages.map(pageText).join('\n\n');
}

function pageText(pieces: TextPiece[]): string {
  const sorted = pieces.filter((p) => p.str.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: TextPiece[][] = [];
  for (const p of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - p.y) <= SAME_LINE) line.push(p);
    else lines.push([p]);
  }
  return lines
    .map((line) => {
      line.sort((a, b) => a.x - b.x);
      let out = '';
      let end = -Infinity;
      for (const p of line) {
        out += (out && p.x - end > 1 ? ' ' : '') + p.str;
        end = p.x + p.w;
      }
      return out.replace(/\s+/g, ' ').trim();
    })
    .join('\n');
}
