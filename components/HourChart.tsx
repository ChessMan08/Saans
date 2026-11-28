import { hourLabel, type Slot } from "@/lib/air";

const W = 240;
const H = 80;

/**
 * 24 hourly PM2.5 bars drawn as SVG (presentation attributes only, so it works under a
 * strict CSP). It is decorative: the same information is given as text lists above it
 * and as a full table in the "hour by hour" disclosure, so nothing depends on colour.
 */
export function HourChart({ pm25, slots }: { pm25: readonly number[]; slots: readonly Slot[] }) {
  const max = Math.max(100, ...pm25);
  const step = W / pm25.length;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H + 12}`} aria-hidden="true" focusable="false">
      {pm25.map((value, h) => {
        const height = Math.max(1, (value / max) * H);
        return <rect key={h} className={`bar-${slots[h] ?? "neutral"}`} x={h * step + 0.6} y={H - height} width={step - 1.2} height={height} rx="1" />;
      })}
      {[0, 6, 12, 18].map((h) => (
        <text key={h} x={h * step} y={H + 9} fontSize="6" fill="#46595f">
          {hourLabel(h)}
        </text>
      ))}
    </svg>
  );
}
