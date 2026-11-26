import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MasterCVSchema, CVEntrySchema } from "@shipnote/shared";
import { buildCv } from "@/lib/cvBuild";
import CvPreview from "./CvPreview";
import CvTab from "./CvTab";

const master = MasterCVSchema.parse({ name: "Ada Lovelace", headline: "Engineer", projects: [{ name: "TasteID", bullets: ["Original bullet."] }], skills: ["TypeScript"] });
const entry = CVEntrySchema.parse({ name: "shipnote", role: "Developer", bullets: ["Built the pipeline.", "Wrote the tests."], tech: ["Next.js"], alternatives: [{ style: "balanced", bullets: ["Built the pipeline.", "Wrote the tests."] }, { style: "concise", bullets: ["Built a thing."] }] });

describe("CV preview: you can see the added project before downloading", () => {
  it("shows the added project with its bullets and an 'added from Shipnote' mark, ahead of the uploaded ones", () => {
    const b = buildCv(master, ["p1"], [{ id: "p1", cv_entry: entry }]);
    const m = renderToStaticMarkup(<CvPreview cv={b.cv} added={b.added} />);
    expect(m).toContain("Built the pipeline.");
    expect(m).toContain("Wrote the tests.");
    expect(m).toContain("added from Shipnote");
    expect(m).toContain("Includes 1 Shipnote project: shipnote.");
    expect(m.indexOf("shipnote")).toBeLessThan(m.indexOf("TasteID"));
    expect(m).toContain("Original bullet.");
  });
  it("says plainly when no Shipnote project is on the CV yet (the old-CV situation)", () => {
    const b = buildCv(master, [], []);
    const m = renderToStaticMarkup(<CvPreview cv={b.cv} added={b.added} />);
    expect(m).toContain("No Shipnote project is on your CV yet.");
    expect(m).not.toContain("added from Shipnote");
  });
});

const tab = (props: Partial<Parameters<typeof CvTab>[0]> = {}) => renderToStaticMarkup(<CvTab projectId="p1" entry={entry} onChange={() => {}} readOnly={false} model="claude-sonnet-5-5" reportChars={5000} {...props} />);

describe("CV tab: a real Add to my CV action", () => {
  it("offers Add to my CV (not just a link) and shows no 'added' panel before it is added", () => {
    const m = tab();
    expect(m).toMatch(/<button[^>]*>Add to my CV<\/button>/);
    expect(m).not.toContain("Added to your CV");
  });
  it("once it is on the CV it shows the saved entry with its bullets and a Remove button", () => {
    const m = tab({ initiallyInCv: true });
    expect(m).toContain("Added to your CV");
    expect(m).toContain("This is the entry that goes in the Projects section of your CV.");
    expect(m).toContain("Built the pipeline.");
    expect(m).toMatch(/<button[^>]*>Remove from my CV<\/button>/);
    expect(m).toMatch(/<a[^>]*href="\/cv"[^>]*>See it in your CV preview and download the PDF<\/a>/);
  });
  it("without a master CV the button is visible but disabled, with a link to upload one", () => {
    const m = tab({ hasMasterCv: false });
    expect(/<button[^>]*>Add to my CV<\/button>/.exec(m)?.[0]).toMatch(/\sdisabled=""/);
    expect(m).toContain("Upload your CV first");
  });
  it("the read-only demo has no Add button", () => {
    expect(tab({ readOnly: true })).not.toContain("Add to my CV");
  });
});
