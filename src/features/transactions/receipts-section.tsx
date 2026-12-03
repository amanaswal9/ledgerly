// The "Receipts" part of the entry dialog.
//
// An entry that already exists shows its stored receipts and changes them
// straight away. A new entry has no id yet, so the chosen files are only
// remembered here and the form attaches them once the entry has been saved.
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { open as chooseFiles, save as chooseSavePath } from "@tauri-apps/plugin-dialog";
import { Download, Eye, EyeOff, Paperclip, Trash2 } from "lucide-react";
import { attachments as attachmentsApi, errorMessage } from "@/lib/api";
import type { Attachment } from "@/lib/api";
import { useAsync } from "@/lib/use-async";
import { Button, IconButton } from "@/components/ui/button";
import { ErrorState, LoadingRows } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";

// The backend enforces the same limits. They are repeated here so the form
// can explain them before a file is refused.
export const MAX_RECEIPTS = 5;
const RECEIPT_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "pdf"];
const LIMITS_NOTE = `JPEG, PNG, WebP or PDF, up to 5 MB each and ${MAX_RECEIPTS} per entry.`;

// The last part of a path, whichever way the slashes lean. Android hands over
// a content address with no readable name in it.
export function fileNameOf(path: string): string {
  if (path.startsWith("content://")) {
    return "Chosen file";
  }
  return path.split(/[\\/]/).pop() ?? path;
}

// "340 KB" or "1.2 MB".
function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Opens the system file picker and returns the chosen paths.
async function pickReceiptFiles(): Promise<string[]> {
  const chosen = await chooseFiles({
    multiple: true,
    filters: [{ name: "Receipts", extensions: RECEIPT_EXTENSIONS }],
  });
  if (chosen === null) {
    return [];
  }
  return Array.isArray(chosen) ? chosen : [chosen];
}

function SectionFrame({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Receipts" className="flex flex-col gap-2 border-t border-rule pt-4">
      <h3 className="text-[0.8rem] font-medium">Receipts (optional)</h3>
      {children}
      <p className="text-[0.78rem] text-muted">{LIMITS_NOTE}</p>
    </section>
  );
}

interface PendingReceiptsProps {
  // Paths chosen so far for an entry that has not been saved yet.
  paths: string[];
  onChange: (paths: string[]) => void;
}

// Receipts for a new entry: a list of files waiting to be attached.
export function PendingReceipts({ paths, onChange }: PendingReceiptsProps) {
  const toast = useToast();

  const add = async () => {
    try {
      const chosen = await pickReceiptFiles();
      const merged = [...paths, ...chosen.filter((path) => !paths.includes(path))];
      if (merged.length > MAX_RECEIPTS) {
        toast.error(`An entry can hold up to ${MAX_RECEIPTS} receipts. The extra files were left out.`);
      }
      onChange(merged.slice(0, MAX_RECEIPTS));
    } catch (reason) {
      toast.error(reason);
    }
  };

  return (
    <SectionFrame>
      {paths.length > 0 && (
        <ul className="border-t border-rule">
          {paths.map((path) => (
            <li key={path} className="flex items-center justify-between gap-3 border-b border-rule py-1.5">
              <p className="min-w-0 truncate text-sm">{fileNameOf(path)}</p>
              <IconButton
                label={`Remove ${fileNameOf(path)}`}
                onClick={() => onChange(paths.filter((candidate) => candidate !== path))}
              >
                <Trash2 size={15} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <Button
        size="sm"
        className="w-fit"
        icon={<Paperclip size={14} />}
        disabled={paths.length >= MAX_RECEIPTS}
        onClick={() => void add()}
      >
        Choose files
      </Button>
      {paths.length > 0 && (
        <p className="text-[0.78rem] text-muted">These are attached when you add the entry.</p>
      )}
    </SectionFrame>
  );
}

interface SavedReceiptsProps {
  transactionId: number;
  // Called after a receipt was added or deleted, so the list can refresh its count.
  onChanged: () => void;
}

// Receipts for an existing entry. Every action here is saved immediately.
export function SavedReceipts({ transactionId, onChanged }: SavedReceiptsProps) {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => attachmentsApi.list(transactionId), [transactionId]);
  const [busy, setBusy] = useState(false);
  // The receipt currently shown as a picture, and the one awaiting a delete confirmation.
  const [previewing, setPreviewing] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);

  const receipts = data ?? [];
  const full = receipts.length >= MAX_RECEIPTS;

  const add = async () => {
    setBusy(true);
    try {
      const chosen = await pickReceiptFiles();
      const room = MAX_RECEIPTS - receipts.length;
      let added = 0;
      const problems: string[] = [];
      for (const path of chosen.slice(0, room)) {
        try {
          await attachmentsApi.add(transactionId, path);
          added += 1;
        } catch (reason) {
          problems.push(`${fileNameOf(path)}: ${errorMessage(reason)}`);
        }
      }
      if (chosen.length > room) {
        problems.push(`Only ${room} more could be attached. The extra files were left out.`);
      }
      if (added > 0) {
        toast.success(added === 1 ? "Receipt attached" : `${added} receipts attached`);
        reload();
        onChanged();
      }
      for (const problem of problems) {
        toast.error(problem);
      }
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  const saveCopy = async (receipt: Attachment) => {
    try {
      const path = await chooseSavePath({ defaultPath: receipt.fileName });
      if (path) {
        await attachmentsApi.saveCopy(receipt.id, path);
        toast.success("Copy saved");
      }
    } catch (reason) {
      toast.error(reason);
    }
  };

  const remove = async (receipt: Attachment) => {
    try {
      await attachmentsApi.remove(receipt.id);
      toast.success("Receipt deleted");
      if (previewing === receipt.id) {
        setPreviewing(null);
      }
      reload();
      onChanged();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setConfirming(null);
    }
  };

  return (
    <SectionFrame>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data && loading ? (
        <LoadingRows rows={1} />
      ) : (
        receipts.length > 0 && (
          <ul className="border-t border-rule">
            {receipts.map((receipt) => (
              <li key={receipt.id} className="border-b border-rule py-1.5">
                {confirming === receipt.id ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm">Delete {receipt.fileName}? This cannot be undone.</p>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => setConfirming(null)}>
                        Keep
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => void remove(receipt)}>
                        Delete receipt
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 truncate text-sm">
                      {receipt.fileName} <span className="text-muted">({formatSize(receipt.sizeBytes)})</span>
                    </p>
                    <div className="flex shrink-0">
                      {receipt.mimeType.startsWith("image/") && (
                        <IconButton
                          label={previewing === receipt.id ? `Hide ${receipt.fileName}` : `Preview ${receipt.fileName}`}
                          onClick={() => setPreviewing(previewing === receipt.id ? null : receipt.id)}
                        >
                          {previewing === receipt.id ? <EyeOff size={15} /> : <Eye size={15} />}
                        </IconButton>
                      )}
                      <IconButton label={`Save a copy of ${receipt.fileName}`} onClick={() => void saveCopy(receipt)}>
                        <Download size={15} />
                      </IconButton>
                      <IconButton label={`Delete ${receipt.fileName}`} onClick={() => setConfirming(receipt.id)}>
                        <Trash2 size={15} />
                      </IconButton>
                    </div>
                  </div>
                )}
                {previewing === receipt.id && <ReceiptImage receipt={receipt} />}
              </li>
            ))}
          </ul>
        )
      )}
      <Button
        size="sm"
        className="w-fit"
        icon={<Paperclip size={14} />}
        disabled={full}
        busy={busy}
        onClick={() => void add()}
      >
        Attach a receipt
      </Button>
    </SectionFrame>
  );
}

// Loads a stored image and shows it. The temporary address made for the
// picture is released as soon as the preview closes.
function ReceiptImage({ receipt }: { receipt: Attachment }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;

    attachmentsApi
      .content(receipt.id)
      .then((bytes) => {
        if (cancelled) {
          return;
        }
        created = URL.createObjectURL(new Blob([bytes], { type: receipt.mimeType }));
        setUrl(created);
      })
      .catch((reason) => {
        if (!cancelled) {
          setFailure(reason);
        }
      });

    return () => {
      cancelled = true;
      if (created) {
        URL.revokeObjectURL(created);
      }
    };
  }, [receipt.id, receipt.mimeType]);

  if (failure) {
    return <p className="mt-2 text-sm text-negative">The preview could not be loaded. {errorMessage(failure)}</p>;
  }
  if (!url) {
    return <LoadingRows rows={2} />;
  }
  return (
    <img
      src={url}
      alt={`Receipt ${receipt.fileName}`}
      className="mt-2 max-h-80 w-full rounded-md border border-rule object-contain"
    />
  );
}
