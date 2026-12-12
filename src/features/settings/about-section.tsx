// Facts about the database, the app and the open-source software it is built on.
import { useState } from "react";
import { backup } from "@/lib/api";
import { useAsync } from "@/lib/use-async";
import { usePreferences } from "@/app/preferences";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingRows } from "@/components/ui/feedback";
import { LicencesDialog } from "./licences-dialog";
import { SettingsSection } from "./settings-section";

const APP_VERSION = "0.1.1";

// The main third-party components. docs/third-party-licences.md has the full list.
const components = [
  { name: "Tauri", licence: "MIT or Apache-2.0" },
  { name: "React", licence: "MIT" },
  { name: "SQLite", licence: "Public domain" },
  { name: "rusqlite", licence: "MIT" },
  { name: "Recharts", licence: "MIT" },
  { name: "Lucide icons", licence: "ISC" },
  { name: "Instrument Sans", licence: "SIL Open Font License 1.1" },
  { name: "Tailwind CSS", licence: "MIT" },
  { name: "RustCrypto argon2", licence: "MIT or Apache-2.0" },
  { name: "RustCrypto chacha20poly1305", licence: "MIT or Apache-2.0" },
];

// Formats a file size in the largest unit that keeps it readable.
function formatBytes(bytes: number, locale: string | undefined): string {
  const units = ["bytes", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 ? 0 : 1;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value)} ${units[unit]}`;
}

function FactList({ facts }: { facts: [label: string, value: string][] }) {
  return (
    <dl className="max-w-xl">
      {facts.map(([label, value]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-6 border-b border-rule py-1.5 text-sm">
          <dt className="text-muted">{label}</dt>
          <dd className="break-all">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DatabaseSection() {
  const { locale } = usePreferences();
  const { data, error, loading, reload } = useAsync(() => backup.info(), []);
  const count = new Intl.NumberFormat(locale);

  return (
    <SettingsSection title="Database information">
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        loading && <LoadingRows rows={3} />
      ) : (
        <FactList
          facts={[
            ["Stored in", data.location],
            ["Encrypted", data.encrypted ? "Yes" : "No"],
            ["Size on disk", formatBytes(data.sizeBytes, locale)],
            ["Accounts", count.format(data.accounts)],
            ["Transactions", count.format(data.transactions)],
            ["Schema version", String(data.schemaVersion)],
          ]}
        />
      )}
    </SettingsSection>
  );
}

export function AboutSection() {
  const [showLicences, setShowLicences] = useState(false);

  return (
    <SettingsSection title="About Ledgerly">
      <FactList
        facts={[
          ["Version", APP_VERSION],
          ["Licence", "GNU General Public License, version 3 or later"],
        ]}
      />
      <p className="mt-4 max-w-prose text-sm">
        Ledgerly is free software. You may use, study, share and change it under the terms of the
        GNU GPL, version 3 or any later version. It comes with no warranty.
      </p>
      <p className="mt-2 max-w-prose text-sm">
        Ledgerly collects nothing and makes no network requests. There are no accounts, no
        analytics, no advertising and no crash reports. Your records stay in the folder shown
        above unless you move them yourself.
      </p>

      <h3 className="mt-6 text-sm font-semibold">Open-source components</h3>
      <table className="ledger mt-1 max-w-xl">
        <thead>
          <tr>
            <th>Component</th>
            <th>Licence</th>
          </tr>
        </thead>
        <tbody>
          {components.map((component) => (
            <tr key={component.name}>
              <td>{component.name}</td>
              <td>{component.licence}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 max-w-prose text-sm">
        Ledgerly also includes many smaller libraries. The full licence text of every one of them
        ships with the app and can be read offline.
      </p>
      <Button className="mt-3" onClick={() => setShowLicences(true)}>
        Read all licences
      </Button>
      <LicencesDialog open={showLicences} onClose={() => setShowLicences(false)} />
    </SettingsSection>
  );
}
