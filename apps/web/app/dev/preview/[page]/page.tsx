import { notFound } from "next/navigation";
import CvPage from "@/app/cv/page";
import SettingsPage from "@/app/settings/page";
import ProjectsHome from "@/components/ProjectsHome";
import ProjectView from "@/app/projects/[id]/ProjectView";
import { PREVIEW_ATTENTION, PREVIEW_MIXED, PREVIEW_PROJECT, PREVIEW_URLS } from "@/lib/preview-data";
import { draftPosts } from "@/lib/draftPosts";
import { DEMO_REPORT_CHARS } from "@/lib/demo-data";
import { MODEL } from "@/lib/env";

const ROWS = [
  { id: "1", name: "Habit Tracker", status: "approved" as const, summary: "A two-page Next.js app showing daily habits with streaks and a weekly completion bar chart.", updated: "24 Nov 2026" },
  { id: "2", name: "Shipnote", status: "draft" as const, summary: "A CLI and dashboard that turn a finished project into a briefing, LinkedIn post, portfolio entry and CV line.", updated: "23 Nov 2026" },
  { id: "3", name: "Recipe Box", status: "published" as const, summary: "A small Express and SQLite service for saving and searching recipes.", updated: "19 Nov 2026" },
];

/** Dev-only previews of pages that need a login, used by scripts/screenshots.mjs with mocked API responses. 404 in production. */
export default async function Preview({ params }: { params: Promise<{ page: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { page } = await params;
  if (page === "settings") return <SettingsPage />;
  if (page === "cv") return <CvPage />;
  if (page === "projects") return <ProjectsHome rows={ROWS} />;
  if (page === "projects-empty") return <ProjectsHome rows={[]} onboarding={{ keySet: false, cliLinked: false }} />;
  if (page === "projects-progress") return <ProjectsHome rows={[]} onboarding={{ keySet: true, cliLinked: false }} />;
  const draftPostsFor = () => draftPosts("preview", PREVIEW_PROJECT.linkedin);
  const view = (posts: Parameters<typeof ProjectView>[0]["posts"], extra: Partial<Pick<Parameters<typeof ProjectView>[0], "postsProblem" | "linkedinState" | "cvState" | "pastPost">> = {}) =>
    <ProjectView project={PREVIEW_PROJECT} urls={PREVIEW_URLS} model={MODEL} reportChars={DEMO_REPORT_CHARS} posts={posts} {...extra} />;
  if (page === "project") return view(PREVIEW_MIXED);
  if (page === "project-attention") return view(PREVIEW_ATTENTION);
  if (page === "project-migration") return view(null, { postsProblem: "migration" });
  if (page === "project-disconnected") return view(draftPostsFor(), { linkedinState: "not_connected" });
  if (page === "project-expired") return view(draftPostsFor(), { linkedinState: "expired" });
  if (page === "project-pastpost") return view(draftPostsFor(), { pastPost: { url: "https://www.linkedin.com/feed/update/urn:li:ugcPost:7530944586077306881/" } });
  if (page === "project-portfolio") return <ProjectView project={PREVIEW_PROJECT} urls={PREVIEW_URLS} model={MODEL} reportChars={DEMO_REPORT_CHARS} posts={PREVIEW_MIXED} portfolioMode="supabase" />;
  if (page === "project-cv-added") return view(PREVIEW_MIXED, { cvState: { hasMasterCv: true, inCv: true } });
  if (page === "project-cv-nomaster") return view(PREVIEW_MIXED, { cvState: { hasMasterCv: false, inCv: false } });
  notFound();
}
