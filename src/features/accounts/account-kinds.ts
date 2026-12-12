import type { Account, AccountKind } from "@/lib/api";

// Display names for the account types, in the order the picker shows them.
export const accountKindLabels: Record<AccountKind, string> = {
  savings: "Savings account",
  current: "Current account",
  cash: "Cash",
  wallet: "Digital wallet",
  credit_card: "Credit card",
  fixed_deposit: "Fixed deposit",
  investment: "Investment account",
  loan: "Loan",
  person: "Person (money lent or borrowed)",
  custom: "Other",
};

// True for accounts you spend from or are paid into. People and loans only
// keep track of money owed, so forms leave them out of the account pickers.
export function isOwnAccount(account: Account): boolean {
  return account.kind !== "person" && account.kind !== "loan";
}
