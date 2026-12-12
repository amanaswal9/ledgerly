import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { errorMessage, vault } from "@/lib/api";
import type { VaultStatus } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { ErrorState } from "@/components/ui/feedback";
import { MIN_PASSPHRASE_LENGTH } from "@/lib/passphrase";

interface VaultControls {
  encrypted: boolean;
  // Closes the data and returns to the passphrase screen.
  lock: () => Promise<void>;
  // Re-reads the status after the passphrase was set, changed or removed.
  refresh: () => Promise<void>;
}

const VaultContext = createContext<VaultControls | null>(null);

export function useVault(): VaultControls {
  const controls = useContext(VaultContext);
  if (!controls) {
    throw new Error("useVault must be used inside VaultGate");
  }
  return controls;
}

// Stands between the user and the app until the data is open. First run asks
// whether to protect it with a passphrase; later runs ask for that passphrase.
export function VaultGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<VaultStatus>();
  const [failure, setFailure] = useState<unknown>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await vault.status());
      setFailure(null);
    } catch (error) {
      setFailure(error);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const lock = useCallback(async () => setStatus(await vault.lock()), []);

  if (failure) {
    return (
      <Centered>
        <ErrorState error={failure} onRetry={refresh} />
      </Centered>
    );
  }
  if (!status) {
    return null;
  }
  if (status.state === "new") {
    return <Welcome onReady={setStatus} />;
  }
  if (status.state === "locked") {
    return <Unlock onReady={setStatus} />;
  }
  return (
    <VaultContext.Provider value={{ encrypted: status.encrypted, lock, refresh }}>
      {children}
    </VaultContext.Provider>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 py-10">
      {children}
    </main>
  );
}

function Welcome({ onReady }: { onReady: (status: VaultStatus) => void }) {
  const [passphrase, setPassphrase] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async (secret: string | null) => {
    setBusy(true);
    setError(null);
    try {
      onReady(await vault.create(secret));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const tooShort = passphrase.length > 0 && passphrase.length < MIN_PASSPHRASE_LENGTH;
  const mismatch = repeat.length > 0 && repeat !== passphrase;
  const canProtect = passphrase.length >= MIN_PASSPHRASE_LENGTH && repeat === passphrase;

  return (
    <Centered>
      <h1 className="text-3xl font-semibold tracking-tight">Ledgerly</h1>
      <p className="mt-2 text-muted">
        Your finances stay on this device. There is no account to create and nothing is sent
        anywhere.
      </p>

      <form
        className="mt-8 flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (canProtect) {
            void create(passphrase);
          }
        }}
      >
        <h2 className="text-base font-semibold">Protect your data with a passphrase</h2>
        <p className="-mt-2 text-sm text-muted">
          The passphrase encrypts everything you enter. It is never stored, so it cannot be
          recovered. If you forget it, the data cannot be opened by anyone, including you.
        </p>
        <TextField
          label="Passphrase"
          type="password"
          autoComplete="new-password"
          autoFocus
          value={passphrase}
          onChange={(event) => setPassphrase(event.target.value)}
          error={tooShort ? `Use at least ${MIN_PASSPHRASE_LENGTH} characters.` : null}
          hint="A few unrelated words are easier to remember than a jumble of symbols."
        />
        <TextField
          label="Repeat passphrase"
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
          error={mismatch ? "The two passphrases do not match." : null}
        />
        {error && (
          <p role="alert" className="text-sm text-negative">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={!canProtect} busy={busy}>
          Encrypt and start
        </Button>
        <Button variant="quiet" disabled={busy} onClick={() => void create(null)}>
          Start without a passphrase
        </Button>
        <p className="text-[0.78rem] text-muted">
          Without a passphrase, anyone who can open your files on this device can read the data.
          You can add one later in Settings.
        </p>
      </form>
    </Centered>
  );
}

function Unlock({ onReady }: { onReady: (status: VaultStatus) => void }) {
  const [passphrase, setPassphrase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const unlock = async () => {
    setBusy(true);
    setError(null);
    try {
      onReady(await vault.unlock(passphrase));
    } catch (reason) {
      setError(errorMessage(reason));
      setPassphrase("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Centered>
      <h1 className="text-3xl font-semibold tracking-tight">Ledgerly</h1>
      <p className="mt-2 text-muted">Enter your passphrase to open your data.</p>
      <form
        className="mt-8 flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void unlock();
        }}
      >
        <TextField
          label="Passphrase"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={passphrase}
          onChange={(event) => setPassphrase(event.target.value)}
          error={error}
        />
        <Button type="submit" variant="primary" disabled={passphrase.length === 0} busy={busy}>
          Unlock
        </Button>
      </form>
    </Centered>
  );
}
