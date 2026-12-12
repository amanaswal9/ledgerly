import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { dyeColour, dyeText } from "@/lib/colours";
import type { Dye } from "@/lib/colours";

// The card shapes. Each kind of entry has its own, so they can be told apart
// in a stack without reading the label.
//   plain    spending
//   ticket   income, with notches on both sides
//   split    a transfer, in the colours of the two accounts
//   outline  a bill that is not paid yet
//   receipt  a refund, with a torn top edge
//   folded   money lent or borrowed, with a folded corner like a note
//   thin     a balance correction: just a fine outline
export type CardShape = "plain" | "ticket" | "split" | "outline" | "receipt" | "folded" | "thin";

// One coloured piece of the bar along the bottom of a card.
export interface CardBarPart {
  dye: Dye;
  value: number;
  label: string;
}

interface EntryCardProps {
  shape: CardShape;
  // The card colour. A split card takes the two account colours.
  dye?: Dye;
  splitDyes?: [Dye, Dye];
  // Small text in the top corner, such as "Spending" or "Income".
  kind: string;
  // One line above the title: category, account and date.
  detail: ReactNode;
  title: ReactNode;
  amount: ReactNode;
  // Things for the top right corner: recurring mark, receipts, buttons.
  corner?: ReactNode;
  // A control before the kind label, such as a selection checkbox.
  lead?: ReactNode;
  // A bar showing how the amount is made up: the parts of a split bill, or
  // an EMI's principal and interest.
  bar?: CardBarPart[];
  className?: string;
}

export function EntryCard({ shape, dye = "ash", splitDyes, kind, detail, title, amount, corner, lead, bar, className }: EntryCardProps) {
  const colours = splitDyes ?? [dye, dye];
  const background =
    shape === "outline" || shape === "thin"
      ? undefined
      : shape === "split"
        ? `linear-gradient(90deg, ${dyeColour(colours[0])} 0 50%, ${dyeColour(colours[1])} 50% 100%)`
        : dyeColour(dye);

  return (
    <article
      className={cn("entry-card", `entry-card-${shape}`, className)}
      style={{ background, color: shape === "outline" || shape === "thin" ? undefined : dyeText(dye) }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {lead}
          <span className="truncate text-[0.72rem] font-semibold opacity-85">{kind}</span>
        </div>
        {corner && <div className="flex shrink-0 items-center gap-1">{corner}</div>}
      </div>
      <div className="mt-auto pt-2">
        <p className="truncate text-[0.76rem] opacity-85">{detail}</p>
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 truncate text-[1.02rem] font-semibold">{title}</p>
          <p className="figure text-[1.02rem] font-semibold">{amount}</p>
        </div>
        {bar && bar.length > 0 && (
          <div className="entry-card-bar" role="img" aria-label={bar.map((part) => part.label).join(", ")}>
            {bar.map((part, index) => (
              <i key={index} style={{ flexGrow: part.value, background: dyeColour(part.dye) }} />
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

// Cards overlap a little, like a stack of slips in a wallet.
export function CardStack({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("card-stack", className)}>{children}</div>;
}
