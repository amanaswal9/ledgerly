-- Ledgerly schema, version 2: receipts and budget templates.

-- A receipt or bill attached to a transaction. The file is copied into the
-- database, so it is encrypted and backed up with everything else and does
-- not depend on the original staying where it was.
CREATE TABLE attachments (
    id             INTEGER PRIMARY KEY,
    transaction_id INTEGER NOT NULL REFERENCES transactions (id) ON DELETE CASCADE,
    file_name      TEXT    NOT NULL CHECK (length(trim(file_name)) > 0),
    mime_type      TEXT    NOT NULL,
    size_bytes     INTEGER NOT NULL CHECK (size_bytes > 0),
    content        BLOB    NOT NULL,
    added_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_attachments_transaction ON attachments (transaction_id);

-- A named set of budget lines that can be applied again later, for example
-- a "Normal month" and a "Festival month".
CREATE TABLE budget_templates (
    id         INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Only repeating budgets can be part of a template. A custom budget has fixed
-- dates, which would make no sense when applied a second time.
CREATE TABLE budget_template_lines (
    id            INTEGER PRIMARY KEY,
    template_id   INTEGER NOT NULL REFERENCES budget_templates (id) ON DELETE CASCADE,
    name          TEXT    NOT NULL,
    period        TEXT    NOT NULL CHECK (period IN ('weekly', 'monthly')),
    currency      TEXT    NOT NULL CHECK (length(currency) = 3),
    category_id   INTEGER REFERENCES categories (id) ON DELETE CASCADE,
    amount        INTEGER NOT NULL CHECK (amount > 0),
    carry_forward INTEGER NOT NULL DEFAULT 0 CHECK (carry_forward IN (0, 1))
);

CREATE INDEX idx_budget_template_lines_template ON budget_template_lines (template_id);
