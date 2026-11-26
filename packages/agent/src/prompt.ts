import readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import { InterruptedError, triggerInterrupt } from "./interrupt.js";

export interface ConfirmOptions {
  /** Answer used for an empty line. */
  defaultYes: boolean;
  /** --yes: answer yes without asking. */
  yes?: boolean;
  /** Injected streams (tests). */
  input?: Readable;
  output?: Writable;
}

const YES = /^\s*y(es)?\s*$/i;
const NO = /^\s*n(o)?\s*$/i;

const waitMs = (): number => Number(process.env["SHIPNOTE_PROMPT_TIMEOUT_MS"]) || 15_000;

/** Reads lines from a non-interactive stream one at a time, without losing lines that arrive together (e.g. "n\ny\n"). */
class LineReader {
  private queue: string[] = [];
  private waiters: Array<(line: string | null) => void> = [];
  private ended = false;
  private rl: readline.Interface;

  constructor(input: Readable) {
    this.rl = readline.createInterface({ input, terminal: false });
    this.rl.on("line", (l) => {
      const w = this.waiters.shift();
      if (w) w(l);
      else this.queue.push(l);
    });
    this.rl.on("close", () => {
      this.ended = true;
      for (const w of this.waiters.splice(0)) w(null);
    });
  }

  /** The next line, or null if the stream ended or nothing arrived in time. */
  next(timeoutMs: number): Promise<string | null> {
    const queued = this.queue.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    if (this.ended) return Promise.resolve(null);
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.waiters = this.waiters.filter((w) => w !== done); resolve(null); }, timeoutMs);
      const done = (line: string | null) => { clearTimeout(t); resolve(line); };
      this.waiters.push(done);
    });
  }

  close(): void {
    this.rl.close();
  }
}

let shared: LineReader | null = null;

/** Release stdin so the process can exit (call when the run is over). */
export function closePrompts(): void {
  shared?.close();
  shared = null;
}

function parse(line: string, defaultYes: boolean): boolean {
  if (YES.test(line)) return true;
  if (NO.test(line)) return false;
  return defaultYes && line.trim() === "";
}

/**
 * Ask a Y/n question. Never answers yes on its own except with --yes: if there is nobody to ask
 * (stdin closed or not interactive and nothing piped in time), the answer is NO so scripts cannot spend money by accident.
 */
export async function confirm(question: string, opts: ConfirmOptions): Promise<boolean> {
  const out = opts.output ?? process.stderr;
  const hint = opts.defaultYes ? "[Y/n]" : "[y/N]";
  if (opts.yes) {
    out.write(`${question} ${hint} yes (--yes)\n`);
    return true;
  }
  const input = opts.input ?? process.stdin;
  const interactive = !!(input as { isTTY?: boolean }).isTTY;

  if (!interactive) {
    out.write(`${question} ${hint} `);
    const reader = opts.input ? new LineReader(input) : (shared ??= new LineReader(input));
    const line = await reader.next(waitMs());
    if (opts.input) reader.close();
    if (line === null) {
      out.write("\n(no answer available: treating as No. Pass --yes to run non-interactively.)\n");
      return false;
    }
    out.write(`${line}\n`);
    return parse(line, opts.defaultYes);
  }

  // A real terminal: ask once and wait as long as the person needs.
  return new Promise<boolean>((resolve, reject) => {
    const rl = readline.createInterface({ input, output: out, terminal: true });
    let answered = false;
    rl.on("SIGINT", () => {
      answered = true;
      rl.close();
      triggerInterrupt();
      reject(new InterruptedError());
    });
    rl.on("close", () => {
      if (!answered) {
        answered = true;
        out.write("\n(no answer available: treating as No. Pass --yes to run non-interactively.)\n");
        resolve(false);
      }
    });
    rl.question(`${question} ${hint} `, (line) => {
      answered = true;
      rl.close();
      resolve(parse(line, opts.defaultYes));
    });
  });
}
