import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Ellipsis, Lock, Plus } from "lucide-react";
import { useVault } from "@/app/vault-gate";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";
import { Dialog } from "@/components/ui/dialog";
import { NavHighlight } from "./nav-highlight";
import { navigation } from "./navigation";
import type { NavItem } from "./navigation";

// Where the add button goes: the transactions page opens its form when it
// sees this address.
const NEW_ENTRY_PATH = "/transactions?new=1";

// The frame around every screen. Wide windows get a slim rail down the left.
// Phones get a capsule bar at the bottom with a round add button beside it.
export function AppShell() {
  const location = useLocation();

  // A new screen starts at the top, as it would in any app.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="min-h-dvh pt-[env(safe-area-inset-top)]">
      {/* Stops scrolled content showing through the phone's status bar. */}
      <div aria-hidden className="no-print fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top)] bg-paper" />
      <Rail />
      <main className="min-w-0 px-4 pb-32 pt-6 md:pb-12 md:pl-[8.5rem] md:pr-10 md:pt-9">
        {/* Keyed by address, so each screen plays its short entrance. */}
        <div key={location.pathname} className="page-enter mx-auto w-full max-w-5xl">
          <Outlet />
        </div>
      </main>
      <PhoneBar />
    </div>
  );
}

function RailLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.path}
      end={item.path === "/"}
      aria-label={item.label}
      title={item.label}
      className={({ isActive }) =>
        cn(
          "relative z-10 flex w-[5.6rem] shrink-0 flex-col items-center gap-1 rounded-2xl px-1 py-2 text-[0.68rem] leading-tight",
          // The sliding highlight draws the background of the current link.
          isActive ? "font-semibold text-ink" : "text-muted hover:text-ink",
        )
      }
    >
      <item.icon size={19} strokeWidth={1.9} aria-hidden />
      <span className="max-w-full truncate">{item.short}</span>
    </NavLink>
  );
}

function Rail() {
  const { encrypted, lock } = useVault();
  const toast = useToast();
  const links = useRef<HTMLElement>(null);

  return (
    <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[6.5rem] flex-col items-center border-r border-rule bg-paper pb-4 pt-5 md:flex">
      <Link
        to={NEW_ENTRY_PATH}
        aria-label="Add an entry"
        title="Add an entry"
        className="mb-4 grid size-12 shrink-0 place-items-center rounded-full bg-action text-action-ink hover:brightness-105"
      >
        <Plus size={22} strokeWidth={2.6} aria-hidden />
      </Link>
      <nav ref={links} aria-label="Main" className="relative flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto">
        <NavHighlight container={links} className="rounded-2xl bg-surface shadow-[inset_0_0_0_1px_var(--rule)]" />
        {navigation.map((item) => (
          <RailLink key={item.path} item={item} />
        ))}
      </nav>
      {encrypted && (
        <button
          type="button"
          onClick={() => lock().catch(toast.error)}
          className="mt-2 flex w-[5.6rem] flex-col items-center gap-1 rounded-2xl py-2 text-[0.68rem] text-muted hover:text-ink"
        >
          <Lock size={19} strokeWidth={1.9} aria-hidden />
          Lock now
        </button>
      )}
    </aside>
  );
}

function PhoneBar() {
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  const primary = navigation.filter((item) => item.primary);
  const secondary = navigation.filter((item) => !item.primary);
  const onSecondary = secondary.some((item) => location.pathname.startsWith(item.path));
  const bar = useRef<HTMLElement>(null);

  const slot = "relative z-10 my-1.5 flex flex-col items-center justify-center gap-0.5 rounded-full text-[0.66rem] font-semibold";

  return (
    <>
      <div className="no-print fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 flex items-center gap-3 md:hidden">
        <nav ref={bar} aria-label="Main" className="relative grid h-[3.75rem] flex-1 grid-cols-4 rounded-full bg-nav px-1.5 text-nav-ink shadow-lg">
          <NavHighlight container={bar} className="rounded-full bg-current opacity-[0.12]" />
          {primary.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === "/"}
              aria-label={item.label}
              className={({ isActive }) => cn(slot, isActive ? "opacity-100" : "opacity-60")}
            >
              <item.icon size={20} strokeWidth={1.9} aria-hidden />
              <span className="max-w-full truncate px-0.5">{item.short}</span>
            </NavLink>
          ))}
          <button type="button" onClick={() => setMoreOpen(true)} className={cn(slot, onSecondary ? "opacity-100" : "opacity-60")}>
            <Ellipsis size={20} strokeWidth={1.9} aria-hidden />
            More
          </button>
        </nav>
        <Link
          to={NEW_ENTRY_PATH}
          aria-label="Add an entry"
          className="grid size-[3.75rem] shrink-0 place-items-center rounded-full bg-action text-action-ink shadow-lg"
        >
          <Plus size={24} strokeWidth={2.6} aria-hidden />
        </Link>
      </div>

      <Dialog open={moreOpen} title="More" onClose={() => setMoreOpen(false)}>
        <nav aria-label="More sections" className="grid grid-cols-3 gap-2" onClick={() => setMoreOpen(false)}>
          {secondary.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) =>
                cn(
                  "flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-center text-[0.78rem] leading-tight",
                  isActive ? "bg-accent-soft font-semibold" : "bg-sunken",
                )
              }
            >
              <item.icon size={20} strokeWidth={1.9} aria-hidden />
              {item.label}
            </NavLink>
          ))}
        </nav>
      </Dialog>
    </>
  );
}
