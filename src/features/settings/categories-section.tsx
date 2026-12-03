// Category management: add, rename, nest one level deep, archive and restore.
import { useState } from "react";
import { Archive, ArchiveRestore, CornerDownRight, Pencil, Plus } from "lucide-react";
import { categories as categoriesApi } from "@/lib/api";
import type { Category, EntryKind } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAsync } from "@/lib/use-async";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/ui/field";
import { Badge, ErrorState, LoadingRows } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { SettingsSection } from "./settings-section";

const kindLabels: Record<EntryKind, string> = {
  expense: "Expense categories",
  income: "Income categories",
};

// What the form dialog is doing: editing a category or adding a new one.
type FormTarget =
  | { mode: "edit"; category: Category }
  | { mode: "add"; kind: EntryKind; parentId: number | null };

export function CategoriesSection() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => categoriesApi.list(), []);
  const [target, setTarget] = useState<FormTarget | null>(null);

  const setArchived = async (category: Category, archived: boolean) => {
    try {
      await categoriesApi.setArchived(category.id, archived);
      toast.success(archived ? `${category.name} archived` : `${category.name} restored`);
      reload();
    } catch (reason) {
      toast.error(reason);
    }
  };

  return (
    <SettingsSection
      title="Categories"
      description="Archiving hides a category from pickers. Entries already filed under it keep it. Archiving a category also archives its subcategories."
    >
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        loading && <LoadingRows />
      ) : (
        <div className="grid gap-8 lg:grid-cols-2">
          {(["expense", "income"] as const).map((kind) => (
            <div key={kind}>
              <div className="flex items-center justify-between border-b border-rule pb-1.5">
                <h3 className="text-sm font-semibold">{kindLabels[kind]}</h3>
                <Button
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={() => setTarget({ mode: "add", kind, parentId: null })}
                >
                  Add category
                </Button>
              </div>
              <ul>
                {data
                  .filter((category) => category.kind === kind && category.parentId === null)
                  .map((parent) => (
                    <li key={parent.id}>
                      <CategoryRow
                        category={parent}
                        onEdit={() => setTarget({ mode: "edit", category: parent })}
                        onArchive={setArchived}
                        onAddChild={() => setTarget({ mode: "add", kind, parentId: parent.id })}
                      />
                      <ul>
                        {data
                          .filter((child) => child.parentId === parent.id)
                          .map((child) => (
                            <li key={child.id}>
                              <CategoryRow
                                category={child}
                                onEdit={() => setTarget({ mode: "edit", category: child })}
                                onArchive={setArchived}
                              />
                            </li>
                          ))}
                      </ul>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {target && data && (
        <CategoryForm
          target={target}
          all={data}
          onClose={() => setTarget(null)}
          onSaved={() => {
            setTarget(null);
            reload();
          }}
        />
      )}
    </SettingsSection>
  );
}

interface CategoryRowProps {
  category: Category;
  onEdit: () => void;
  onArchive: (category: Category, archived: boolean) => void;
  // Present only on top-level categories, which may hold subcategories.
  onAddChild?: () => void;
}

function CategoryRow({ category, onEdit, onArchive, onAddChild }: CategoryRowProps) {
  const nested = category.parentId !== null;

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 border-b border-rule py-1",
        nested && "pl-5",
        category.archived && "text-muted",
      )}
    >
      <p className="flex min-w-0 items-center gap-1.5 text-sm">
        {nested && <CornerDownRight size={13} className="shrink-0 text-muted" aria-hidden />}
        <span className="truncate">{category.name}</span>
        {category.archived && <Badge>Archived</Badge>}
      </p>
      <div className="flex shrink-0">
        {onAddChild && !category.archived && (
          <IconButton label={`Add a subcategory to ${category.name}`} onClick={onAddChild}>
            <Plus size={15} />
          </IconButton>
        )}
        <IconButton label={`Rename ${category.name}`} onClick={onEdit}>
          <Pencil size={15} />
        </IconButton>
        <IconButton
          label={category.archived ? `Restore ${category.name}` : `Archive ${category.name}`}
          onClick={() => onArchive(category, !category.archived)}
        >
          {category.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
        </IconButton>
      </div>
    </div>
  );
}

interface CategoryFormProps {
  target: FormTarget;
  all: Category[];
  onClose: () => void;
  onSaved: () => void;
}

function CategoryForm({ target, all, onClose, onSaved }: CategoryFormProps) {
  const toast = useToast();
  const editing = target.mode === "edit" ? target.category : null;
  const kind = editing?.kind ?? (target.mode === "add" ? target.kind : "expense");

  const [name, setName] = useState(editing?.name ?? "");
  const [parentId, setParentId] = useState<number | null>(
    editing ? editing.parentId : target.mode === "add" ? target.parentId : null,
  );
  const [busy, setBusy] = useState(false);

  // A category that has subcategories cannot itself be moved under a parent.
  const hasChildren = editing !== null && all.some((category) => category.parentId === editing.id);
  const possibleParents = all.filter(
    (category) =>
      category.kind === kind &&
      category.parentId === null &&
      !category.archived &&
      category.id !== editing?.id,
  );

  const save = async () => {
    if (name.trim() === "") {
      return;
    }
    setBusy(true);
    try {
      await categoriesApi.save({ id: editing?.id ?? null, name, kind, parentId });
      toast.success(editing ? "Category updated" : "Category added");
      onSaved();
    } catch (reason) {
      toast.error(reason);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title={editing ? "Edit category" : kind === "income" ? "Add income category" : "Add expense category"}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={name.trim() === ""} busy={busy}>
            {editing ? "Save changes" : "Add category"}
          </Button>
        </>
      }
    >
      <TextField
        label="Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
        autoFocus
      />
      <SelectField
        label="Inside"
        value={parentId ?? ""}
        disabled={hasChildren}
        onChange={(event) => setParentId(event.target.value === "" ? null : Number(event.target.value))}
        hint={
          hasChildren
            ? "This category has subcategories, so it has to stay at the top level."
            : "Pick a parent to make this a subcategory. Subcategories go one level deep."
        }
      >
        <option value="">Top level</option>
        {possibleParents.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </SelectField>
    </Dialog>
  );
}
