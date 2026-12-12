// The full licence texts of Ledgerly and everything it is built from.
//
// The texts come from shared/licences.json, which scripts/licence-inventory.mjs
// writes. The file is large, so it is only loaded when the dialog is opened.
import { useAsync } from "@/lib/use-async";
import { Dialog } from "@/components/ui/dialog";
import { ErrorState, LoadingRows } from "@/components/ui/feedback";

interface LicencesDialogProps {
  open: boolean;
  onClose: () => void;
}

// Names the first package and counts the rest, since some texts cover dozens.
function heading(packages: string[]): string {
  const others = packages.length - 1;
  if (others === 0) {
    return packages[0];
  }
  return `${packages[0]} and ${others} ${others === 1 ? "other" : "others"}`;
}

function LicenceList() {
  const { data, error, reload } = useAsync(
    () => import("@shared/licences.json").then((file) => file.default),
    [],
  );

  if (error) {
    return <ErrorState error={error} onRetry={reload} />;
  }
  if (!data) {
    return <LoadingRows rows={6} />;
  }
  return (
    <ul>
      {data.map((licence, index) => (
        <li key={index} className="border-b border-rule">
          <details>
            <summary className="cursor-pointer py-2.5 text-sm break-words">{heading(licence.packages)}</summary>
            {licence.packages.length > 1 && (
              <p className="pb-2 text-sm text-muted">Covers {licence.packages.join(", ")}.</p>
            )}
            <pre className="pb-4 font-sans text-xs leading-relaxed break-words whitespace-pre-wrap">{licence.text}</pre>
          </details>
        </li>
      ))}
    </ul>
  );
}

export function LicencesDialog({ open, onClose }: LicencesDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Licences"
      description="Choose a name to read its licence in full."
    >
      <LicenceList />
    </Dialog>
  );
}
