# Financial rules

These are the rules the code follows. Each one is covered by a test.

## Money

- Amounts are whole numbers of the currency's minor unit, using the ISO 4217
  precision: two places for INR and USD, none for JPY, three for KWD.
- Amounts on transactions are positive. The type says which way money moved.
  The one exception is a balance correction, which can be negative.
- When a decimal has to become minor units, halves round away from zero.
- The currency list is bundled in `shared/currencies.json`: code, name, symbol,
  decimal places, and whether the symbol follows the number. Nothing is looked
  up online.
- Typed amounts follow the number format in Settings. A point or comma counts as
  grouping only where it splits the digits correctly, so `12,50` is never read
  as 1250. CSV files are read the same way, with a point as the expected mark.

## Currencies

- Ledgerly ships the ISO 4217 list and never fetches exchange rates.
- No figure is ever the sum of two currencies. Totals, net worth, cash flow
  and charts are per currency.
- A transfer needs both accounts in the same currency.

## Balances

Balance = opening balance + income - expenses - transfers out + transfers in.

## Kinds of entry

- Spending and income are counted in cash flow, budgets and reports.
- A transfer moves money between two of your accounts and is never counted.
- A refund adds money back to an account and lowers its category's spending.
  It is not income.
- A split bill is one payment shared across categories. Each part counts in
  its own category, and the parts must add up to the amount paid.
- A loan EMI leaves the paying account in full. The principal reduces what is
  owed on the loan account; the interest part counts as spending.
- Money lent or borrowed is a transfer to or from a person account. A
  positive person balance means they owe you, a negative one that you owe
  them. It is never spending or income.
- A balance correction brings an account to the balance counted by hand. It
  changes the balance only, never income or spending.

## Cash flow

- Income and expenses exclude transfers.
- Net = income - expenses.
- Savings rate = (income - expenses) / income. It is undefined when income is
  zero, and negative when more was spent than earned.

## Budgets

- A budget counts expenses in its currency within its period. A category
  budget includes that category's subcategories.
- Weeks run Monday to Sunday. Months are calendar months.
- With carry forward on, the previous period's unspent amount is added, or its
  overspend subtracted. Only one period is carried, and nothing is carried
  into a budget's first period.
- The history of a budget covers up to twelve periods. Earlier periods are
  measured against the amount the budget is set to now, because past amounts
  are not stored.
- A template stores weekly and monthly budgets only. Applying one creates
  the budgets that are missing and leaves existing ones alone.

## Savings goals

- Contributions are allocations, not expenses, and do not change any account
  balance.
- A goal cannot be withdrawn below zero.

## Recurring payments

- Month-based schedules are measured from the start date, so a rule that
  starts on the 31st falls on the last day of shorter months and returns to
  the 31st afterwards.
- Nothing is posted without the user confirming it.
- A new entry can be marked as repeating. That creates the rule and counts
  the entry itself as the first occurrence, so it is not offered again.
- One occurrence can be posted once. The database enforces this.

## Investments

- Cost basis is weighted average cost for every asset type: a sale removes
  cost in proportion to the units sold.
- Fees are added to cost on a purchase and deducted from proceeds on a sale.
- Market value uses the most recent price the user entered. Until a price is
  entered, net worth counts the holding at cost.
- This is not FIFO and is not suitable for tax filing.
- Portfolio history values each month end with the trades made up to that
  day and the latest price entered on or before it. A holding with no price
  by then is counted at cost.
- Importing a trades file adds every row. Importing the same file twice
  records the trades twice.

## Net worth

Net worth = positive account balances + investments - negative balances, per
currency. Archived accounts and archived assets are left out.

Net worth history is the month-end account balance plus the portfolio value
for the same month end, per currency.

## Financial year

The financial year starts in the month chosen in Settings, April by default.
It drives the "This financial year" and "Previous financial year" ranges.

## Calculators

Each calculator shows its formula and assumptions on screen. India tax
estimates come from a dated rule set in
`src/features/calculators/india-tax-rules.ts` and are labelled with the
financial year they apply to.
