import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { goals as goalsApi, recurring as recurringApi, transactions as transactionsApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate, fromIso, today } from "@/lib/dates";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Amount } from "@/components/ui/amount";
import { Button, IconButton } from "@/components/ui/button";
import { Badge, ErrorState, LoadingRows, PageHeader } from "@/components/ui/feedback";
import {
  buildItems,
  groupByDate,
  monthGrid,
  shiftAnchor,
  visibleRange,
  weekDays,
} from "./calendar-items";
import type { CalendarItem, CalendarView } from "./calendar-items";

const views: { id: CalendarView; label: string }[] = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
  { id: "agenda", label: "Agenda" },
];

// The most entries loaded for one visible period, which is also the most
// the backend returns in one page.
const RECORDED_LIMIT = 500;

const kindLabels: Record<CalendarItem["kind"], string> = {
  income: "Income",
  expense: "Expense",
  goal: "Goal target",
};

// "Thursday, 3 December"
function formatDay(iso: string, locale?: string): string {
  return fromIso(iso).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
}

export function CalendarPage() {
  const { locale } = usePreferences();
  const [view, setView] = useState<CalendarView>("month");
  // Any day inside the period on screen.
  const [anchor, setAnchor] = useState(today());
  const [selectedDay, setSelectedDay] = useState(today());

  const range = visibleRange(view, anchor);
  const { data, error, loading, reload } = useAsync(
    async () => ({
      occurrences: await recurringApi.upcoming(range.to),
      // Entries already on the books in this period. The ones that came from
      // a recurring rule are shown as recorded, so past dates stay visible.
      entries: (await transactionsApi.list({ from: range.from, to: range.to, limit: RECORDED_LIMIT })).rows,
      goals: await goalsApi.list(),
    }),
    [range.from, range.to],
  );

  const items = data ? buildItems(data.occurrences, data.entries, data.goals, range) : [];
  const byDate = groupByDate(items);

  const heading =
    view === "week"
      ? `${formatDate(range.from, locale)} to ${formatDate(range.to, locale)}`
      : fromIso(anchor).toLocaleDateString(locale, { month: "long", year: "numeric" });

  const goToToday = () => {
    setAnchor(today());
    setSelectedDay(today());
  };

  return (
    <>
      <PageHeader
        title="Financial Calendar"
        description="Recurring income and payments, both recorded and still waiting, and the target dates of your savings goals. Record or skip a payment under Recurring Payments."
      />

      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <IconButton
            label={view === "week" ? "Previous week" : "Previous month"}
            onClick={() => setAnchor(shiftAnchor(view, anchor, -1))}
          >
            <ChevronLeft size={18} />
          </IconButton>
          <IconButton
            label={view === "week" ? "Next week" : "Next month"}
            onClick={() => setAnchor(shiftAnchor(view, anchor, 1))}
          >
            <ChevronRight size={18} />
          </IconButton>
          <Button size="sm" onClick={goToToday}>
            Today
          </Button>
        </div>

        <div role="group" aria-label="Calendar view" className="flex rounded-md border border-rule">
          {views.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={view === option.id}
              onClick={() => setView(option.id)}
              className={cn(
                "h-8 px-3 text-sm first:rounded-l-md last:rounded-r-md",
                view === option.id ? "bg-accent-soft font-medium text-ink" : "text-muted hover:bg-sunken",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <h2 className="mb-3 text-lg font-semibold">{heading}</h2>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <LoadingRows />
      ) : view === "week" ? (
        <WeekList days={weekDays(anchor)} byDate={byDate} />
      ) : view === "agenda" ? (
        <Agenda items={items} byDate={byDate} />
      ) : (
        <>
          {/* The grid needs width, so phones get the same month as an agenda. */}
          <div className="max-md:hidden">
            <MonthGrid
              anchor={anchor}
              byDate={byDate}
              selectedDay={selectedDay}
              onSelect={setSelectedDay}
            />
            <section aria-live="polite" className="mt-6">
              <h3 className="mb-1 text-sm font-semibold">{formatDay(selectedDay, locale)}</h3>
              <DayItems items={byDate.get(selectedDay) ?? []} />
            </section>
          </div>
          <div className="md:hidden">
            <Agenda items={items} byDate={byDate} />
          </div>
        </>
      )}
    </>
  );
}

interface MonthGridProps {
  anchor: string;
  byDate: Map<string, CalendarItem[]>;
  selectedDay: string;
  onSelect: (day: string) => void;
}

// How many item titles fit in one day cell before the rest are counted.
const TITLES_PER_CELL = 2;

function MonthGrid({ anchor, byDate, selectedDay, onSelect }: MonthGridProps) {
  const { locale } = usePreferences();
  const days = monthGrid(anchor);
  const month = fromIso(anchor).getMonth();
  const currentDay = today();

  return (
    <div className="grid grid-cols-7 border-l border-t border-rule">
      {days.slice(0, 7).map((day) => (
        <div key={day} className="border-b border-r border-rule px-2 py-1 text-[0.8rem] font-medium text-muted">
          {fromIso(day).toLocaleDateString(locale, { weekday: "short" })}
        </div>
      ))}
      {days.map((day) => {
        const items = byDate.get(day) ?? [];
        const outside = fromIso(day).getMonth() !== month;
        const extra = items.length - TITLES_PER_CELL;

        return (
          <button
            key={day}
            type="button"
            onClick={() => onSelect(day)}
            aria-pressed={day === selectedDay}
            aria-label={`${formatDay(day, locale)}, ${items.length === 1 ? "1 item" : `${items.length} items`}`}
            className={cn(
              "flex min-h-24 flex-col items-stretch gap-0.5 border-b border-r border-rule p-1.5 text-left",
              "hover:bg-sunken",
              day === selectedDay && "bg-accent-soft hover:bg-accent-soft",
              outside && "text-muted",
            )}
          >
            <span
              className={cn(
                "figure w-fit rounded-sm px-1 text-sm",
                day === currentDay && "bg-accent font-semibold text-accent-ink",
              )}
            >
              {fromIso(day).getDate()}
            </span>
            {items.slice(0, TITLES_PER_CELL).map((item) => (
              <span
                key={item.key}
                className={cn(
                  "truncate border-l-2 pl-1 text-[0.75rem]",
                  item.kind === "income" && "border-accent",
                  item.kind === "expense" && "border-negative",
                  item.kind === "goal" && "border-caution",
                  item.recorded && "text-muted",
                )}
              >
                {item.title}
              </span>
            ))}
            {extra > 0 && <span className="text-[0.72rem] text-muted">and {extra} more</span>}
          </button>
        );
      })}
    </div>
  );
}

interface ListProps {
  byDate: Map<string, CalendarItem[]>;
}

// Seven days in a column, each with what falls on it.
function WeekList({ days, byDate }: ListProps & { days: string[] }) {
  const { locale } = usePreferences();
  const currentDay = today();

  return (
    <ol className="border-t border-ink">
      {days.map((day) => (
        <li key={day} className="grid gap-x-6 gap-y-1 border-b border-rule py-3 md:grid-cols-[13rem_1fr]">
          <h3 className={cn("text-sm", day === currentDay ? "font-semibold text-accent" : "font-medium")}>
            {formatDay(day, locale)}
          </h3>
          <DayItems items={byDate.get(day) ?? []} bare />
        </li>
      ))}
    </ol>
  );
}

// Only the days that have something on them, in date order.
function Agenda({ items, byDate }: ListProps & { items: CalendarItem[] }) {
  const { locale } = usePreferences();

  if (items.length === 0) {
    return (
      <p className="border-y border-rule py-4 text-sm text-muted">
        Nothing falls in this period. Recurring payments and goal target dates appear here once
        you add them.
      </p>
    );
  }

  return (
    <ol className="border-t border-ink">
      {[...byDate].map(([day, dayItems]) => (
        <li key={day} className="grid gap-x-6 gap-y-1 border-b border-rule py-3 md:grid-cols-[13rem_1fr]">
          <h3 className="text-sm font-medium">{formatDay(day, locale)}</h3>
          <DayItems items={dayItems} bare />
        </li>
      ))}
    </ol>
  );
}

// The items of one day. `bare` drops the outer rules when a list already has them.
function DayItems({ items, bare = false }: { items: CalendarItem[]; bare?: boolean }) {
  if (items.length === 0) {
    return (
      <p className={cn("text-sm text-muted", !bare && "border-y border-rule py-3")}>Nothing due.</p>
    );
  }

  return (
    <ul className={cn("flex flex-col", !bare && "border-t border-ink")}>
      {items.map((item) => (
        <li
          key={item.key}
          className={cn(
            "flex flex-wrap items-baseline justify-between gap-x-4",
            bare ? "py-0.5" : "border-b border-rule py-2",
          )}
        >
          <div className="min-w-0">
            <p className="text-sm">
              <span className="font-medium">{item.title}</span> <Badge>{kindLabels[item.kind]}</Badge>{" "}
              {item.recorded && <Badge>Recorded</Badge>}
              {item.overdue && <Badge tone="caution">Overdue</Badge>}
            </p>
            {item.detail && <p className="text-[0.8rem] text-muted">{item.detail}</p>}
          </div>
          {item.kind === "goal" ? (
            <Amount value={item.amount} currency={item.currency} />
          ) : (
            <Amount
              value={item.kind === "income" ? item.amount : -item.amount}
              currency={item.currency}
              tone="flow"
            />
          )}
        </li>
      ))}
    </ul>
  );
}
