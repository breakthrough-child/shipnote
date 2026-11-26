type Level = "info" | "warn" | "error" | "debug";
const isTTY = process.stderr.isTTY;
const COLORS: Record<Level, string> = { info: "\x1b[36m", warn: "\x1b[33m", error: "\x1b[31m", debug: "\x1b[90m" };

function emit(level: Level, msg: string, data?: Record<string, unknown>) {
  if (level === "debug" && !process.env["SHIPNOTE_DEBUG"]) return;
  if (process.env["SHIPNOTE_LOG_JSON"]) {
    process.stderr.write(JSON.stringify({ t: new Date().toISOString(), level, msg, ...data }) + "\n");
    return;
  }
  const tag = isTTY ? `${COLORS[level]}${level.toUpperCase().padEnd(5)}\x1b[0m` : level.toUpperCase().padEnd(5);
  const extra = data ? " " + JSON.stringify(data) : "";
  process.stderr.write(`${tag} ${msg}${extra}\n`);
}

export const log = {
  info: (m: string, d?: Record<string, unknown>) => emit("info", m, d),
  warn: (m: string, d?: Record<string, unknown>) => emit("warn", m, d),
  error: (m: string, d?: Record<string, unknown>) => emit("error", m, d),
  debug: (m: string, d?: Record<string, unknown>) => emit("debug", m, d),
};

/** Simple step progress display: "[2/6] Capturing…" */
export class Progress {
  private i = 0;
  constructor(private total: number) {}
  step(label: string) {
    this.i++;
    process.stderr.write(`${isTTY ? "\x1b[1m" : ""}[${this.i}/${this.total}] ${label}${isTTY ? "\x1b[0m" : ""}\n`);
  }
}
