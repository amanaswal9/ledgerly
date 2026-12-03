import type { Category, EntryKind } from "@/lib/api";

interface CategoryOptionsProps {
  categories: Category[];
  kind: EntryKind;
  // An archived category stays in the list while an entry still uses it.
  selectedId?: number | null;
}

// The options for a category picker: each top-level category followed by its
// subcategories, written as "Groceries / Vegetables".
export function CategoryOptions({ categories, kind, selectedId }: CategoryOptionsProps) {
  const usable = categories.filter(
    (category) => category.kind === kind && (!category.archived || category.id === selectedId),
  );
  const parents = usable.filter((category) => category.parentId === null);

  return (
    <>
      {parents.map((parent) => (
        <CategoryBranch key={parent.id} parent={parent} all={usable} />
      ))}
    </>
  );
}

function CategoryBranch({ parent, all }: { parent: Category; all: Category[] }) {
  return (
    <>
      <option value={parent.id}>{parent.name}</option>
      {all
        .filter((category) => category.parentId === parent.id)
        .map((child) => (
          <option key={child.id} value={child.id}>
            {parent.name} / {child.name}
          </option>
        ))}
    </>
  );
}
