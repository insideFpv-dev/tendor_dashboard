/** The daily summary email's text (pure, so tested). */
export interface SummaryLine { text: string; href: string }
export interface SummaryData {
  counts: { label: string; n: number }[];
  sections: { title: string; lines: SummaryLine[] }[];
}

/** The email text; null when there is nothing to say (no email is sent then). */
export function summaryText(name: string, dateLabel: string, data: SummaryData, appUrl: string): string | null {
  const sections = data.sections.filter((s) => s.lines.length);
  if (!sections.length) return null;
  const counts = data.counts.filter((c) => c.n > 0).map((c) => `${c.n} ${c.label}`).join(' · ');
  return [
    `Good morning ${name.split(' ')[0]},`,
    '',
    `Your tender summary for ${dateLabel}${counts ? `: ${counts}` : ''}.`,
    ...sections.flatMap((s) => ['', s.title.toUpperCase(), ...s.lines.map((l) => `• ${l.text}\n  ${appUrl}${l.href}`)]),
    '',
    `Open the dashboard: ${appUrl}/`,
  ].join('\n');
}
