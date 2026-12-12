// Passphrase management.
//
// Passphrases are typed into password boxes, sent straight to the backend and
// dropped from memory when the dialog closes. They are never shown, logged or
// kept in any store.
import { useState } from "react";
import { Lock } from "lucide-react";
import { errorMessage, vault } from "@/lib/api";
import { usePreferences } from "@/app/preferences";
import { useVault } from "@/app/vault-gate";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { MIN_PASSPHRASE_LENGTH } from "@/lib/passphrase";
import { SettingsSection } from "./settings-section";

type Action = "set" | "change" | "remove";

const titles: Record<Action, string> = {
  set: "Set a passphrase",
  change: "Change passphrase",
  remove: "Remove passphrase",
};

const confirmLabels: Record<Action, string> = {
  set: "Encrypt my data",
  change: "Change passphrase",
  remove: "Remove passphrase",
};

// Idle times offered for locking automatically, in minutes. Zero is off.
const autoLockChoices = [
  { minutes: 0, label: "Never" },
  { minutes: 1, label: "After 1 minute" },
  { minutes: 5, label: "After 5 minutes" },
  { minutes: 15, label: "After 15 minutes" },
  { minutes: 30, label: "After 30 minutes" },
];

const doneMessages: Record<Action, string> = {
  set: "Your data is now encrypted",
  change: "Passphrase changed",
  remove: "Passphrase removed. Your data is no longer encrypted",
};

export function SecuritySection() {
  const toast = useToast();
  const { encrypted, lock } = useVault();
  const { autoLockMinutes, update } = usePreferences();
  const [action, setAction] = useState<Action | null>(null);

  const changeAutoLock = async (minutes: string) => {
    try {
      await update("auto_lock_minutes", minutes);
      toast.success("Setting saved");
    } catch (reason) {
      toast.error(reason);
    }
  };

  return (
    <SettingsSection title="Security">
      <p className="max-w-prose text-sm">
        {encrypted
          ? "Your data is encrypted. It is stored on this device only as an encrypted file and can be opened only with your passphrase."
          : "Your data is not encrypted. Anyone who can open files on this device can read it."}
      </p>
      <p className="mt-1 max-w-prose text-sm text-muted">
        The passphrase is never stored, so it cannot be recovered or reset. If you forget it, the
        data cannot be opened by anyone. Keep a backup and a note of the passphrase somewhere safe.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {encrypted ? (
          <>
            <Button onClick={() => setAction("change")}>Change passphrase</Button>
            <Button onClick={() => setAction("remove")}>Remove passphrase</Button>
            <Button icon={<Lock size={15} />} onClick={() => lock().catch(toast.error)}>
              Lock now
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={() => setAction("set")}>
            Set a passphrase
          </Button>
        )}
      </div>

      <SelectField
        label="Lock automatically"
        className="mt-5 max-w-xs"
        value={encrypted ? autoLockMinutes : 0}
        disabled={!encrypted}
        onChange={(event) => void changeAutoLock(event.target.value)}
        hint={
          encrypted
            ? "Counts from your last tap, click or key press. Locking closes your data until the passphrase is entered again."
            : "Needs a passphrase. Without one there is nothing to lock the data with."
        }
      >
        {autoLockChoices.map((choice) => (
          <option key={choice.minutes} value={choice.minutes}>
            {choice.label}
          </option>
        ))}
      </SelectField>

      {/* Mounted only while open, so the typed passphrases vanish with it. */}
      {action && <PassphraseDialog action={action} onClose={() => setAction(null)} />}
    </SettingsSection>
  );
}

function PassphraseDialog({ action, onClose }: { action: Action; onClose: () => void }) {
  const toast = useToast();
  const { refresh } = useVault();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const needsCurrent = action !== "set";
  const needsNext = action !== "remove";

  const tooShort = next.length > 0 && next.length < MIN_PASSPHRASE_LENGTH;
  const mismatch = repeat.length > 0 && repeat !== next;
  const valid =
    (!needsCurrent || current.length > 0) &&
    (!needsNext || (next.length >= MIN_PASSPHRASE_LENGTH && repeat === next));

  const submit = async () => {
    if (!valid) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await vault.setPassphrase(needsCurrent ? current : null, needsNext ? next : null);
      await refresh();
      toast.success(doneMessages[action]);
      onClose();
    } catch (reason) {
      // Wrong passphrase is the likely failure, so show it next to the box.
      setError(errorMessage(reason));
      setCurrent("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title={titles[action]}
      description={
        action === "remove"
          ? "Your data will be written to this device without encryption."
          : action === "set"
            ? "Everything you have entered will be encrypted with this passphrase."
            : undefined
      }
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            variant={action === "remove" ? "danger" : "primary"}
            disabled={!valid}
            busy={busy}
          >
            {confirmLabels[action]}
          </Button>
        </>
      }
    >
      {needsCurrent && (
        <TextField
          label="Current passphrase"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          error={error}
        />
      )}
      {needsNext && (
        <>
          <TextField
            label="New passphrase"
            type="password"
            autoComplete="new-password"
            autoFocus={!needsCurrent}
            value={next}
            onChange={(event) => setNext(event.target.value)}
            error={tooShort ? `Use at least ${MIN_PASSPHRASE_LENGTH} characters.` : !needsCurrent ? error : null}
            hint="A few unrelated words are easier to remember than a jumble of symbols."
          />
          <TextField
            label="Repeat new passphrase"
            type="password"
            autoComplete="new-password"
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
            error={mismatch ? "The two passphrases do not match." : null}
          />
        </>
      )}
    </Dialog>
  );
}
