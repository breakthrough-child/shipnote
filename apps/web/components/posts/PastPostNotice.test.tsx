import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { LinkedInPost } from "@shipnote/shared";
import PastPostNotice from "./PastPostNotice";

const post = (style: LinkedInPost["style"], text: string): LinkedInPost => ({ id: `p-${style}`, project_id: "p", style, text, attachments: [], status: "draft", scheduled_at: null, timezone: null, confirmed_at: null, published_at: null, post_url: null, post_urn: null, error: null, error_code: null, attempts: 0, updated_at: "x" });
const URL_ = "https://www.linkedin.com/feed/update/urn:li:ugcPost:7530944586077306881/";
const m = renderToStaticMarkup(<PastPostNotice projectId="p" url={URL_} posts={[post("story", "The story text."), post("technical", "The technical text."), post("short", "The short text.")]} onMarked={() => {}} onDismissed={() => {}} />);

describe("the 'which version did you publish?' question", () => {
  it("asks the question, links the found post, and says nothing is posted", () => {
    expect(m).toContain("We found a past post for this project. Which version did you publish?");
    expect(m).toContain(`href="${URL_}"`);
    expect(m).toContain("nothing is posted");
  });
  it("offers each version with its own text to choose from, plus 'None of these'", () => {
    expect((m.match(/This is the one I published/g) ?? []).length).toBe(3);
    for (const t of ["The story text.", "The technical text.", "The short text."]) expect(m).toContain(t);
    expect(m).toContain("None of these");
  });
  it("preselects nothing", () => {
    expect(m).not.toMatch(/aria-checked="true"/);
    expect(m).not.toMatch(/\sdisabled=""/); // every version can be chosen
  });
});
