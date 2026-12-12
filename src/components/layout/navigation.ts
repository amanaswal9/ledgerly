import {
  ArrowLeftRight,
  CalendarDays,
  Calculator,
  ChartNoAxesCombined,
  LayoutDashboard,
  PiggyBank,
  Repeat,
  Settings,
  Target,
  TrendingUp,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface NavItem {
  path: string;
  label: string;
  // A shorter name for the narrow rail and the phone bar.
  short: string;
  icon: LucideIcon;
  // Shown in the phone's bottom bar, beside the add button. Everything else
  // sits under "More".
  primary?: boolean;
}

// The main sections, in the order they appear in the sidebar.
export const navigation: NavItem[] = [
  { path: "/dashboard", label: "Dashboard", short: "Dashboard", icon: LayoutDashboard, primary: true },
  { path: "/transactions", label: "Transactions", short: "Transactions", icon: ArrowLeftRight, primary: true },
  { path: "/accounts", label: "Accounts & Wallets", short: "Accounts", icon: Wallet },
  { path: "/budgets", label: "Budgets", short: "Budgets", icon: PiggyBank, primary: true },
  { path: "/goals", label: "Savings Goals", short: "Goals", icon: Target },
  { path: "/investments", label: "Investments", short: "Investments", icon: TrendingUp },
  { path: "/recurring", label: "Recurring Payments", short: "Recurring", icon: Repeat },
  { path: "/calendar", label: "Financial Calendar", short: "Calendar", icon: CalendarDays },
  { path: "/analytics", label: "Analytics & Reports", short: "Reports", icon: ChartNoAxesCombined },
  { path: "/calculators", label: "Financial Calculators", short: "Calculators", icon: Calculator },
  { path: "/settings", label: "Settings & Backup", short: "Settings", icon: Settings },
];
