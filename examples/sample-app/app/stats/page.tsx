import { weekly } from "../data";
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export default function Stats() {
  return (
    <>
      <h1>Weekly completion</h1>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-end", height: 240 }}>
        {weekly.map((v, i) => (
          <div key={i} style={{ flex: 1, textAlign: "center" }}>
            <div style={{ height: v * 2, background: "#38bdf8", borderRadius: 4 }} />
            <small>{days[i]} {v}%</small>
          </div>
        ))}
      </div>
    </>
  );
}
