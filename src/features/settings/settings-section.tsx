import type { ReactNode } from "react";

interface SettingsSectionProps {
  title: string;
  description?: string;
  children: ReactNode;
}

// One titled block on the settings screen, with a rule above it.
export function SettingsSection({ title, description, children }: SettingsSectionProps) {
  return (
    <section aria-label={title} className="border-t border-ink pt-4">
      <h2 className="text-base font-semibold">{title}</h2>
      {description && <p className="mt-0.5 max-w-prose text-sm text-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

// Shortest passphrase the backend accepts. Kept in step with the Rust side.
export const MIN_PASSPHRASE_LENGTH = 8;
