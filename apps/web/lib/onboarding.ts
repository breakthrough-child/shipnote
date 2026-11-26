export type StepId = "node" | "key" | "link" | "run" | "review";

export interface OnboardingState {
  /** An Anthropic key is saved in Settings. */
  keySet: boolean;
  /** The CLI has linked to this account (recorded when /cli-auth hands over the session). */
  cliLinked: boolean;
  /** The person ticked "I have Node.js 20+" (the website cannot detect this itself). */
  nodeConfirmed: boolean;
  /** At least one project has been uploaded. */
  hasProjects: boolean;
}

export interface OnboardingStep { id: StepId; done: boolean }

/**
 * Which "Get started" steps are done. Later steps imply earlier ones that cannot be detected from a website:
 * if the CLI has linked or a project exists, Node.js is obviously installed.
 */
export function onboardingSteps(s: OnboardingState): OnboardingStep[] {
  const link = s.cliLinked || s.hasProjects;
  const run = s.hasProjects;
  return [
    { id: "node", done: s.nodeConfirmed || link || run },
    { id: "key", done: s.keySet },
    { id: "link", done: link },
    { id: "run", done: run },
    { id: "review", done: false }, // reviewing is ongoing: this step is a pointer, not a task to complete
  ];
}

/** The first step still to do, which the UI highlights. */
export function nextStep(steps: OnboardingStep[]): StepId | null {
  return steps.find((s) => !s.done)?.id ?? null;
}

export const NODE_OK_KEY = "shipnote-node-ok";
