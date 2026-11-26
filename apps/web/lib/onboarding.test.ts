import { describe, expect, it } from "vitest";
import { nextStep, onboardingSteps, type OnboardingState } from "./onboarding";

const fresh: OnboardingState = { keySet: false, cliLinked: false, nodeConfirmed: false, hasProjects: false };
const done = (s: OnboardingState) => Object.fromEntries(onboardingSteps(s).map((x) => [x.id, x.done]));

describe("Get started checklist", () => {
  it("a brand new user has nothing ticked and starts at Node.js", () => {
    expect(done(fresh)).toEqual({ node: false, key: false, link: false, run: false, review: false });
    expect(nextStep(onboardingSteps(fresh))).toBe("node");
  });

  it("ticks the key step when a key is saved", () => {
    expect(done({ ...fresh, keySet: true }).key).toBe(true);
    expect(nextStep(onboardingSteps({ ...fresh, keySet: true }))).toBe("node");
  });

  it("ticks Node.js when the person confirms it", () => {
    const s = { ...fresh, nodeConfirmed: true };
    expect(done(s).node).toBe(true);
    expect(nextStep(onboardingSteps(s))).toBe("key");
  });

  it("ticks the link step when the CLI has linked, and that implies Node.js is installed", () => {
    const d = done({ ...fresh, cliLinked: true });
    expect(d).toMatchObject({ node: true, link: true, key: false, run: false });
  });

  it("having a project implies Node, linked and ran; reviewing stays a pointer, not a task", () => {
    const d = done({ ...fresh, hasProjects: true });
    expect(d).toMatchObject({ node: true, link: true, run: true, review: false });
  });

  it("points at the first step still to do, in order", () => {
    expect(nextStep(onboardingSteps({ ...fresh, nodeConfirmed: true, keySet: true }))).toBe("link");
    expect(nextStep(onboardingSteps({ ...fresh, nodeConfirmed: true, keySet: true, cliLinked: true }))).toBe("run");
    expect(nextStep(onboardingSteps({ keySet: true, cliLinked: true, nodeConfirmed: true, hasProjects: true }))).toBe("review");
  });
});
