import { budgets as budgetsApi } from "@/lib/api";
import type { BudgetProgress } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { useAsync } from "@/lib/use-async";
import { Amount } from "@/components/ui/amount";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorState, LoadingRows, ProgressBar } from "@/components/ui/feedback";

interface BudgetHistoryDialogProps {
  budget: BudgetProgress;
  // The latest period shown is the one that contains this date.
  on: string;
  onClose: () => void;
}

// One budget's recent periods, one under another, so they can be compared.
export function BudgetHistoryDialog({ budget, on, onClose }: BudgetHistoryDialogProps) {
  const { data, error, reload } = useAsync(() => budgetsApi.history(budget.id, on), [budget.id, on]);

  return (
    <Dialog
      open
      title={`${budget.name}: past periods`}
      description="Earlier periods are measured against the amount the budget is set to now."
      onClose={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <LoadingRows />
      ) : (
        <>
          <AverageSpending periods={data} />
          <ul>
            {data.map((period) => (
              <PeriodRow key={period.periodStart} period={period} />
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}

// The average leaves out the newest period, which may not be over yet.
function AverageSpending({ periods }: { periods: BudgetProgress[] }) {
  const earlier = periods.slice(1);
  if (earlier.length === 0) {
    return <p className="text-sm text-muted">There are no earlier periods to compare with yet.</p>;
  }
  const average = Math.round(earlier.reduce((sum, period) => sum + period.spent, 0) / earlier.length);
  return (
    <p className="text-sm">
      Average spent in the {earlier.length === 1 ? "earlier period" : `${earlier.length} earlier periods`}:{" "}
      <Amount value={average} currency={periods[0].currency} className="font-semibold" />
    </p>
  );
}

function PeriodRow({ period }: { period: BudgetProgress }) {
  const { currency } = period;
  const dates = `${formatDate(period.periodStart)} to ${formatDate(period.periodEnd)}`;
  const overspent = period.remaining < 0;

  return (
    <li className="border-t border-rule py-3">
      <div className="flex flex-wrap justify-between gap-x-4 text-sm">
        <p className="font-medium">{dates}</p>
        <p>
          <Amount value={period.spent} currency={currency} className="font-semibold" /> of{" "}
          <Amount value={period.allocated} currency={currency} />
        </p>
      </div>
      <div className="mt-2">
        <ProgressBar value={period.spent} max={period.allocated} label={`Used from ${dates}`} />
      </div>
      <p className={`mt-1 text-right text-[0.8rem] ${overspent ? "text-negative" : "text-muted"}`}>
        <Amount value={Math.abs(period.remaining)} currency={currency} /> {overspent ? "over" : "left"}
      </p>
    </li>
  );
}
