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
  icon: LucideIcon;
  // Shown in the phone's bottom bar. Everything else sits under "More".
  primary?: boolean;
}

// The main sections, in the order they appear in the sidebar.
export const navigation: NavItem[] = [
  { path: "/", label: "Dashboard", icon: LayoutDashboard, primary: true },
  { path: "/transactions", label: "Transactions", icon: ArrowLeftRight, primary: true },
  { path: "/accounts", label: "Accounts & Wallets", icon: Wallet, primary: true },
  { path: "/budgets", label: "Budgets", icon: PiggyBank, primary: true },
  { path: "/goals", label: "Savings Goals", icon: Target },
  { path: "/investments", label: "Investments", icon: TrendingUp },
  { path: "/recurring", label: "Recurring Payments", icon: Repeat },
  { path: "/calendar", label: "Financial Calendar", icon: CalendarDays },
  { path: "/analytics", label: "Analytics & Reports", icon: ChartNoAxesCombined },
  { path: "/calculators", label: "Financial Calculators", icon: Calculator },
  { path: "/settings", label: "Settings & Backup", icon: Settings },
];
