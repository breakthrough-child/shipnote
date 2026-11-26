import type { Analysis } from "./analyze.js";
import type { ModelOutput } from "./generate.js";
import { estimateTokens, type Usage } from "./cost.js";

/** SHIPNOTE_MOCK_MODEL=1: no API request, no key needed, deterministic output built from the real analysis. */
export const isMockModel = (): boolean => process.env["SHIPNOTE_MOCK_MODEL"] === "1";

const list = (xs: string[], n = 3): string => xs.slice(0, n).join(", ");

/** Realistic fixture output that passes the same quality checks as real output. */
export function mockOutput(a: Analysis): ModelOutput {
  const { name, stack, routes, keyFiles, commitCount } = a.report;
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
      short: {
        title: name,
        summary: `A ${stackLine} project with ${routeLine}.`,
        highlights: [routeLine, `${commitCount} commits`],
      },
      long: {
        title: name,
        summary: `A ${stackLine} project with ${routeLine}. The main logic sits in ${f1}, and the history shows ${commitCount} commits getting it there.`,
        problem: `I wanted ${name} to be small enough to explain in a minute.`,
        solution: `The main logic sits in ${f1}; the rest of the project supports it with ${list(stack, 4) || "standard tooling"}.`,
        stack,
        highlights: [routeLine, `${commitCount} commits`, `Entry logic in ${f1}`],
      },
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
