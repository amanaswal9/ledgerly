// The parts of the dashboard a user can show or hide. The choice is saved in
// the `dashboard_widgets` setting as a JSON list of the visible ids.
export const sections = [
  { id: "cash_flow", label: "Cash flow" },
  { id: "net_worth", label: "Net worth" },
  { id: "trend", label: "Monthly income and spending" },
  { id: "accounts", label: "Account balances" },
  { id: "budgets", label: "Budgets" },
  { id: "upcoming", label: "Upcoming bills and income" },
  { id: "recent", label: "Recent transactions" },
] as const;

export type SectionId = (typeof sections)[number]["id"];

const allIds = sections.map((section) => section.id);

// Reads the saved setting. Anything missing or unreadable shows everything.
export function parseVisible(saved: string | undefined): Set<SectionId> {
  if (!saved) {
    return new Set(allIds);
  }
  try {
    const ids: unknown = JSON.parse(saved);
    if (Array.isArray(ids)) {
      return new Set(allIds.filter((id) => ids.includes(id)));
    }
  } catch {
    // Fall through to the default below.
  }
  return new Set(allIds);
}

export function serializeVisible(visible: Set<SectionId>): string {
  return JSON.stringify(allIds.filter((id) => visible.has(id)));
}
