// Card colours for categories and accounts.
//
// Every category and account gets one of the dye colours from the theme, and
// keeps it everywhere: its entry cards, its budget ring and its transfers.
// The colour comes from the record's id, so it never changes between visits
// and nothing extra has to be stored.

export type Dye = "neem" | "clay" | "gulabi" | "lapis" | "turmeric" | "sindoor" | "chalk" | "ash";

// Sindoor comes last for categories so it is the rarest: it also means
// "over budget", and that warning should stand out.
const categoryDyes: Dye[] = ["neem", "clay", "gulabi", "lapis", "turmeric", "sindoor"];
const accountDyes: Dye[] = ["lapis", "turmeric", "neem", "gulabi", "clay"];

// The CSS value for a dye, so it follows the theme.
export function dyeColour(dye: Dye): string {
  return `var(--${dye})`;
}

// Sindoor is deep enough that dark text on it is hard to read.
export function dyeText(dye: Dye): string {
  return dye === "sindoor" ? "var(--chalk)" : "var(--card-ink)";
}

// Uncategorised entries are grey, so a missing category is easy to spot.
export function categoryDye(categoryId: number | null): Dye {
  return categoryId === null ? "ash" : categoryDyes[categoryId % categoryDyes.length];
}

export function accountDye(accountId: number): Dye {
  return accountDyes[accountId % accountDyes.length];
}
