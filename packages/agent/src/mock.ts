import { PortfolioFactsSchema } from "@shipnote/shared";
import type { Analysis } from "./analyze.js";
import type { ModelOutput } from "./generate.js";
import { estimateTokens, type Usage } from "./cost.js";

/** SHIPNOTE_MOCK_MODEL=1: no API request, no key needed, deterministic output built from the real analysis. */
export const isMockModel = (): boolean => process.env["SHIPNOTE_MOCK_MODEL"] === "1";

const list = (xs: string[], n = 3): string => xs.slice(0, n).join(", ");

/** Realistic fixture output that passes the same quality checks as real output. */
export function mockOutput(a: Analysis): ModelOutput {
  const { name, stack, routes, keyFiles, commitCount } = a.report;
  const facts = a.report.facts ?? PortfolioFactsSchema.parse({ commitCount });
  const evidence = [
    `- ${commitCount} commit${commitCount === 1 ? "" : "s"}${facts.firstCommitDate ? ` between ${facts.firstCommitDate} and ${facts.lastCommitDate ?? facts.firstCommitDate}` : ""}.`,
    ...(facts.testFiles ? [`- ${facts.testFiles} test file${facts.testFiles === 1 ? "" : "s"}${facts.testCases ? ` with ${facts.testCases} test cases defined (counted in the code, not run)` : ""}.`] : []),
    ...(facts.tagCount ? [`- ${facts.tagCount} release tag${facts.tagCount === 1 ? "" : "s"}, newest ${facts.tags[0]}.`] : []),
    ...(facts.coveragePct !== null ? [`- ${facts.coveragePct}% line coverage in the project's own coverage report.`] : []),
    ...(facts.screenshotCount ? [`- ${facts.screenshotCount} screenshots were captured from the running app.`] : []),
  ];
  const stackLine = list(stack, 6) || "plain code";
  const files = keyFiles.slice(0, 3);
  const f1 = files[0] ?? "the main entry file";
  const f2 = files[1] ?? f1;
  const routeLine = routes.length ? `${routes.length} routes including ${list(routes, 3)}` : "a single entry point";
  return {
    briefing: {
      whatIBuilt: `${name} is a ${stackLine} project with ${routeLine}. The core logic lives in ${f1}${f2 !== f1 ? ` and ${f2}` : ""}. (Mock output: no model was called.)`,
      stack,
      keyDecisions: [
        { decision: `Kept the entry logic in ${f1}`, why: "One obvious place to read first, which keeps the project easy to explain." },
        { decision: `Used ${stack[0] ?? "the standard toolchain"}`, why: "It matches the files and scripts present in the repository." },
      ],
      impressive: [`${routeLine}`, `${commitCount} commits of history to point to`, `Clear separation between ${f1} and ${f2}`],
      interviewQuestions: [
        { question: `Why did you structure ${name} the way you did?`, answer: `I kept the entry logic in ${f1} so a reader can follow the flow from one file, and added modules only when a second use appeared.` },
        { question: "What would you change with another week?", answer: "I would add tests around the riskiest module and measure real usage before optimising anything." },
      ],
      shouldBeAbleToExplain: [`How ${f1} works end to end`, `Why ${stack[0] ?? "this stack"} was chosen`, "How the project is started and deployed"],
    },
    linkedinVariants: [
      { style: "story", text: `I wrote up ${name} from the real code. It is a ${stackLine} project with ${routeLine}. The part I would point to is ${f1}, where the main logic sits, and the history shows ${commitCount} commits getting it there. This text is mock fixture output used for testing.` },
      { style: "technical", text: `One detail in ${name}: the main logic lives in ${f1}, built with ${stackLine}. Keeping it in one place made it simple to test and explain. This text is mock fixture output used for testing.` },
      { style: "short", text: `${name}: a ${stackLine} project with ${routeLine}. Mock fixture output.` },
    ],
    portfolio: {
      title: name,
      shortDescription: `${name} is a ${stackLine} project with ${routeLine}, and its output is meant to be reviewed by a person.`,
      category: "Web",
      technologies: stack.slice(0, 8),
      status: facts.liveUrl ? "launched" : "active",
      seoTitle: `${name}: a ${stackLine} project`.slice(0, 60),
      seoDescription: `${name} is a ${stackLine} project with ${routeLine}. Mock fixture output.`.slice(0, 160),
      context: `Personal project, ${commitCount} commits${facts.firstCommitDate ? ` from ${facts.firstCommitDate} to ${facts.lastCommitDate ?? facts.firstCommitDate}` : ""}. ${facts.liveUrl ? `A live URL was verified: ${facts.liveUrl.url}.` : "Not deployed: no live URL was verified."} (Mock fixture output: no model was called.)`,
      problem: `I wanted ${name} to be small enough to explain in a minute, with its main logic in ${f1}.`,
      system: `The main logic lives in ${f1}. It is built with ${stackLine} and has ${routeLine}.`,
      evidence: evidence.join("\n"),
      result: `The project is written up from its real code and history. Nothing here was measured beyond the facts above.`,
      learned: `- Keep the entry logic in one obvious place so it is easy to explain.\n- Say what was verified, and say nothing more.`,
      limits: `${facts.liveUrl ? "" : "- Not deployed: no live URL was verified.\n"}- Tests were counted in the code, not run by Shipnote.\n- This text is mock fixture output used for testing.`,
      extraLinks: [],
      projectImage: null,
      gallery: [],
      summary: `${name} is a ${stackLine} project.\nIts main logic lives in ${f1}.\nIt has ${routeLine}.\nNot deployed unless a live URL was verified.`,
    },
    cv: {
      name,
      role: "Developer",
      tech: stack.slice(0, 6),
      bulletSets: [
        { style: "balanced", bullets: [`Built ${name} with ${stackLine}, covering ${routeLine}.`, `Structured the main logic in ${f1} for easy testing and review.`, `Kept the project explainable with ${commitCount} focused commits.`] },
        { style: "technical", bullets: [`Implemented the core flow in ${f1} using ${list(stack, 3) || "the standard toolchain"}.`, `Organised ${routeLine} around ${f2} so each route has one clear entry point.`] },
        { style: "concise", bullets: [`Built ${name} using ${list(stack, 2) || "plain code"}.`, `Delivered ${routeLine}.`] },
      ],
    },
  };
}

/** Fake but plausible token usage so cost output can be exercised for free. */
export function mockUsage(a: Analysis, imageCount: number): Usage {
  return { input: 600, output: 2400, cacheCreation: estimateTokens(a.context.length) + imageCount * 700, cacheRead: 0 };
}
