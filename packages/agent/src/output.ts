import fs from "node:fs";
import path from "node:path";
import { briefingToMarkdown, portfolioToMarkdown, type Briefing, type Capture, type GeneratedContent, type ProjectReport } from "@shipnote/shared";

export function writeOutput(dir: string, report: ProjectReport, briefing: Briefing, capture: Capture, content: GeneratedContent): void {
  fs.mkdirSync(dir, { recursive: true });
  const w = (f: string, s: string) => fs.writeFileSync(path.join(dir, f), s);
  w("report.json", JSON.stringify(report, null, 2));
  w("briefing.json", JSON.stringify(briefing, null, 2));
  w("briefing.md", briefingToMarkdown(report.name, briefing));
  w("capture.json", JSON.stringify(capture, null, 2));
  w("linkedin.json", JSON.stringify(content.linkedin, null, 2));
  for (const v of content.linkedin.variants) w(`linkedin-${v.style}.txt`, v.text + "\n");
  w("portfolio.json", JSON.stringify(content.portfolio, null, 2));
  // Paste sheets in the style of docs/examples/portfolio-relay.md: every field ready to copy, the entry is a DRAFT (Published unticked)
  w("portfolio-long.md", portfolioToMarkdown(content.portfolio.long));
  w("portfolio-short.md", portfolioToMarkdown(content.portfolio.short));
  w("portfolio.md", portfolioToMarkdown(content.portfolio.long)); // the full version
  w("cv-entry.json", JSON.stringify(content.cv, null, 2));
}
