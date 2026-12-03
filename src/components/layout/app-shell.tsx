import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Lock, Menu } from "lucide-react";
import { useVault } from "@/app/vault-gate";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";
import { Dialog } from "@/components/ui/dialog";
import { navigation } from "./navigation";
import type { NavItem } from "./navigation";

// The frame around every screen. Wide windows get a sidebar. Narrow ones get
// a bottom bar with the four most used sections and a "More" sheet.
export function AppShell() {
  return (
    <div className="flex min-h-dvh pt-[env(safe-area-inset-top)]">
      {/* Stops scrolled content showing through the phone's status bar. */}
      <div aria-hidden className="no-print fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top)] bg-paper" />
      <Sidebar />
      <main className="min-w-0 flex-1 px-4 pb-24 pt-6 md:px-10 md:pb-12 md:pt-9">
        <div className="mx-auto w-full max-w-5xl">
          <Outlet />
        </div>
      </main>
      <BottomBar />
    </div>
  );
}

function SidebarLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.path}
      end={item.path === "/"}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors",
          isActive ? "bg-accent-soft font-medium text-ink" : "text-muted hover:bg-sunken hover:text-ink",
        )
      }
    >
      <item.icon size={17} strokeWidth={1.75} aria-hidden />
      {item.label}
    </NavLink>
  );
}

function Sidebar() {
  const { encrypted, lock } = useVault();
  const toast = useToast();

  return (
    <aside className="no-print sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-rule bg-surface px-3 py-5 md:flex">
      <p className="px-2.5 text-lg font-semibold tracking-tight">Ledgerly</p>
      <nav aria-label="Main" className="mt-6 flex flex-1 flex-col gap-0.5 overflow-y-auto">
        {navigation.map((item) => (
          <SidebarLink key={item.path} item={item} />
        ))}
      </nav>
      {encrypted && (
        <button
          type="button"
          onClick={() => lock().catch(toast.error)}
          className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-muted hover:bg-sunken hover:text-ink"
        >
          <Lock size={17} strokeWidth={1.75} aria-hidden />
          Lock now
        </button>
      )}
    </aside>
  );
}

function BottomBar() {
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  const primary = navigation.filter((item) => item.primary);
  const secondary = navigation.filter((item) => !item.primary);
  const onSecondary = secondary.some((item) => location.pathname.startsWith(item.path));

  const tab = "flex flex-1 flex-col items-center gap-0.5 py-2 text-[0.68rem]";

  return (
    <>
      <nav
        aria-label="Main"
        className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-rule bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {primary.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === "/"}
            className={({ isActive }) => cn(tab, isActive ? "font-medium text-accent" : "text-muted")}
          >
            <item.icon size={20} strokeWidth={1.75} aria-hidden />
            {/* Short labels: "Accounts & Wallets" does not fit under an icon. */}
            {item.label.split(" ")[0]}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className={cn(tab, onSecondary ? "font-medium text-accent" : "text-muted")}
        >
          <Menu size={20} strokeWidth={1.75} aria-hidden />
          More
        </button>
      </nav>

      <Dialog open={moreOpen} title="More" onClose={() => setMoreOpen(false)}>
        <nav aria-label="More sections" className="flex flex-col gap-0.5" onClick={() => setMoreOpen(false)}>
          {secondary.map((item) => (
            <SidebarLink key={item.path} item={item} />
          ))}
        </nav>
      </Dialog>
    </>
  );
}
