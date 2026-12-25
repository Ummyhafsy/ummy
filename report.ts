/*
 * REPORT · what the client receives.
 * This renders the analysis findings into a concise Markdown report.
 * The format is:
 *   1. Verdict (title) – a short statement of overall performance.
 *   2. Key numbers – bullet points summarizing profit/loss figures.
 *   3. Evidence – bullet points with links or references to the data used.
 */
export type Findings = {
  title: string; // verdict or summary headline
  points: string[]; // key numbers or conclusions
  evidence: string[]; // URLs or descriptions of data sources
  data?: unknown; // optional raw data for debugging (not rendered)
};

/**
 * Render a Findings object as Markdown.
 * The output starts with a level‑2 heading (the verdict), then a blank line,
 * then the points as a bullet list, another blank line, and finally the
 * evidence list also as bullets. This keeps the report easy to read and
 * copy‑pasteable for clients.
 */
export function render(f: Findings): string {
  const lines: string[] = [];
  // Verdict / title
  lines.push(`## ${f.title}`);
  lines.push("");
  // Key numbers / conclusions
  if (f.points.length) {
    lines.push(...f.points.map(p => `- ${p}`));
    lines.push("");
  }
  // Evidence links or references
  if (f.evidence.length) {
    lines.push("**Evidence:**");
    lines.push(...f.evidence.map(e => `- ${e}`));
  }
  return lines.join("\n");
}
