// Backup and restore.
//
// A backup is one file holding everything, encrypted with a passphrase chosen
// at export time. That passphrase is separate from the one that locks the app
// and, like it, is never stored.
import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { backup, errorMessage } from "@/lib/api";
import { today } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { MIN_PASSPHRASE_LENGTH } from "@/lib/passphrase";
import { SettingsSection } from "./settings-section";

const BACKUP_EXTENSION = "ledgerly-backup";
const fileFilters = [{ name: "Ledgerly backup", extensions: [BACKUP_EXTENSION] }];

export function BackupSection() {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  // Path of the backup chosen for restoring, while its dialog is open.
  const [restorePath, setRestorePath] = useState<string | null>(null);

  const chooseBackup = async () => {
    try {
      const path = await open({ title: "Choose a backup to restore", multiple: false, filters: fileFilters });
      if (path) {
        setRestorePath(path);
      }
    } catch (reason) {
      toast.error(reason);
    }
  };

  return (
    <SettingsSection
      title="Backup and restore"
      description="Ledgerly keeps your data on this device only, so a lost or broken device means lost records unless you have a backup. Save one somewhere else now and then."
    >
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={<Download size={15} />} onClick={() => setExporting(true)}>
          Create a backup
        </Button>
        <Button icon={<Upload size={15} />} onClick={chooseBackup}>
          Restore from a backup
        </Button>
      </div>

      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
      {restorePath && <RestoreDialog path={restorePath} onClose={() => setRestorePath(null)} />}
    </SettingsSection>
  );
}

function ExportDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [passphrase, setPassphrase] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);

  const tooShort = passphrase.length > 0 && passphrase.length < MIN_PASSPHRASE_LENGTH;
  const mismatch = repeat.length > 0 && repeat !== passphrase;
  const valid = passphrase.length >= MIN_PASSPHRASE_LENGTH && repeat === passphrase;

  const exportBackup = async () => {
    if (!valid) {
      return;
    }
    setBusy(true);
    try {
      const path = await save({
        title: "Save backup",
        defaultPath: `ledgerly-${today()}.${BACKUP_EXTENSION}`,
        filters: fileFilters,
      });
      // Cancelling the file picker leaves the dialog open to try again.
      if (path) {
        await backup.exportTo(path, passphrase);
        toast.success("Backup saved");
        onClose();
      }
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title="Create a backup"
      description="Choose a passphrase for this backup file. You will need it to restore, and it cannot be recovered if forgotten."
      onClose={onClose}
      onSubmit={exportBackup}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!valid} busy={busy}>
            Choose where to save
          </Button>
        </>
      }
    >
      <TextField
        label="Backup passphrase"
        type="password"
        autoComplete="new-password"
        autoFocus
        value={passphrase}
        onChange={(event) => setPassphrase(event.target.value)}
        error={tooShort ? `Use at least ${MIN_PASSPHRASE_LENGTH} characters.` : null}
        hint="It may be the same as your app passphrase or a different one."
      />
      <TextField
        label="Repeat backup passphrase"
        type="password"
        autoComplete="new-password"
        value={repeat}
        onChange={(event) => setRepeat(event.target.value)}
        error={mismatch ? "The two passphrases do not match." : null}
      />
    </Dialog>
  );
}

function RestoreDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const toast = useToast();
  const [passphrase, setPassphrase] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const valid = passphrase.length > 0 && understood;
  // Show only the file name. The folder is the user's business, not the screen's.
  // Android hands over a content address with no readable name in it.
  const fileName = path.startsWith("content://") ? "the file you chose" : (path.split(/[\\/]/).pop() ?? path);

  const restore = async () => {
    if (!valid) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await backup.restoreFrom(path, passphrase);
      toast.success("Backup restored");
      // Start afresh so every screen reads the restored data.
      window.location.reload();
    } catch (reason) {
      setError(errorMessage(reason));
      setPassphrase("");
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title="Restore from a backup"
      description={`Restoring ${fileName}`}
      onClose={onClose}
      onSubmit={restore}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" disabled={!valid} busy={busy}>
            Replace my data
          </Button>
        </>
      }
    >
      <p className="rounded-md border border-caution bg-caution-soft px-3 py-2 text-sm">
        Everything in Ledgerly now, including accounts, transactions, budgets and settings, will be
        replaced by the contents of this backup. This cannot be undone. If you might want the
        current data again, create a backup of it first.
      </p>
      <TextField
        label="Passphrase for this backup"
        type="password"
        autoComplete="off"
        autoFocus
        value={passphrase}
        onChange={(event) => setPassphrase(event.target.value)}
        error={error}
      />
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={understood}
          onChange={(event) => setUnderstood(event.target.checked)}
        />
        I understand that my current data will be replaced.
      </label>
    </Dialog>
  );
}
