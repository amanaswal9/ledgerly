// What the calendar shows and the date arithmetic behind its three views.
// Weeks run Monday to Sunday, the same as weekly budgets.
import type { Goal, Occurrence, Transaction } from "@/lib/api";
import { addDays, endOfMonth, fromIso, startOfMonth } from "@/lib/dates";
import type { DateRange } from "@/lib/dates";

export type CalendarView = "month" | "week" | "agenda";

export interface CalendarItem {
  // Unique within the calendar, for React keys.
  key: string;
  date: string;
  title: string;
  // Account and category for a payment, or a short note for a goal.
  detail: string;
  kind: "income" | "expense" | "goal";
  // Minor units: the payment amount, or the goal's target.
  amount: number;
  currency: string;
  overdue: boolean;
  // True for a recurring payment that has already been recorded.
  recorded: boolean;
}

// The Monday on or before `iso`.
export function weekStart(iso: string): string {
  const daysSinceMonday = (fromIso(iso).getDay() + 6) % 7;
  return addDays(iso, -daysSinceMonday);
}

// The seven days of the week containing `iso`.
export function weekDays(iso: string): string[] {
  const monday = weekStart(iso);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

// Every day in the whole weeks that cover the month containing `iso`.
export function monthGrid(iso: string): string[] {
  const first = weekStart(startOfMonth(iso));
  const last = addDays(weekStart(endOfMonth(iso)), 6);
  const days: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
}

// The dates a view needs data for.
export function visibleRange(view: CalendarView, anchor: string): DateRange {
  if (view === "week") {
    const days = weekDays(anchor);
    return { from: days[0], to: days[6] };
  }
  if (view === "month") {
    const days = monthGrid(anchor);
    return { from: days[0], to: days[days.length - 1] };
  }
  return { from: startOfMonth(anchor), to: endOfMonth(anchor) };
}

// Moves the anchor one step back or forward: a week in week view, else a month.
export function shiftAnchor(view: CalendarView, anchor: string, direction: -1 | 1): string {
  return view === "week" ? addDays(anchor, 7 * direction) : startOfMonth(anchor, direction);
}

// Merges recurring payments, both pending and already recorded, and goal
// target dates into one list, keeping only what falls inside `range`, sorted
// by date. `entries` may hold any transactions: the ones that did not come
// from a recurring rule are ignored.
export function buildItems(
  occurrences: Occurrence[],
  entries: Transaction[],
  goals: Goal[],
  range: DateRange,
): CalendarItem[] {
  const payments: CalendarItem[] = occurrences.map((occurrence) => ({
    key: `payment-${occurrence.ruleId}-${occurrence.dueOn}`,
    date: occurrence.dueOn,
    title: occurrence.title,
    detail: [occurrence.accountName, occurrence.categoryName].filter(Boolean).join(", "),
    kind: occurrence.kind,
    amount: occurrence.amount,
    currency: occurrence.currency,
    overdue: occurrence.overdue,
    recorded: false,
  }));

  const recorded: CalendarItem[] = entries
    .filter((entry) => entry.recurringId !== null && entry.kind !== "transfer")
    .map((entry) => ({
      key: `recorded-${entry.id}`,
      date: entry.occurredOn,
      title: entry.title,
      detail: [entry.accountName, entry.categoryName].filter(Boolean).join(", "),
      kind: entry.kind === "income" ? "income" : "expense",
      amount: entry.amount,
      currency: entry.currency,
      overdue: false,
      recorded: true,
    }));

  const milestones: CalendarItem[] = goals
    .filter((goal) => goal.targetDate !== null && goal.saved < goal.targetAmount)
    .map((goal) => ({
      key: `goal-${goal.id}`,
      date: goal.targetDate as string,
      title: goal.name,
      detail: "Savings goal target date",
      kind: "goal",
      amount: goal.targetAmount,
      currency: goal.currency,
      overdue: false,
      recorded: false,
    }));

  return [...payments, ...recorded, ...milestones]
    .filter((item) => item.date >= range.from && item.date <= range.to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

// Indexes items by their date.
export function groupByDate(items: CalendarItem[]): Map<string, CalendarItem[]> {
  const groups = new Map<string, CalendarItem[]>();
  for (const item of items) {
    const group = groups.get(item.date);
    if (group) {
      group.push(item);
    } else {
      groups.set(item.date, [item]);
    }
  }
  return groups;
}
