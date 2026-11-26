import type { ReactNode } from "react";
export const metadata = { title: "Habit Tracker" };
export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui", margin: 0, background: "#0f172a", color: "#e2e8f0" }}>
        <nav style={{ display: "flex", gap: 16, padding: "16px 32px", borderBottom: "1px solid #334155" }}>
          <strong>Habit Tracker</strong><a href="/" style={{ color: "#38bdf8" }}>Today</a><a href="/stats" style={{ color: "#38bdf8" }}>Stats</a>
        </nav>
        <main style={{ padding: 32, maxWidth: 900, margin: "0 auto" }}>{children}</main>
      </body>
    </html>
  );
}
