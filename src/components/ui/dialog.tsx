import { useEffect, useRef } from "react";
import type { FormEvent, ReactNode } from "react";
import { X } from "lucide-react";
import { Button, IconButton } from "./button";

interface DialogProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  // Buttons shown along the bottom edge.
  footer?: ReactNode;
  // When set, the body is a form and Enter submits it.
  onSubmit?: () => void;
}

// A modal built on the native dialog element, which handles the focus trap,
// the Escape key and the backdrop. On phones it becomes a sheet at the bottom.
export function Dialog({ open, title, description, onClose, children, footer, onSubmit }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit?.();
  };

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      // A click that lands on the dialog itself is a click on the backdrop.
      onClick={(event) => event.target === ref.current && onClose()}
      className="m-auto max-h-none w-full max-w-lg overflow-hidden rounded-lg border border-rule bg-surface p-0 text-ink shadow-xl backdrop:bg-overlay max-sm:mb-[var(--keyboard-height,0px)] max-sm:max-w-none max-sm:rounded-b-none"
    >
      {open && (
        <form onSubmit={handleSubmit} className="dialog-height flex flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
            <div>
              <h2 className="text-base font-semibold">{title}</h2>
              {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
            </div>
            <IconButton label="Close" onClick={onClose}>
              <X size={18} />
            </IconButton>
          </header>
          <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">{children}</div>
          {footer && (
            <footer className="flex flex-wrap justify-end gap-2 border-t border-rule px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              {footer}
            </footer>
          )}
        </form>
      )}
    </dialog>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  // Names the action, such as "Delete account".
  confirmLabel: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

// Asks before doing something that cannot be undone.
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  destructive = false,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      onSubmit={onConfirm}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={destructive ? "danger" : "primary"} busy={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink">{message}</p>
    </Dialog>
  );
}
