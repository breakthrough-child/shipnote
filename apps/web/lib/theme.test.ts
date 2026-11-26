import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const css = fs.readFileSync(path.join(__dirname, "../app/globals.css"), "utf8");

function tokens(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}
const lightBlock = css.match(/:root\s*{([\s\S]*?)\n}/)![1]!;
const darkBlock = css.match(/:root\[data-theme="dark"\]\s*{([\s\S]*?)\n}/)![1]!;
const fallbackBlock = css.match(/@media \(prefers-color-scheme: dark\)\s*{\s*:root:not\(\[data-theme\]\)\s*{([\s\S]*?)\n {2}}/)![1]!;

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

// Every foreground/background pairing the UI actually uses for text.
const TEXT_PAIRS: Array<[string, string]> = [
  ["text", "bg"], ["text", "surface"], ["text", "surface-2"],
  ["muted", "bg"], ["muted", "surface"], ["muted", "surface-2"],
  ["primary", "bg"], ["primary", "surface"], ["primary", "surface-2"],
  ["gold-ink", "bg"], ["gold-ink", "surface"],
  ["success", "bg"], ["success", "surface"],
  ["danger", "bg"], ["danger", "surface"],
  ["on-primary", "primary"], ["on-gold", "gold"],
];

describe.each([["light", tokens(lightBlock)], ["dark", tokens(darkBlock)]] as const)("%s theme meets WCAG AA (4.5:1)", (_name, t) => {
  it.each(TEXT_PAIRS)("%s on %s", (fg, bg) => {
    expect(ratio(t[fg]!, t[bg]!), `${fg} ${t[fg]} on ${bg} ${t[bg]}`).toBeGreaterThanOrEqual(4.5);
  });
});

describe("palette", () => {
  it("matches the Tyrian & Gilt spec", () => {
    const l = tokens(lightBlock), d = tokens(darkBlock);
    expect(l).toMatchObject({ bg: "#F6F1E7", surface: "#FFFDF8", primary: "#5B1A48", gold: "#A87A2E", text: "#1C1320", success: "#1F5E4C" });
    expect(d).toMatchObject({ bg: "#120B14", surface: "#1D1420", primary: "#C98BBE", gold: "#D4A955", text: "#F1EADF", success: "#5FB89A" });
  });
  it("no-JS system-dark fallback uses the same dark values", () => {
    const f = tokens(fallbackBlock), d = tokens(darkBlock);
    for (const k of Object.keys(f)) expect(f[k], k).toBe(d[k]);
  });
});
