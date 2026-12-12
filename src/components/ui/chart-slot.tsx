import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ResponsiveContainer } from "recharts";

// Drawing a chart is the heaviest thing a screen does. When a screen with
// several charts opens, drawing them all at once holds up the screen's
// entrance. Instead, charts take turns: one per frame, after the screen has
// started to move, with a soft placeholder until each one's turn comes.

const waiting: Array<() => void> = [];
let pumping = false;

function nextTurn() {
  pumping = true;
  requestAnimationFrame(() => {
    // The timeout lets the frame paint before the next chart is built.
    window.setTimeout(() => {
      waiting.shift()?.();
      if (waiting.length > 0) {
        nextTurn();
      } else {
        pumping = false;
      }
    }, 0);
  });
}

function takeTurn(start: () => void) {
  waiting.push(start);
  if (!pumping) {
    nextTurn();
  }
}

// Fills its parent, which must have a height, like ResponsiveContainer.
export function ChartSlot({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    takeTurn(() => mounted && setReady(true));
    return () => {
      mounted = false;
    };
  }, []);

  if (!ready) {
    return <div aria-hidden className="size-full rounded-lg bg-sunken opacity-60" />;
  }
  return (
    <div className="chart-in size-full">
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}
