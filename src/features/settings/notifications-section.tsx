// Reminder settings.
//
// Reminders are ordinary notifications raised by the app on this device.
// Nothing is scheduled with a server, so they can only appear while Ledgerly
// is open, or at the moment it is opened.
import { useState } from "react";
import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";
import { usePreferences } from "@/app/preferences";
import { SelectField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { SettingsSection } from "./settings-section";

// How far ahead a reminder may be shown, in days.
const dayChoices = [0, 1, 2, 3, 4, 5, 6, 7];

function daysLabel(days: number): string {
  if (days === 0) {
    return "On the day it is due";
  }
  return days === 1 ? "1 day before" : `${days} days before`;
}

// Asks the operating system whether notifications may be shown, prompting
// the user the first time. Resolves to false when they say no.
async function ensurePermission(): Promise<boolean> {
  if (await isPermissionGranted()) {
    return true;
  }
  return (await requestPermission()) === "granted";
}

export function NotificationsSection() {
  const toast = useToast();
  const { notificationsEnabled, notifyDaysBefore, update } = usePreferences();
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);

  const toggle = async (enable: boolean) => {
    setBusy(true);
    setRefused(false);
    try {
      if (enable && !(await ensurePermission())) {
        // Leave the switch off: the device will not show anything anyway.
        setRefused(true);
        return;
      }
      await update("notifications_enabled", enable ? "true" : "false");
      toast.success(enable ? "Reminders turned on" : "Reminders turned off");
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  const changeDays = async (days: string) => {
    try {
      await update("notify_days_before", days);
      toast.success("Setting saved");
    } catch (reason) {
      toast.error(reason);
    }
  };

  return (
    <SettingsSection
      title="Notifications"
      description="Reminders for recurring payments that are due. They are shown while Ledgerly is open, or when you open it, because there is no background service and no server behind them."
    >
      <label className="flex w-fit items-center gap-2 text-sm">
        <input
          type="checkbox"
          role="switch"
          checked={notificationsEnabled}
          disabled={busy}
          onChange={(event) => void toggle(event.target.checked)}
        />
        Remind me about payments that are due
      </label>

      {refused && (
        <p role="alert" className="mt-2 max-w-prose text-sm text-negative">
          This device did not allow Ledgerly to show notifications, so reminders stay off. Allow
          notifications for Ledgerly in your system settings, then turn this on again.
        </p>
      )}

      <SelectField
        label="When to remind me"
        className="mt-4 max-w-xs"
        value={notifyDaysBefore}
        disabled={!notificationsEnabled}
        onChange={(event) => void changeDays(event.target.value)}
        hint="A reminder names the payment and its due date. It never shows the amount."
      >
        {dayChoices.map((days) => (
          <option key={days} value={days}>
            {daysLabel(days)}
          </option>
        ))}
      </SelectField>
    </SettingsSection>
  );
}
