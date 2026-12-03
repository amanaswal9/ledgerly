import type { ReactNode } from "react";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Button } from "./button";

interface EmptyStateProps {
  title: string;
  // One or two sentences on what belongs here and how to add it.
  children: ReactNode;
  action?: ReactNode;
}

// Shown where a list would be, before there is anything to list.
export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className="border-y border-rule py-10">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="mt-1 max-w-prose text-pretty text-sm text-muted">{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// Shown when loading failed, with a way to try again.
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-md border border-negative bg-negative-soft px-4 py-3">
      <p className="text-sm font-medium">This could not be loaded.</p>
      <p className="mt-0.5 text-sm text-muted">{errorMessage(error)}</p>
      {onRetry && (
        <Button size="sm" className="mt-3" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

// Grey bars that stand in for rows while data loads.
export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-2 py-2">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-9 animate-pulse rounded-sm bg-sunken" />
      ))}
    </div>
  );
}

interface ProgressBarProps {
  value: number;
  max: number;
  // Describes the bar to screen readers, such as "Groceries budget used".
  label: string;
}

// A thin bar that turns amber near the limit and red once past it.
export function ProgressBar({ value, max, label }: ProgressBarProps) {
  const ratio = max > 0 ? value / max : 0;
  const tone = ratio > 1 ? "bg-negative" : ratio >= 0.85 ? "bg-caution" : "bg-accent";

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(ratio, 1) * 100)}
      className="h-1.5 w-full overflow-hidden rounded-full bg-sunken"
    >
      <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
    </div>
  );
}

interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-prose text-pretty text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

// A small label for a status such as "Archived" or "Overdue".
export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "caution" | "negative"; children: ReactNode }) {
  const tones = {
    neutral: "bg-sunken text-muted",
    caution: "bg-caution-soft text-caution",
    negative: "bg-negative-soft text-negative",
  };
  return (
    <span className={cn("inline-block rounded-sm px-1.5 py-0.5 text-[0.72rem] font-medium", tones[tone])}>
      {children}
    </span>
  );
}
