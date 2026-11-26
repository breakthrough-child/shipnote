import { habits } from "./data";
export default function Today() {
  return (
    <>
      <h1>Today</h1>
      <p>{habits.filter((h) => h.done).length} of {habits.length} habits done.</p>
      <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 12 }}>
        {habits.map((h) => (
          <li key={h.id} style={{ padding: 16, border: "1px solid #334155", borderRadius: 8, display: "flex", justifyContent: "space-between" }}>
            <span>{h.done ? "✔" : "○"} {h.name}</span><span>{h.streak} day streak</span>
          </li>
        ))}
      </ul>
    </>
  );
}
