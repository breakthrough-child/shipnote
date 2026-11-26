import GetStarted from "@/components/GetStarted";
import ProjectList, { type ProjectCard } from "@/components/ProjectList";
import RunAnother from "@/components/RunAnother";
import { eyebrow } from "@/lib/ui";

/**
 * The signed-in home page. No projects: the "Get started" checklist. With projects: a small collapsible
 * "Run another project" card, then the grid. Shared by the real page and the dev preview.
 */
export default function ProjectsHome({ rows, error, onboarding }: { rows: ProjectCard[]; error?: string; onboarding?: { keySet: boolean; cliLinked: boolean } }) {
  return (
    <div className="space-y-8">
      <div className="space-y-2"><p className={eyebrow}>Your work</p><h1 className="text-4xl">Projects</h1></div>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {rows.length === 0 && !error && <GetStarted keySet={onboarding?.keySet ?? false} cliLinked={onboarding?.cliLinked ?? false} />}
      {rows.length > 0 && (
        <>
          <RunAnother />
          <ProjectList projects={rows} />
        </>
      )}
    </div>
  );
}
