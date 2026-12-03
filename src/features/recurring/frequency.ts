import type { Frequency } from "@/lib/api";

// Names for the frequency picker, in the order it shows them.
export const frequencyLabels: Record<Frequency, string> = {
  daily: "Daily",
  weekly: "Weekly",
  biweekly: "Every two weeks",
  monthly: "Monthly",
  quarterly: "Quarterly",
  half_yearly: "Half-yearly",
  annually: "Annually",
  custom_days: "Custom number of days",
};

// The length of one step of each frequency, as a count of a calendar unit.
const steps: Record<Frequency, { count: number; unit: "day" | "week" | "month" | "year" }> = {
  daily: { count: 1, unit: "day" },
  weekly: { count: 1, unit: "week" },
  biweekly: { count: 2, unit: "week" },
  monthly: { count: 1, unit: "month" },
  quarterly: { count: 3, unit: "month" },
  half_yearly: { count: 6, unit: "month" },
  annually: { count: 1, unit: "year" },
  custom_days: { count: 1, unit: "day" },
};

// Describes a schedule in words: "Every month", "Every 2 weeks",
// "Every 45 days". The interval multiplies the frequency's own step, so a
// quarterly rule with an interval of 2 repeats every 6 months.
export function describeFrequency(frequency: Frequency, intervalCount: number): string {
  const { count, unit } = steps[frequency];
  const total = count * Math.max(1, intervalCount);
  return total === 1 ? `Every ${unit}` : `Every ${total} ${unit}s`;
}
