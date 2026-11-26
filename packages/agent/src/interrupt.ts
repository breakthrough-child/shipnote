/**
 * Ctrl+C handling. The first interrupt stops the run cleanly: no new model call or upload starts, child processes
 * and browsers are killed. A second interrupt force-exits immediately.
 */
let presses = 0;
let interrupted = false;
const listeners = new Set<() => void>();
let cleanup: () => void = () => undefined;

export class InterruptedError extends Error {
  constructor() {
    super("Interrupted");
    this.name = "InterruptedError";
  }
}

export const isInterrupted = (): boolean => interrupted;

export function throwIfInterrupted(): void {
  if (interrupted) throw new InterruptedError();
}

/** Register a callback that runs when the first interrupt arrives (e.g. close a browser). Returns an unsubscribe. */
export function onInterrupt(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Called by the signal handlers (and by prompts, where readline swallows Ctrl+C). */
export function triggerInterrupt(): void {
  presses++;
  if (presses >= 2) {
    try { cleanup(); } catch { /* best effort */ }
    process.stderr.write("\nForce quit.\n");
    process.exit(130);
  }
  interrupted = true;
  process.stderr.write("\nStopping: no further model call or upload will start. Press Ctrl+C again to force quit.\n");
  try { cleanup(); } catch { /* best effort */ }
  for (const fn of [...listeners]) {
    try { fn(); } catch { /* best effort */ }
  }
}

export function installInterruptHandlers(onCleanup: () => void): void {
  cleanup = onCleanup;
  process.on("SIGINT", triggerInterrupt);
  process.on("SIGTERM", triggerInterrupt);
}

/** Test helper. */
export function resetInterruptForTests(): void {
  presses = 0;
  interrupted = false;
  listeners.clear();
}
