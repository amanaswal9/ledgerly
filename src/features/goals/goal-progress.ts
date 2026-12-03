// Projections for a savings goal. Both are simple arithmetic on figures the
// user can see, so the screen can show how each number was reached.
import type { Goal } from "@/lib/api";
import { fromIso, monthsBetween, toIso, today } from "@/lib/dates";

// What is still missing, never below zero.
export function remainingAmount(goal: Goal): number {
  return Math.max(0, goal.targetAmount - goal.saved);
}

export function isCompleted(goal: Goal): boolean {
  return goal.saved >= goal.targetAmount;
}

// The amount to set aside each month to reach the target on time: what is
// left, divided by the months left, rounded up to a whole minor unit. Returns
// null when the goal has no target date or is already complete.
export function monthlyAmountNeeded(goal: Goal, from = today()): number | null {
  if (!goal.targetDate || isCompleted(goal)) {
    return null;
  }
  // A date that has passed, or falls this month, leaves one month to do it in.
  const months = Math.max(1, monthsBetween(from, goal.targetDate));
  return Math.ceil(remainingAmount(goal) / months);
}

// Average set aside per month over the last 90 days.
export function monthlyPace(goal: Goal): number {
  return Math.floor(goal.savedLast90Days / 3);
}

// When the goal would be reached if the last 90 days repeated. Returns null
// when nothing was set aside in that time, because no pace can be measured.
export function estimatedCompletion(goal: Goal, from = today()): string | null {
  const pace = monthlyPace(goal);
  if (isCompleted(goal) || pace <= 0) {
    return null;
  }
  const monthsNeeded = Math.ceil(remainingAmount(goal) / pace);
  const start = fromIso(from);
  return toIso(new Date(start.getFullYear(), start.getMonth() + monthsNeeded, 1));
}
