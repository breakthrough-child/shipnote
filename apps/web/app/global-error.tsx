"use client";

/** Last resort when the root layout itself fails: no app CSS or fonts are available here, so styles are inline. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#F6F1E7", color: "#1C1320", fontFamily: "system-ui, sans-serif", padding: 24, textAlign: "center" }}>
        <div style={{ maxWidth: 480 }}>
          <h1 style={{ fontFamily: "Georgia, serif", fontSize: 36, margin: "0 0 12px" }}>Shipnote hit a problem.</h1>
          <p style={{ color: "#5E5160", lineHeight: 1.6 }}>Your data is safe. Try again, and if it keeps happening come back in a few minutes.</p>
          <button onClick={reset} style={{ marginTop: 16, background: "#A87A2E", color: "#1C1320", border: 0, borderRadius: 999, padding: "10px 22px", fontWeight: 600, fontSize: 15, cursor: "pointer" }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
