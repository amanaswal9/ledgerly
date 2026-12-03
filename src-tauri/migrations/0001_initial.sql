-- Ledgerly schema, version 1.
--
-- Conventions
--   * Money is stored as a whole number of minor units (paise, cents, fils)
--     in the currency named on the same row. No floating point, ever.
--   * Amounts on transactions are always positive. The kind column says which
--     way the money moved.
--   * Dates are ISO 8601 text (YYYY-MM-DD) so they sort correctly as strings.
--   * Nothing is converted between currencies. Every total is per currency.

CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE accounts (
    id              INTEGER PRIMARY KEY,
    name            TEXT    NOT NULL CHECK (length(trim(name)) > 0),
    kind            TEXT    NOT NULL CHECK (kind IN (
                        'savings', 'current', 'cash', 'wallet', 'credit_card',
                        'fixed_deposit', 'investment', 'custom')),
    currency        TEXT    NOT NULL CHECK (length(currency) = 3),
    opening_balance INTEGER NOT NULL DEFAULT 0,
    opening_date    TEXT    NOT NULL,
    institution     TEXT,
    description     TEXT,
    archived        INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE categories (
    id        INTEGER PRIMARY KEY,
    name      TEXT    NOT NULL CHECK (length(trim(name)) > 0),
    kind      TEXT    NOT NULL CHECK (kind IN ('income', 'expense')),
    parent_id INTEGER REFERENCES categories (id) ON DELETE CASCADE,
    archived  INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
);

-- A name may repeat under different parents but not within one level.
CREATE UNIQUE INDEX idx_categories_unique_name
    ON categories (kind, ifnull(parent_id, 0), lower(name));

CREATE TABLE recurring_rules (
    id             INTEGER PRIMARY KEY,
    kind           TEXT    NOT NULL CHECK (kind IN ('income', 'expense')),
    title          TEXT    NOT NULL CHECK (length(trim(title)) > 0),
    amount         INTEGER NOT NULL CHECK (amount > 0),
    currency       TEXT    NOT NULL CHECK (length(currency) = 3),
    account_id     INTEGER NOT NULL REFERENCES accounts (id),
    category_id    INTEGER REFERENCES categories (id) ON DELETE SET NULL,
    frequency      TEXT    NOT NULL CHECK (frequency IN (
                       'daily', 'weekly', 'biweekly', 'monthly', 'quarterly',
                       'half_yearly', 'annually', 'custom_days')),
    interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count > 0),
    start_on       TEXT    NOT NULL,
    end_on         TEXT,
    status         TEXT    NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active', 'paused', 'ended'))
);

CREATE TABLE transactions (
    id             INTEGER PRIMARY KEY,
    kind           TEXT    NOT NULL CHECK (kind IN ('income', 'expense', 'transfer')),
    title          TEXT    NOT NULL CHECK (length(trim(title)) > 0),
    amount         INTEGER NOT NULL CHECK (amount > 0),
    currency       TEXT    NOT NULL CHECK (length(currency) = 3),
    account_id     INTEGER NOT NULL REFERENCES accounts (id),
    -- Only transfers have a destination. It must differ from the source.
    to_account_id  INTEGER REFERENCES accounts (id),
    category_id    INTEGER REFERENCES categories (id) ON DELETE SET NULL,
    counterparty   TEXT,
    payment_method TEXT,
    occurred_on    TEXT    NOT NULL,
    notes          TEXT,
    -- Optional gross salary figure kept purely for reference.
    gross_amount   INTEGER CHECK (gross_amount IS NULL OR gross_amount > 0),
    -- Set when a recurring rule produced this row. The pair is unique, which
    -- is what stops a rule from posting the same occurrence twice.
    recurring_id   INTEGER REFERENCES recurring_rules (id) ON DELETE SET NULL,
    recurring_due_on TEXT,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    CHECK ((kind = 'transfer') = (to_account_id IS NOT NULL)),
    CHECK (to_account_id IS NULL OR to_account_id <> account_id)
);

CREATE INDEX idx_transactions_date     ON transactions (occurred_on DESC, id DESC);
CREATE INDEX idx_transactions_account  ON transactions (account_id, occurred_on);
CREATE INDEX idx_transactions_target   ON transactions (to_account_id) WHERE to_account_id IS NOT NULL;
CREATE INDEX idx_transactions_category ON transactions (category_id, occurred_on);
CREATE UNIQUE INDEX idx_transactions_occurrence
    ON transactions (recurring_id, recurring_due_on) WHERE recurring_id IS NOT NULL;

-- Occurrences the user chose to skip, so they are not offered again.
CREATE TABLE recurring_skips (
    recurring_id INTEGER NOT NULL REFERENCES recurring_rules (id) ON DELETE CASCADE,
    due_on       TEXT    NOT NULL,
    PRIMARY KEY (recurring_id, due_on)
) WITHOUT ROWID;

CREATE TABLE tags (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE transaction_tags (
    transaction_id INTEGER NOT NULL REFERENCES transactions (id) ON DELETE CASCADE,
    tag_id         INTEGER NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
    PRIMARY KEY (transaction_id, tag_id)
) WITHOUT ROWID;

CREATE TABLE budgets (
    id            INTEGER PRIMARY KEY,
    name          TEXT    NOT NULL CHECK (length(trim(name)) > 0),
    period        TEXT    NOT NULL CHECK (period IN ('weekly', 'monthly', 'custom')),
    -- Custom budgets use both dates. Weekly and monthly ones repeat, and
    -- start_on only marks when they first apply.
    start_on      TEXT    NOT NULL,
    end_on        TEXT,
    currency      TEXT    NOT NULL CHECK (length(currency) = 3),
    -- NULL means the budget covers all spending in that currency.
    category_id   INTEGER REFERENCES categories (id) ON DELETE CASCADE,
    amount        INTEGER NOT NULL CHECK (amount > 0),
    carry_forward INTEGER NOT NULL DEFAULT 0 CHECK (carry_forward IN (0, 1)),
    archived      INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    CHECK (period <> 'custom' OR end_on IS NOT NULL)
);

CREATE TABLE goals (
    id            INTEGER PRIMARY KEY,
    name          TEXT    NOT NULL CHECK (length(trim(name)) > 0),
    target_amount INTEGER NOT NULL CHECK (target_amount > 0),
    currency      TEXT    NOT NULL CHECK (length(currency) = 3),
    target_date   TEXT,
    account_id    INTEGER REFERENCES accounts (id) ON DELETE SET NULL,
    description   TEXT,
    archived      INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Money set aside towards a goal. This is an allocation, not spending, so it
-- never touches the transactions table. Withdrawals are negative amounts.
CREATE TABLE goal_contributions (
    id          INTEGER PRIMARY KEY,
    goal_id     INTEGER NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
    amount      INTEGER NOT NULL CHECK (amount <> 0),
    occurred_on TEXT    NOT NULL,
    note        TEXT
);

CREATE INDEX idx_goal_contributions_goal ON goal_contributions (goal_id, occurred_on);

CREATE TABLE assets (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL CHECK (length(trim(name)) > 0),
    kind       TEXT    NOT NULL CHECK (kind IN (
                   'stock', 'mutual_fund', 'etf', 'bond', 'fixed_deposit',
                   'gold', 'crypto', 'custom')),
    symbol     TEXT,
    currency   TEXT    NOT NULL CHECK (length(currency) = 3),
    account_id INTEGER REFERENCES accounts (id) ON DELETE SET NULL,
    notes      TEXT,
    archived   INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
);

-- Quantity and unit price are decimal text because units can be fractional
-- (mutual fund units, grams of gold, satoshis). Fees are minor units.
CREATE TABLE asset_trades (
    id         INTEGER PRIMARY KEY,
    asset_id   INTEGER NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
    side       TEXT    NOT NULL CHECK (side IN ('buy', 'sell')),
    quantity   TEXT    NOT NULL,
    unit_price TEXT    NOT NULL,
    fees       INTEGER NOT NULL DEFAULT 0 CHECK (fees >= 0),
    traded_on  TEXT    NOT NULL,
    notes      TEXT
);

CREATE INDEX idx_asset_trades_asset ON asset_trades (asset_id, traded_on, id);

-- Prices the user typed in by hand. Old rows are kept so the portfolio
-- history can be redrawn later.
CREATE TABLE asset_valuations (
    id         INTEGER PRIMARY KEY,
    asset_id   INTEGER NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
    unit_price TEXT    NOT NULL,
    valued_on  TEXT    NOT NULL,
    UNIQUE (asset_id, valued_on)
);

-- The one place an account balance is worked out. Everything else reads this
-- view, so the figure cannot drift between screens.
CREATE VIEW account_balances AS
SELECT a.id AS account_id,
       a.opening_balance
       + ifnull((SELECT sum(CASE t.kind WHEN 'income' THEN t.amount ELSE -t.amount END)
                 FROM transactions t WHERE t.account_id = a.id), 0)
       + ifnull((SELECT sum(t.amount)
                 FROM transactions t WHERE t.to_account_id = a.id), 0) AS balance
FROM accounts a;

-- Starter categories. Users can rename, archive or add their own.
INSERT INTO categories (name, kind) VALUES
    ('Salary', 'income'), ('Freelance', 'income'), ('Business', 'income'),
    ('Rental', 'income'), ('Interest', 'income'), ('Bonus', 'income'),
    ('Gifts received', 'income'), ('Other income', 'income'),
    ('Housing', 'expense'), ('Groceries', 'expense'), ('Restaurants', 'expense'),
    ('Transportation', 'expense'), ('Fuel', 'expense'), ('Utilities', 'expense'),
    ('Healthcare', 'expense'), ('Education', 'expense'), ('Shopping', 'expense'),
    ('Entertainment', 'expense'), ('Travel', 'expense'), ('Personal care', 'expense'),
    ('Insurance', 'expense'), ('Loan payments', 'expense'), ('Subscriptions', 'expense'),
    ('Gifts', 'expense'), ('Other', 'expense');
