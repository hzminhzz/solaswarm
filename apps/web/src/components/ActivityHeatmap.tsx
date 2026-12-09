const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const HOURS = Array.from({ length: 24 }, (_, idx) => idx);

function cellBackground(count: number, maxCount: number): string {
  if (count <= 0 || maxCount <= 0) {
    return "var(--bg-canvas)";
  }
  const ratio = count / maxCount;
  if (ratio >= 0.75) return "rgba(22, 199, 132, 0.92)";
  if (ratio >= 0.5) return "rgba(22, 199, 132, 0.62)";
  if (ratio >= 0.25) return "rgba(56, 189, 248, 0.45)";
  return "rgba(56, 189, 248, 0.2)";
}

export function ActivityHeatmap({
  cells,
}: {
  cells: ReadonlyArray<{
    readonly dayOfWeek: number;
    readonly hourUtc: number;
    readonly count: number;
  }>;
}) {
  const lookup = new Map<string, number>();
  let maxCount = 0;

  for (const cell of cells) {
    const day = Math.trunc(cell.dayOfWeek);
    const hour = Math.trunc(cell.hourUtc);
    if (day < 0 || day > 6 || hour < 0 || hour > 23) continue;
    const key = `${day}:${hour}`;
    const next = (lookup.get(key) ?? 0) + Math.max(0, cell.count);
    lookup.set(key, next);
    if (next > maxCount) maxCount = next;
  }

  return (
    <div className="heatmap-wrap" role="region" aria-label="UTC trading activity heatmap">
      <div className="heatmap-grid">
        <span className="heatmap-day-label">UTC</span>
        {HOURS.map((hour) => (
          <span key={`hdr-${hour}`} className="heatmap-hour-label">
            {hour % 3 === 0 ? String(hour).padStart(2, "0") : ""}
          </span>
        ))}

        {DAY_LABELS.map((dayLabel, dayIdx) => (
          <div key={dayLabel} style={{ display: "contents" }}>
            <span className="heatmap-day-label">{dayLabel}</span>
            {HOURS.map((hour) => {
              const count = lookup.get(`${dayIdx}:${hour}`) ?? 0;
              const hourLabel = `${String(hour).padStart(2, "0")}:00 UTC`;
              return (
                <span
                  key={`${dayIdx}-${hour}`}
                  className="heatmap-cell"
                  style={{ backgroundColor: cellBackground(count, maxCount) }}
                  title={`${dayLabel} ${hourLabel}: ${count} ${count === 1 ? "trade" : "trades"}`}
                  aria-label={`${dayLabel} ${hourLabel}, ${count} trades`}
                />
              );
            })}
          </div>
        ))}
      </div>

      <div
        className="caption"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <span>7 × 24 UTC trade execution density</span>
        <span className="mono">
          {maxCount > 0
            ? `Peak slot: ${maxCount} fills (summed across window)`
            : "No fills recorded in window"}
        </span>
      </div>
    </div>
  );
}
