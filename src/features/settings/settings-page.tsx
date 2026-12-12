// Settings and backup. Preferences save as soon as they are changed; there is
// no separate save button to forget.
import type { SettingKey } from "@/lib/api";
import { today } from "@/lib/dates";
import { usePreferences } from "@/app/preferences";
import type { Theme } from "@/app/preferences";
import { navigation } from "@/components/layout/navigation";
import { CurrencyField, SelectField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { AboutSection, DatabaseSection } from "./about-section";
import { BackupSection } from "./backup-section";
import { CategoriesSection } from "./categories-section";
import { NotificationsSection } from "./notifications-section";
import { SecuritySection } from "./security-section";
import { SettingsSection } from "./settings-section";
import { SpreadsheetSection } from "./spreadsheet-section";

// Number formats on offer. The empty value follows the device.
const locales = [
  { value: "", label: "Same as this device" },
  { value: "en-IN", label: "India: 12,34,567.89" },
  { value: "en-US", label: "United States: 1,234,567.89" },
  { value: "en-GB", label: "United Kingdom: 1,234,567.89" },
  { value: "de-DE", label: "Germany: 1.234.567,89" },
  { value: "fr-FR", label: "France: 1 234 567,89" },
  { value: "de-CH", label: "Switzerland: 1’234’567.89" },
];

// Date formats on offer, each shown with today's date as the example.
function dateFormatChoices() {
  const [year, month, day] = today().split("-");
  const deviceExample = new Date().toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return [
    { value: "locale", label: `Same as this device: ${deviceExample}` },
    { value: "dmy", label: `Day first: ${day}/${month}/${year}` },
    { value: "mdy", label: `Month first: ${month}/${day}/${year}` },
    { value: "ymd", label: `Year first: ${year}-${month}-${day}` },
  ];
}

const monthNames = Array.from({ length: 12 }, (_, index) =>
  new Date(2026, index, 1).toLocaleDateString(undefined, { month: "long" }),
);

export function SettingsPage() {
  const toast = useToast();
  const preferences = usePreferences();

  const change = async (key: SettingKey, value: string) => {
    try {
      await preferences.update(key, value);
      toast.success("Setting saved");
    } catch (reason) {
      toast.error(reason);
    }
  };

  return (
    <>
      <PageHeader
        title="Settings & Backup"
        description="Appearance, regional preferences, categories, security and backups."
      />

      <div className="flex flex-col gap-10">
        <SettingsSection title="Appearance">
          <SelectField
            label="Theme"
            className="max-w-xs"
            value={preferences.theme}
            onChange={(event) => change("theme", event.target.value as Theme)}
            hint="AMOLED dark uses a pure black background, which saves battery on OLED screens."
          >
            <option value="system">Same as this device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
            <option value="amoled">AMOLED dark</option>
          </SelectField>
        </SettingsSection>

        <SettingsSection title="Regional">
          <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
            <CurrencyField
              label="Default currency"
              value={preferences.defaultCurrency}
              onChange={(code) => change("default_currency", code)}
              hint="Preselected in new forms. Existing records keep their own currency."
            />
            <SelectField
              label="Number format"
              value={preferences.locale ?? ""}
              onChange={(event) => change("number_locale", event.target.value)}
            >
              {locales.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Date format"
              value={preferences.dateStyle}
              onChange={(event) => change("date_format", event.target.value)}
            >
              {dateFormatChoices().map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Financial year starts in"
              value={preferences.financialYearStartMonth}
              onChange={(event) => change("financial_year_start_month", event.target.value)}
              hint="Sets the financial year ranges on the dashboard and in reports."
            >
              {monthNames.map((name, index) => (
                <option key={name} value={index + 1}>
                  {name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Open Ledgerly on"
              value={preferences.landingPage}
              onChange={(event) => change("landing_page", event.target.value)}
            >
              {navigation.map((item) => (
                <option key={item.path} value={item.path}>
                  {item.label}
                </option>
              ))}
            </SelectField>
          </div>
        </SettingsSection>

        <CategoriesSection />
        <NotificationsSection />
        <SecuritySection />
        <BackupSection />
        <SpreadsheetSection />
        <DatabaseSection />
        <AboutSection />
      </div>
    </>
  );
}
