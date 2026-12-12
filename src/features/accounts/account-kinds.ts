import type { AccountKind } from "@/lib/api";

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
