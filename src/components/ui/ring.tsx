import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";

interface RingProps {
  // How much is used, and of how much. Zero or a negative limit shows empty.
  value: number;
  max: number;
  // The category's colour, as a CSS value. Over the limit always shows sindoor.
  colour: string;
  // Read out by screen readers, such as "Groceries budget, 23% used".
  label: string;
  size?: number;
  className?: string;
}

// A budget drawn as a ring that fills clockwise from the top. The middle
// shows the percentage used, or "Over" once the limit is passed.
export function Ring({ value, max, colour, label, size = 76, className }: RingProps) {
  const ratio = max > 0 ? value / max : 0;
  const over = ratio > 1;
  const stroke = Math.max(7, Math.round(size / 8.5));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = Math.min(Math.max(ratio, 0), 1) * circumference;

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={cn("shrink-0", className)}
    >
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--rule)" strokeWidth={stroke} />
      {filled > 0 && (
        <circle
          className="ring-arc"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={over ? "var(--sindoor)" : colour}
          strokeWidth={stroke}
          // Drawn as a full-length dash pushed back by the empty part, so the
          // offset can be animated from empty to its value.
          strokeDasharray={circumference}
          strokeDashoffset={circumference - filled}
          style={{ "--ring-empty": circumference } as CSSProperties}
          strokeLinecap={over || filled >= circumference ? "butt" : "round"}
          // Start at twelve o'clock instead of three.
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
      <text
        x="50%"
        y="50%"
        dominantBaseline="central"
        textAnchor="middle"
        fill="currentColor"
        fontSize={size / 5}
        fontWeight={700}
      >
        {over ? "Over" : `${Math.round(ratio * 100)}%`}
      </text>
    </svg>
  );
}
