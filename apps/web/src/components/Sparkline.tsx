export function Sparkline({
  data,
  width = 120,
  height = 32,
}: {
  data: ReadonlyArray<number>;
  width?: number;
  height?: number;
}) {
  const clean = data.filter((v) => Number.isFinite(v));
  if (clean.length < 2) {
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="No sparkline data"
      >
        <line
          x1={2}
          y1={height / 2}
          x2={width - 2}
          y2={height / 2}
          stroke="var(--border-strong)"
          strokeWidth={1.2}
          strokeDasharray="3 3"
        />
      </svg>
    );
  }

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const padX = 2;
  const padY = 3;
  const innerW = Math.max(1, width - padX * 2);
  const innerH = Math.max(1, height - padY * 2);

  const points = clean
    .map((value, index) => {
      const x = padX + (index / (clean.length - 1)) * innerW;
      const y = padY + innerH - ((value - min) / span) * innerH;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");

  const first = clean[0] ?? 0;
  const last = clean[clean.length - 1] ?? 0;
  const stroke = last >= first ? "var(--long)" : "var(--short)";

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Price trend sparkline (${last >= first ? "up" : "down"})`}
      style={{ display: "block", overflow: "visible" }}
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}
