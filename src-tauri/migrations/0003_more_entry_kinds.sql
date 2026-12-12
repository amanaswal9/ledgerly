-- Ledgerly schema, version 3: refunds, loan EMIs, money lent or borrowed,
-- split bills and balance corrections.
--
-- New account kinds
--   loan    money you owe on a loan. Its balance starts negative and EMIs
--           bring it back towards zero.
--   person  money between you and one person. Positive means they owe you;
--           negative means you owe them. Lending and repaying are transfers.
--
-- New entry kinds
--   refund      money back into an account. It lowers the spending of its
--               category instead of counting as income.
--   emi         a loan payment from account_id to the loan in to_account_id.
--               The whole amount leaves the paying account. `interest` of it
--               is spending; the rest reduces what is owed.
--   adjustment  a correction that brings an account to the balance counted
--               by hand. It is the one kind whose amount may be negative, and
--               it is never income or spending.
--
-- A split bill is an expense with rows in transaction_splits, one per
-- category. The parts add up to the expense amount.
--
-- SQLite cannot change a CHECK constraint in place, so the accounts and
-- transactions tables are rebuilt and their rows copied across. The app turns
-- foreign key checks off while this runs, and checks every reference
-- afterwards.

DROP VIEW account_balances;

CREATE TABLE accounts_new (
    id              INTEGER PRIMARY KEY,
    name            TEXT    NOT NULL CHECK (length(trim(name)) > 0),
    kind            TEXT    NOT NULL CHECK (kind IN (
                        'savings', 'current', 'cash', 'wallet', 'credit_card',
                        'fixed_deposit', 'investment', 'loan', 'person', 'custom')),
    currency        TEXT    NOT NULL CHECK (length(currency) = 3),
    opening_balance INTEGER NOT NULL DEFAULT 0,
    opening_date    TEXT    NOT NULL,
    institution     TEXT,
    description     TEXT,
    archived        INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO accounts_new
SELECT id, name, kind, currency, opening_balance, opening_date, institution,
       description, archived, created_at
FROM accounts;

DROP TABLE accounts;
ALTER TABLE accounts_new RENAME TO accounts;

CREATE TABLE transactions_new (
    id             INTEGER PRIMARY KEY,
    kind           TEXT    NOT NULL CHECK (kind IN (
                       'income', 'expense', 'transfer', 'refund', 'emi', 'adjustment')),
    title          TEXT    NOT NULL CHECK (length(trim(title)) > 0),
    amount         INTEGER NOT NULL CHECK (amount > 0 OR (kind = 'adjustment' AND amount <> 0)),
    currency       TEXT    NOT NULL CHECK (length(currency) = 3),
    account_id     INTEGER NOT NULL REFERENCES accounts (id),
    to_account_id  INTEGER REFERENCES accounts (id),
    category_id    INTEGER REFERENCES categories (id) ON DELETE SET NULL,
    counterparty   TEXT,
    payment_method TEXT,
    occurred_on    TEXT    NOT NULL,
    notes          TEXT,
    gross_amount   INTEGER CHECK (gross_amount IS NULL OR gross_amount > 0),
    -- The part of an EMI that is interest. Zero for every other kind.
    interest       INTEGER NOT NULL DEFAULT 0,
    recurring_id   INTEGER REFERENCES recurring_rules (id) ON DELETE SET NULL,
    recurring_due_on TEXT,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    CHECK ((kind IN ('transfer', 'emi')) = (to_account_id IS NOT NULL)),
    CHECK (to_account_id IS NULL OR to_account_id <> account_id),
    CHECK (interest = 0 OR (kind = 'emi' AND interest > 0 AND interest <= amount))
);

INSERT INTO transactions_new (
    id, kind, title, amount, currency, account_id, to_account_id, category_id,
    counterparty, payment_method, occurred_on, notes, gross_amount,
    recurring_id, recurring_due_on, created_at, updated_at)
SELECT id, kind, title, amount, currency, account_id, to_account_id, category_id,
       counterparty, payment_method, occurred_on, notes, gross_amount,
       recurring_id, recurring_due_on, created_at, updated_at
FROM transactions;

DROP TABLE transactions;
ALTER TABLE transactions_new RENAME TO transactions;

CREATE INDEX idx_transactions_date     ON transactions (occurred_on DESC, id DESC);
CREATE INDEX idx_transactions_account  ON transactions (account_id, occurred_on);
CREATE INDEX idx_transactions_target   ON transactions (to_account_id) WHERE to_account_id IS NOT NULL;
CREATE INDEX idx_transactions_category ON transactions (category_id, occurred_on);
CREATE UNIQUE INDEX idx_transactions_occurrence
    ON transactions (recurring_id, recurring_due_on) WHERE recurring_id IS NOT NULL;

CREATE TABLE transaction_splits (
    id             INTEGER PRIMARY KEY,
    transaction_id INTEGER NOT NULL REFERENCES transactions (id) ON DELETE CASCADE,
    category_id    INTEGER REFERENCES categories (id) ON DELETE SET NULL,
    amount         INTEGER NOT NULL CHECK (amount > 0),
    note           TEXT
);

CREATE INDEX idx_transaction_splits_transaction ON transaction_splits (transaction_id);

-- Every change to an account's balance: one row for the account an entry
-- belongs to, and one for the account a transfer or EMI goes to.
CREATE VIEW account_moves AS
SELECT t.id AS transaction_id, t.account_id, t.occurred_on,
       CASE WHEN t.kind IN ('income', 'refund', 'adjustment') THEN t.amount ELSE -t.amount END AS amount
FROM transactions t
UNION ALL
SELECT t.id, t.to_account_id, t.occurred_on,
       CASE t.kind WHEN 'emi' THEN t.amount - t.interest ELSE t.amount END
FROM transactions t
WHERE t.to_account_id IS NOT NULL;

CREATE VIEW account_balances AS
SELECT a.id AS account_id,
       a.opening_balance
       + ifnull((SELECT sum(m.amount) FROM account_moves m WHERE m.account_id = a.id), 0) AS balance
FROM accounts a;

-- Income and spending, one row per category they count against. A split
-- bill gives one row per part, a refund gives negative spending, and an EMI
-- gives its interest. Transfers and corrections are neither.
CREATE VIEW money_lines AS
SELECT t.id AS transaction_id, 'income' AS flow, t.occurred_on, t.currency,
       t.account_id, t.category_id, t.amount
FROM transactions t
WHERE t.kind = 'income'
UNION ALL
SELECT t.id, 'expense', t.occurred_on, t.currency, t.account_id, t.category_id, t.amount
FROM transactions t
WHERE t.kind = 'expense'
  AND NOT EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)
UNION ALL
SELECT t.id, 'expense', t.occurred_on, t.currency, t.account_id, s.category_id, s.amount
FROM transaction_splits s
JOIN transactions t ON t.id = s.transaction_id
WHERE t.kind = 'expense'
UNION ALL
SELECT t.id, 'expense', t.occurred_on, t.currency, t.account_id, t.category_id, -t.amount
FROM transactions t
WHERE t.kind = 'refund'
UNION ALL
SELECT t.id, 'expense', t.occurred_on, t.currency, t.account_id, t.category_id, t.interest
FROM transactions t
WHERE t.kind = 'emi' AND t.interest > 0;
