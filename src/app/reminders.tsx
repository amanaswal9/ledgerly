// Local reminders for recurring payments that are due.
//
// This runs only while the app is open and unlocked: once at start and then
// every hour. There is no background service, so a closed app sends nothing.
// A notification names the payment and its due date and leaves the amount
// out, because notifications can show on a locked screen.
import { useEffect } from "react";
import { isPermissionGranted, sendNotification } from "@tauri-apps/plugin-notification";
import { recurring } from "@/lib/api";
import type { Occurrence } from "@/lib/api";
import { addDays, formatDate, today } from "@/lib/dates";
import { usePreferences } from "./preferences";

const CHECK_EVERY_MS = 60 * 60 * 1000;

// Above this many due payments, the rest are rolled into one summary so a
// long backlog does not flood the notification area.
const MAX_INDIVIDUAL = 5;

// What has already been announced today. Only rule ids and dates are kept
// here, never titles or amounts, because this sits outside the encrypted
// database.
const STORAGE_KEY = "ledgerly.reminders";

interface SentLog {
  day: string;
  keys: string[];
}

// Reads today's log. A log from an earlier day is dropped, which is also how
// old entries are pruned.
function readLog(day: string): SentLog {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as SentLog | null;
    if (saved && saved.day === day && Array.isArray(saved.keys)) {
      return saved;
    }
  } catch {
    // A damaged entry is treated the same as none.
  }
  return { day, keys: [] };
}

function occurrenceKey(occurrence: Occurrence): string {
  return `${occurrence.ruleId}:${occurrence.dueOn}`;
}

function dueText(occurrence: Occurrence, day: string, locale: string | undefined): string {
  if (occurrence.dueOn === day) {
    return "is due today";
  }
  if (occurrence.overdue) {
    return `was due on ${formatDate(occurrence.dueOn, locale)}`;
  }
  return `is due on ${formatDate(occurrence.dueOn, locale)}`;
}

// True while a check is running. Two checks at once would both read the log
// before either had written to it, and announce everything twice.
let checking = false;

// Sends a notification for each due payment not yet announced today.
async function remind(daysBefore: number, locale: string | undefined) {
  if (checking) {
    return;
  }
  checking = true;
  try {
    await announceDue(daysBefore, locale);
  } finally {
    checking = false;
  }
}

async function announceDue(daysBefore: number, locale: string | undefined) {
  if (!(await isPermissionGranted())) {
    return;
  }

  const day = today();
  const log = readLog(day);
  const due = await recurring.upcoming(addDays(day, daysBefore));
  const fresh = due.filter((occurrence) => !log.keys.includes(occurrenceKey(occurrence)));
  if (fresh.length === 0) {
    return;
  }

  for (const occurrence of fresh.slice(0, MAX_INDIVIDUAL)) {
    sendNotification({
      title: `${occurrence.title} ${dueText(occurrence, day, locale)}`,
      body: "Open Ledgerly to record or skip it.",
    });
  }
  const remaining = fresh.length - MAX_INDIVIDUAL;
  if (remaining > 0) {
    sendNotification({
      title: remaining === 1 ? "1 more payment is due" : `${remaining} more payments are due`,
      body: "Open Recurring Payments in Ledgerly to review them.",
    });
  }

  log.keys.push(...fresh.map(occurrenceKey));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(log));
}

// Draws nothing. Mounted once inside the unlocked app.
export function Reminders() {
  const { notificationsEnabled, notifyDaysBefore, locale } = usePreferences();

  useEffect(() => {
    if (!notificationsEnabled) {
      return;
    }
    // A failed check is not worth interrupting the user for. The next hourly
    // check simply tries again.
    const check = () => void remind(notifyDaysBefore, locale).catch(() => undefined);

    check();
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [notificationsEnabled, notifyDaysBefore, locale]);

  return null;
}
