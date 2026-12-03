//! Income, expenses and transfers between accounts.

use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_fs::FilePath;

use super::recurring::{self, RuleInput};
use super::{accounts, categories, files, optional, positive, required};
use crate::domain::dates;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

/// Largest page the interface may ask for in one go.
const MAX_PAGE: i64 = 500;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransactionRow {
    id: i64,
    kind: String,
    title: String,
    amount: i64,
    currency: String,
    account_id: i64,
    account_name: String,
    to_account_id: Option<i64>,
    to_account_name: Option<String>,
    category_id: Option<i64>,
    category_name: Option<String>,
    counterparty: Option<String>,
    payment_method: Option<String>,
    occurred_on: String,
    notes: Option<String>,
    gross_amount: Option<i64>,
    recurring_id: Option<i64>,
    tags: Vec<String>,
    /// Number of receipts attached.
    attachment_count: i64,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransactionInput {
    pub id: Option<i64>,
    pub kind: String,
    pub title: String,
    pub amount: i64,
    pub account_id: i64,
    pub to_account_id: Option<i64>,
    pub category_id: Option<i64>,
    pub counterparty: Option<String>,
    pub payment_method: Option<String>,
    pub occurred_on: String,
    pub notes: Option<String>,
    pub gross_amount: Option<i64>,
    #[serde(default)]
    pub tags: Vec<String>,
    /// When set on a new entry, a recurring rule is created with this entry
    /// as its first occurrence.
    #[serde(default)]
    pub recurrence: Option<RecurrenceInput>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecurrenceInput {
    pub frequency: String,
    pub interval_count: u32,
    pub end_on: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TransactionFilter {
    pub from: Option<String>,
    pub to: Option<String>,
    pub kind: Option<String>,
    pub account_id: Option<i64>,
    pub category_id: Option<i64>,
    pub currency: Option<String>,
    pub search: Option<String>,
    /// One of `date_desc`, `date_asc`, `amount_desc`, `amount_asc`.
    pub sort: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransactionPage {
    rows: Vec<TransactionRow>,
    /// Number of rows matching the filter, ignoring paging.
    total: i64,
}

/// Builds the WHERE clause shared by listing, counting and exporting.
fn filter_sql(filter: &TransactionFilter) -> (String, Vec<Value>) {
    let mut clauses = Vec::new();
    let mut values = Vec::new();
    let mut push = |clause: &str, value: Value| {
        values.push(value);
        clauses.push(clause.replace('?', &format!("?{}", values.len())));
    };

    if let Some(from) = &filter.from {
        push("t.occurred_on >= ?", from.clone().into());
    }
    if let Some(to) = &filter.to {
        push("t.occurred_on <= ?", to.clone().into());
    }
    if let Some(kind) = &filter.kind {
        push("t.kind = ?", kind.clone().into());
    }
    if let Some(account_id) = filter.account_id {
        push(
            "(t.account_id = ? OR t.to_account_id = ?)",
            account_id.into(),
        );
    }
    if let Some(category_id) = filter.category_id {
        push("(t.category_id = ? OR c.parent_id = ?)", category_id.into());
    }
    if let Some(currency) = &filter.currency {
        push("t.currency = ?", currency.clone().into());
    }
    if let Some(search) = filter
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        // Escape LIKE wildcards so searching for "50%" means what it says.
        let escaped = search
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        push(
            "(t.title LIKE ? ESCAPE '\\' OR t.notes LIKE ? ESCAPE '\\' OR t.counterparty LIKE ? ESCAPE '\\')",
            format!("%{escaped}%").into(),
        );
    }

    let sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };
    (sql, values)
}

const SELECT_ROWS: &str = "
    SELECT t.id, t.kind, t.title, t.amount, t.currency, t.account_id, a.name,
           t.to_account_id, ta.name, t.category_id, c.name, t.counterparty,
           t.payment_method, t.occurred_on, t.notes, t.gross_amount, t.recurring_id,
           (SELECT group_concat(g.name, char(31))
            FROM transaction_tags tt JOIN tags g ON g.id = tt.tag_id
            WHERE tt.transaction_id = t.id),
           (SELECT count(*) FROM attachments x WHERE x.transaction_id = t.id)
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN accounts ta ON ta.id = t.to_account_id
    LEFT JOIN categories c ON c.id = t.category_id";

fn read_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<TransactionRow> {
    let tags: Option<String> = row.get(17)?;
    Ok(TransactionRow {
        id: row.get(0)?,
        kind: row.get(1)?,
        title: row.get(2)?,
        amount: row.get(3)?,
        currency: row.get(4)?,
        account_id: row.get(5)?,
        account_name: row.get(6)?,
        to_account_id: row.get(7)?,
        to_account_name: row.get(8)?,
        category_id: row.get(9)?,
        category_name: row.get(10)?,
        counterparty: row.get(11)?,
        payment_method: row.get(12)?,
        occurred_on: row.get(13)?,
        notes: row.get(14)?,
        gross_amount: row.get(15)?,
        recurring_id: row.get(16)?,
        // Tags are joined with the unit separator, which cannot appear in one.
        tags: tags
            .map(|joined| joined.split('\u{1f}').map(str::to_owned).collect())
            .unwrap_or_default(),
        attachment_count: row.get(18)?,
    })
}

pub fn list(conn: &Connection, filter: &TransactionFilter) -> AppResult<TransactionPage> {
    let (where_sql, values) = filter_sql(filter);

    let order = match filter.sort.as_deref() {
        Some("date_asc") => "t.occurred_on ASC, t.id ASC",
        Some("amount_desc") => "t.amount DESC, t.id DESC",
        Some("amount_asc") => "t.amount ASC, t.id ASC",
        _ => "t.occurred_on DESC, t.id DESC",
    };
    let limit = filter.limit.unwrap_or(100).clamp(1, MAX_PAGE);
    let offset = filter.offset.unwrap_or(0).max(0);

    let total = conn.query_row(
        &format!(
            "SELECT count(*) FROM transactions t
             LEFT JOIN categories c ON c.id = t.category_id {where_sql}"
        ),
        params_from_iter(values.iter()),
        |row| row.get(0),
    )?;

    let mut stmt = conn.prepare(&format!(
        "{SELECT_ROWS} {where_sql} ORDER BY {order} LIMIT {limit} OFFSET {offset}"
    ))?;
    let rows = stmt.query_map(params_from_iter(values.iter()), read_row)?;
    Ok(TransactionPage {
        rows: rows.collect::<Result<_, _>>()?,
        total,
    })
}

/// Checks an entry against the accounts and categories it refers to and
/// returns the currency it will be recorded in.
fn validate(conn: &Connection, input: &TransactionInput) -> AppResult<String> {
    required(&input.title, "The title")?;
    positive(input.amount, "The amount")?;
    if input.recurrence.is_some() && (input.id.is_some() || input.kind == "transfer") {
        return Err(AppError::invalid(
            "Only a new income or expense entry can be set to repeat. \
             Existing schedules are changed under Recurring Payments.",
        ));
    }
    dates::parse(&input.occurred_on)?;
    let currency = accounts::currency_of(conn, input.account_id)?;

    match input.kind.as_str() {
        "transfer" => {
            let target = input
                .to_account_id
                .ok_or_else(|| AppError::invalid("Choose the account the money is going to."))?;
            if target == input.account_id {
                return Err(AppError::invalid(
                    "Choose two different accounts for a transfer.",
                ));
            }
            // No exchange rates are kept, so a transfer cannot change currency.
            if accounts::currency_of(conn, target)? != currency {
                return Err(AppError::invalid(
                    "These accounts use different currencies. Ledgerly does not convert between \
                     currencies, so record an expense in one account and income in the other.",
                ));
            }
            if input.category_id.is_some() {
                return Err(AppError::invalid("Transfers do not have a category."));
            }
        }
        "income" | "expense" => {
            if input.to_account_id.is_some() {
                return Err(AppError::invalid(
                    "Only transfers have a destination account.",
                ));
            }
            if let Some(category_id) = input.category_id {
                if categories::kind_of(conn, category_id)? != input.kind {
                    return Err(AppError::invalid(format!(
                        "Pick {} category for this entry.",
                        if input.kind == "income" {
                            "an income"
                        } else {
                            "an expense"
                        }
                    )));
                }
            }
        }
        _ => {
            return Err(AppError::invalid(
                "An entry is income, an expense or a transfer.",
            ))
        }
    }

    if let Some(gross) = input.gross_amount {
        positive(gross, "The gross amount")?;
    }
    Ok(currency)
}

pub fn save(conn: &Connection, input: TransactionInput) -> AppResult<i64> {
    let currency = validate(conn, &input)?;
    let title = input.title.trim().to_owned();

    let id = match input.id {
        None => {
            conn.execute(
                "INSERT INTO transactions
                     (kind, title, amount, currency, account_id, to_account_id, category_id,
                      counterparty, payment_method, occurred_on, notes, gross_amount)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    input.kind,
                    title,
                    input.amount,
                    currency,
                    input.account_id,
                    input.to_account_id,
                    input.category_id,
                    optional(input.counterparty),
                    optional(input.payment_method),
                    input.occurred_on,
                    optional(input.notes),
                    input.gross_amount,
                ],
            )?;
            conn.last_insert_rowid()
        }
        Some(id) => {
            let changed = conn.execute(
                "UPDATE transactions
                 SET kind = ?1, title = ?2, amount = ?3, currency = ?4, account_id = ?5,
                     to_account_id = ?6, category_id = ?7, counterparty = ?8,
                     payment_method = ?9, occurred_on = ?10, notes = ?11, gross_amount = ?12,
                     updated_at = datetime('now')
                 WHERE id = ?13",
                params![
                    input.kind,
                    title,
                    input.amount,
                    currency,
                    input.account_id,
                    input.to_account_id,
                    input.category_id,
                    optional(input.counterparty),
                    optional(input.payment_method),
                    input.occurred_on,
                    optional(input.notes),
                    input.gross_amount,
                    id,
                ],
            )?;
            if changed == 0 {
                return Err(AppError::NotFound("That transaction"));
            }
            id
        }
    };

    replace_tags(conn, id, &input.tags)?;

    if let Some(recurrence) = input.recurrence {
        let rule_id = recurring::save(
            conn,
            RuleInput {
                id: None,
                kind: input.kind.clone(),
                title,
                amount: input.amount,
                account_id: input.account_id,
                category_id: input.category_id,
                frequency: recurrence.frequency,
                interval_count: recurrence.interval_count,
                start_on: input.occurred_on.clone(),
                end_on: recurrence.end_on,
            },
        )?;
        // Mark this entry as the first occurrence, so the rule does not offer
        // the same date again.
        conn.execute(
            "UPDATE transactions SET recurring_id = ?1, recurring_due_on = occurred_on
             WHERE id = ?2",
            params![rule_id, id],
        )?;
    }
    Ok(id)
}

fn replace_tags(conn: &Connection, transaction_id: i64, tags: &[String]) -> AppResult<()> {
    conn.execute(
        "DELETE FROM transaction_tags WHERE transaction_id = ?1",
        [transaction_id],
    )?;
    for tag in tags
        .iter()
        .map(|tag| tag.trim())
        .filter(|tag| !tag.is_empty())
    {
        conn.execute("INSERT OR IGNORE INTO tags (name) VALUES (?1)", [tag])?;
        conn.execute(
            "INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id)
             SELECT ?1, id FROM tags WHERE name = ?2",
            params![transaction_id, tag],
        )?;
    }
    // Drop tags nothing uses any more so the picker stays tidy.
    conn.execute(
        "DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM transaction_tags)",
        [],
    )?;
    Ok(())
}

/// Adds many entries at once. The caller runs this in a transaction, so one
/// bad row means nothing is imported.
pub fn import(conn: &Connection, rows: Vec<TransactionInput>) -> AppResult<usize> {
    let count = rows.len();
    for (index, mut row) in rows.into_iter().enumerate() {
        row.id = None;
        save(conn, row)
            .map_err(|error| AppError::invalid(format!("Row {}: {error}", index + 1)))?;
    }
    Ok(count)
}

fn id_list(ids: &[i64]) -> String {
    // Safe to inline: these are integers, not text from the user.
    ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",")
}

pub fn delete(conn: &Connection, ids: &[i64]) -> AppResult<usize> {
    Ok(conn.execute(
        &format!("DELETE FROM transactions WHERE id IN ({})", id_list(ids)),
        [],
    )?)
}

/// Moves several income or expense entries to one category.
pub fn set_category(conn: &Connection, ids: &[i64], category_id: Option<i64>) -> AppResult<usize> {
    let kind = match category_id {
        Some(id) => categories::kind_of(conn, id)?,
        None => String::new(),
    };
    Ok(conn.execute(
        &format!(
            "UPDATE transactions SET category_id = ?1, updated_at = datetime('now')
             WHERE id IN ({}) AND (?1 IS NULL OR kind = ?2)",
            id_list(ids)
        ),
        params![category_id, kind],
    )?)
}

/// Turns every matching entry into CSV, with the row count. Amounts are written in minor
/// units alongside the currency so nothing is lost to rounding.
pub fn export_csv(conn: &Connection, filter: &TransactionFilter) -> AppResult<(Vec<u8>, usize)> {
    let (where_sql, values) = filter_sql(filter);
    let mut stmt = conn.prepare(&format!(
        "{SELECT_ROWS} {where_sql} ORDER BY t.occurred_on, t.id"
    ))?;
    let rows = stmt.query_map(params_from_iter(values.iter()), read_row)?;

    let mut writer = csv::Writer::from_writer(Vec::new());
    writer
        .write_record([
            "date",
            "type",
            "title",
            "amount_minor_units",
            "currency",
            "account",
            "to_account",
            "category",
            "counterparty",
            "payment_method",
            "tags",
            "notes",
        ])
        .map_err(csv_error)?;

    let mut count = 0;
    for row in rows {
        let row = row?;
        writer
            .write_record([
                row.occurred_on,
                row.kind,
                row.title,
                row.amount.to_string(),
                row.currency,
                row.account_name,
                row.to_account_name.unwrap_or_default(),
                row.category_name.unwrap_or_default(),
                row.counterparty.unwrap_or_default(),
                row.payment_method.unwrap_or_default(),
                row.tags.join(";"),
                row.notes.unwrap_or_default(),
            ])
            .map_err(csv_error)?;
        count += 1;
    }
    let bytes = writer
        .into_inner()
        .map_err(|error| AppError::Io(error.into_error()))?;
    Ok((bytes, count))
}

fn csv_error(error: csv::Error) -> AppError {
    AppError::invalid(format!("The CSV file could not be written: {error}"))
}

#[tauri::command]
pub fn transactions_list(
    state: State<'_, AppState>,
    filter: TransactionFilter,
) -> AppResult<TransactionPage> {
    state.read(|conn| list(conn, &filter))
}

#[tauri::command]
pub fn transaction_save(state: State<'_, AppState>, input: TransactionInput) -> AppResult<i64> {
    state.write(|tx| save(tx, input))
}

#[tauri::command]
pub fn transactions_import(
    state: State<'_, AppState>,
    rows: Vec<TransactionInput>,
) -> AppResult<usize> {
    state.write(|tx| import(tx, rows))
}

#[tauri::command]
pub fn transactions_delete(state: State<'_, AppState>, ids: Vec<i64>) -> AppResult<usize> {
    state.write(|tx| delete(tx, &ids))
}

#[tauri::command]
pub fn transactions_set_category(
    state: State<'_, AppState>,
    ids: Vec<i64>,
    category_id: Option<i64>,
) -> AppResult<usize> {
    state.write(|tx| set_category(tx, &ids, category_id))
}

#[tauri::command(async)]
pub fn transactions_export_csv(
    app: AppHandle,
    state: State<'_, AppState>,
    filter: TransactionFilter,
    path: FilePath,
) -> AppResult<usize> {
    let (bytes, count) = state.read(|conn| export_csv(conn, &filter))?;
    files::write(&app, &path, &bytes)?;
    Ok(count)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::db::test_connection;
    use crate::services::accounts::tests::account;
    use crate::services::categories::tests::category;

    /// A minimal entry. Shared with other test modules.
    pub(crate) fn entry(kind: &str, amount: i64, account_id: i64, date: &str) -> TransactionInput {
        TransactionInput {
            id: None,
            kind: kind.into(),
            title: format!("{kind} entry"),
            amount,
            account_id,
            to_account_id: None,
            category_id: None,
            counterparty: None,
            payment_method: None,
            occurred_on: date.into(),
            notes: None,
            gross_amount: None,
            tags: Vec::new(),
            recurrence: None,
        }
    }

    fn balance(conn: &Connection, account_id: i64) -> i64 {
        conn.query_row(
            "SELECT balance FROM account_balances WHERE account_id = ?1",
            [account_id],
            |row| row.get(0),
        )
        .unwrap()
    }

    #[test]
    fn income_and_expenses_move_the_balance() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 100_000);
        save(&conn, entry("income", 50_000, bank, "2026-03-01")).unwrap();
        save(&conn, entry("expense", 12_550, bank, "2026-03-02")).unwrap();
        assert_eq!(balance(&conn, bank), 137_450);
    }

    #[test]
    fn a_transfer_moves_money_without_creating_any() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 100_000);
        let wallet = account(&conn, "Wallet", "INR", 0);

        let mut transfer = entry("transfer", 30_000, bank, "2026-03-05");
        transfer.to_account_id = Some(wallet);
        save(&conn, transfer).unwrap();

        assert_eq!(balance(&conn, bank), 70_000);
        assert_eq!(balance(&conn, wallet), 30_000);

        // Transfers are neither income nor spending.
        let counted: i64 = conn
            .query_row(
                "SELECT count(*) FROM transactions WHERE kind <> 'transfer'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(counted, 0);
    }

    #[test]
    fn transfers_between_currencies_are_refused() {
        let conn = test_connection();
        let rupees = account(&conn, "Bank", "INR", 0);
        let dollars = account(&conn, "Travel card", "USD", 0);

        let mut transfer = entry("transfer", 1_000, rupees, "2026-03-05");
        transfer.to_account_id = Some(dollars);
        let error = save(&conn, transfer).unwrap_err();
        assert!(error.to_string().contains("does not convert"));
    }

    #[test]
    fn the_currency_always_comes_from_the_account() {
        let conn = test_connection();
        let card = account(&conn, "Travel card", "USD", 0);
        let id = save(&conn, entry("expense", 999, card, "2026-03-05")).unwrap();
        let currency: String = conn
            .query_row(
                "SELECT currency FROM transactions WHERE id = ?1",
                [id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(currency, "USD");
    }

    #[test]
    fn category_type_must_match_the_entry() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let mut wrong = entry("expense", 500, bank, "2026-03-05");
        wrong.category_id = Some(category(&conn, "Salary"));
        assert!(save(&conn, wrong).is_err());
    }

    #[test]
    fn zero_and_negative_amounts_are_refused() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        assert!(save(&conn, entry("expense", 0, bank, "2026-03-05")).is_err());
        assert!(save(&conn, entry("expense", -5, bank, "2026-03-05")).is_err());
    }

    #[test]
    fn editing_replaces_the_entry_instead_of_adding_one() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let id = save(&conn, entry("expense", 500, bank, "2026-03-05")).unwrap();

        let mut edited = entry("expense", 800, bank, "2026-03-06");
        edited.id = Some(id);
        edited.tags = vec!["office".into(), "lunch".into()];
        save(&conn, edited).unwrap();

        let page = list(&conn, &TransactionFilter::default()).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.rows[0].amount, 800);
        assert_eq!(page.rows[0].tags.len(), 2);
        assert_eq!(balance(&conn, bank), -800);
    }

    #[test]
    fn filters_narrow_the_list() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let mut coffee = entry("expense", 250, bank, "2026-03-05");
        coffee.title = "Coffee 100%".into();
        save(&conn, coffee).unwrap();
        save(&conn, entry("income", 9_000, bank, "2026-04-01")).unwrap();

        let march = TransactionFilter {
            from: Some("2026-03-01".into()),
            to: Some("2026-03-31".into()),
            ..Default::default()
        };
        assert_eq!(list(&conn, &march).unwrap().total, 1);

        let literal_percent = TransactionFilter {
            search: Some("100%".into()),
            ..Default::default()
        };
        assert_eq!(list(&conn, &literal_percent).unwrap().total, 1);

        let wildcard_only = TransactionFilter {
            search: Some("%".into()),
            ..Default::default()
        };
        assert_eq!(list(&conn, &wildcard_only).unwrap().total, 1);
    }

    #[test]
    fn a_repeating_entry_creates_its_rule_and_is_not_offered_again() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let mut rent = entry("expense", 2_500_000, bank, "2026-01-05");
        rent.recurrence = Some(RecurrenceInput {
            frequency: "monthly".into(),
            interval_count: 1,
            end_on: None,
        });
        save(&conn, rent).unwrap();

        let due = recurring::upcoming(&conn, dates::parse("2026-03-31").unwrap()).unwrap();
        let dates: Vec<&str> = due.iter().map(|occurrence| occurrence.due_on()).collect();
        assert_eq!(dates, ["2026-02-05", "2026-03-05"]);
        assert_eq!(list(&conn, &TransactionFilter::default()).unwrap().total, 1);
    }

    #[test]
    fn transfers_and_existing_entries_cannot_be_set_to_repeat() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let wallet = account(&conn, "Wallet", "INR", 0);
        let repeat = Some(RecurrenceInput {
            frequency: "weekly".into(),
            interval_count: 1,
            end_on: None,
        });

        let mut transfer = entry("transfer", 100, bank, "2026-01-05");
        transfer.to_account_id = Some(wallet);
        transfer.recurrence = repeat.clone();
        assert!(save(&conn, transfer).is_err());

        let id = save(&conn, entry("expense", 100, bank, "2026-01-05")).unwrap();
        let mut edited = entry("expense", 100, bank, "2026-01-05");
        edited.id = Some(id);
        edited.recurrence = repeat;
        assert!(save(&conn, edited).is_err());
    }

    #[test]
    fn a_failed_import_adds_nothing() {
        let mut conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let rows = vec![
            entry("expense", 100, bank, "2026-03-01"),
            entry("expense", 100, bank, "not a date"),
        ];

        let tx = conn.transaction().unwrap();
        let error = import(&tx, rows).unwrap_err();
        drop(tx);

        assert!(error.to_string().starts_with("Row 2"));
        assert_eq!(list(&conn, &TransactionFilter::default()).unwrap().total, 0);
    }

    #[test]
    fn export_writes_one_line_per_entry() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        save(&conn, entry("expense", 12_345, bank, "2026-03-01")).unwrap();

        let (bytes, count) = export_csv(&conn, &TransactionFilter::default()).unwrap();
        assert_eq!(count, 1);

        let text = String::from_utf8(bytes).unwrap();
        assert!(text
            .lines()
            .nth(1)
            .unwrap()
            .starts_with("2026-03-01,expense,expense entry,12345,INR,Bank"));
    }
}
