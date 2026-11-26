import type { Metadata } from "next";
import ProjectView from "../projects/[id]/ProjectView";
import { DEMO_POSTS, DEMO_PROJECT, DEMO_REPORT_CHARS, DEMO_URLS } from "@/lib/demo-data";
import { MODEL } from "@/lib/env";

export const metadata: Metadata = { title: "Live demo" };

/** Public, read-only view of a real Shipnote run on the bundled sample app. No account, no data from any user. */
export default function Demo() {
  return <ProjectView project={DEMO_PROJECT} urls={DEMO_URLS} model={MODEL} reportChars={DEMO_REPORT_CHARS} posts={DEMO_POSTS} readOnly />;
}
