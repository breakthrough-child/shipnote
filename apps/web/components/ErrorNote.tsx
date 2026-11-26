import Link from "next/link";
import { btnSecondary } from "@/lib/ui";

export interface ApiProblem { message: string; code?: string }

const box = "space-y-3 rounded-xl border border-[var(--line-strong)] bg-surface2 px-4 py-3 text-sm text-text";

/** An API failure with the next step attached: open Settings, add credit, reconnect LinkedIn, or just wait. */
export default function ErrorNote({ problem }: { problem: ApiProblem }) {
  const { message, code } = problem;
  const action =
    code === "NO_API_KEY" || code === "INVALID_API_KEY" ? <Link href="/settings#key" className={btnSecondary}>Open Settings</Link>
    : code === "USAGE_LIMIT_REACHED" ? <a href="https://console.anthropic.com/settings/limits" target="_blank" rel="noreferrer" className={btnSecondary}>Open Anthropic limits</a>
    : code === "OUT_OF_CREDIT" ? <a href="https://console.anthropic.com/settings/billing" target="_blank" rel="noreferrer" className={btnSecondary}>Open Anthropic billing</a>
    : code === "LINKEDIN_RECONNECT" || code === "LINKEDIN_NOT_CONNECTED" ? <a href="/api/linkedin/connect" className={btnSecondary}>Reconnect LinkedIn</a>
    : code === "LINKEDIN_PERMISSION" ? <Link href="/settings#linkedin" className={btnSecondary}>Open LinkedIn settings</Link>
    : null;
  return (
    <div role="alert" className={action ? box : "text-sm text-danger"}>
      <p className={action ? "" : "text-danger"}>{message}</p>
      {action}
    </div>
  );
}
