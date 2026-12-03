// Locks the app after a period without input.
//
// Only meaningful when the data is encrypted: locking drops the decrypted
// database from memory, and the passphrase is needed to open it again.
import { useEffect } from "react";
import { useToast } from "@/components/ui/toast";
import { usePreferences } from "./preferences";
import { useVault } from "./vault-gate";

// How often the idle time is compared with the limit.
const CHECK_EVERY_MS = 10 * 1000;

// Input that counts as the user still being there.
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "touchstart", "wheel"] as const;

// Draws nothing. Mounted once inside the unlocked app.
export function AutoLock() {
  const { encrypted, lock } = useVault();
  const { autoLockMinutes } = usePreferences();
  const toast = useToast();

  useEffect(() => {
    if (!encrypted || autoLockMinutes <= 0) {
      return;
    }
    const limit = autoLockMinutes * 60 * 1000;
    let lastActivity = Date.now();
    let locking = false;

    const noteActivity = () => {
      lastActivity = Date.now();
    };

    // Comparing clock times, instead of restarting a timer on every mouse
    // move, also catches a laptop that slept past the limit.
    const lockIfIdle = () => {
      if (locking || Date.now() - lastActivity < limit) {
        return;
      }
      locking = true;
      lock().catch((reason) => {
        locking = false;
        toast.error(reason);
      });
    };

    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, noteActivity, { passive: true });
    }
    document.addEventListener("visibilitychange", lockIfIdle);
    const timer = window.setInterval(lockIfIdle, CHECK_EVERY_MS);

    return () => {
      for (const name of ACTIVITY_EVENTS) {
        window.removeEventListener(name, noteActivity);
      }
      document.removeEventListener("visibilitychange", lockIfIdle);
      window.clearInterval(timer);
    };
  }, [encrypted, autoLockMinutes, lock, toast]);

  return null;
}
