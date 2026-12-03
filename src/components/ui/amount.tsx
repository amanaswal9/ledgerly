import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { usePreferences } from "@/app/preferences";

interface AmountProps {
  // Minor units.
  value: number;
  currency: string;
  // How to colour the figure. "flow" paints gains green and losses red and
  // adds a plus sign. "plain" leaves it in the text colour.
  tone?: "plain" | "flow";
  className?: string;
}

// A money figure in aligned digits, formatted for the user's locale.
export function Amount({ value, currency, tone = "plain", className }: AmountProps) {
  const { locale } = usePreferences();
  const flow = tone === "flow";

  return (
    <span
      className={cn(
        "figure",
        flow && value > 0 && "text-accent",
        flow && value < 0 && "text-negative",
        className,
      )}
    >
      {formatMoney(value, currency, { locale, signed: flow })}
    </span>
  );
}
