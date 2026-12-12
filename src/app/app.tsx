import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/app-shell";
import { ToastProvider } from "@/components/ui/toast";
import { AccountsPage } from "@/features/accounts/accounts-page";
import { AnalyticsPage } from "@/features/analytics/analytics-page";
import { BudgetsPage } from "@/features/budgets/budgets-page";
import { CalculatorsPage } from "@/features/calculators/calculators-page";
import { CalendarPage } from "@/features/calendar/calendar-page";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { GoalsPage } from "@/features/goals/goals-page";
import { InvestmentsPage } from "@/features/investments/investments-page";
import { RecurringPage } from "@/features/recurring/recurring-page";
import { SettingsPage } from "@/features/settings/settings-page";
import { TransactionsPage } from "@/features/transactions/transactions-page";
import { AutoLock } from "./auto-lock";
import { PreferencesProvider, usePreferences } from "./preferences";
import { Reminders } from "./reminders";
import { VaultGate } from "./vault-gate";

// Sends the user to the landing page they picked in Settings. The dashboard has
// an address of its own, so it can still be opened when another page is picked.
function Landing() {
  const { landingPage } = usePreferences();
  return <Navigate to={landingPage} replace />;
}

// The wrappers are in order: nothing inside VaultGate runs until the data is
// open, and preferences are read from that data.
export function App() {
  return (
    <ToastProvider>
      <VaultGate>
        <PreferencesProvider>
          {/* These two draw nothing. They run while the data is open. */}
          <Reminders />
          <AutoLock />
          {/* Hash routing works from a file URL, which is how Tauri serves the app. */}
          <HashRouter>
            <Routes>
              <Route element={<AppShell />}>
                <Route index element={<Landing />} />
                <Route path="dashboard" element={<DashboardPage />} />
                <Route path="transactions" element={<TransactionsPage />} />
                <Route path="accounts" element={<AccountsPage />} />
                <Route path="budgets" element={<BudgetsPage />} />
                <Route path="goals" element={<GoalsPage />} />
                <Route path="investments" element={<InvestmentsPage />} />
                <Route path="recurring" element={<RecurringPage />} />
                <Route path="calendar" element={<CalendarPage />} />
                <Route path="analytics" element={<AnalyticsPage />} />
                <Route path="calculators" element={<CalculatorsPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </HashRouter>
        </PreferencesProvider>
      </VaultGate>
    </ToastProvider>
  );
}
