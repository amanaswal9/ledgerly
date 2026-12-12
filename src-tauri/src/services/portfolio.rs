//! Portfolio-wide views of the investments: value over time, and moving
//! trades in and out as CSV.

use std::str::FromStr;

use chrono::Months;
use rusqlite::{params, Connection, OptionalExtension};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_fs::FilePath;

use super::files;
use super::investments::{self, AssetInput, TradeInput};
use super::spreadsheet::safe_text;
use crate::domain::holdings::{self, Side, Trade};
use crate::domain::{currency, dates};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioPoint {
    /// `YYYY-MM`.
    pub month: String,
    /// Cost of what was held at the end of the month.
    pub invested: i64,
    /// Value at the end of the month, using the latest price entered on or
    /// before that day. Holdings never priced are counted at cost.
    pub value: i64,
}

/// One line of an imported trades file.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TradeImportRow {
    pub asset_name: String,
    pub kind: String,
    pub symbol: Option<String>,
    pub currency: String,
    pub side: String,
    pub quantity: String,
    pub unit_price: String,
    pub fees: i64,
    pub traded_on: String,
    pub notes: Option<String>,
}

/// An asset's dated trades and prices, loaded once and reused per month.
struct AssetHistory {
    trades: Vec<(String, Trade)>,
    prices: Vec<(String, Decimal)>,
}

fn decimal(text: &str) -> AppResult<Decimal> {
    Decimal::from_str(text).map_err(|_| AppError::Corrupt)
}

fn load_history(conn: &Connection, asset_id: i64) -> AppResult<AssetHistory> {
    let mut trades = Vec::new();
    let mut stmt = conn.prepare(
        "SELECT traded_on, side, quantity, unit_price, fees FROM asset_trades
         WHERE asset_id = ?1 ORDER BY traded_on, id",
    )?;
    let rows = stmt.query_map([asset_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, i64>(4)?,
        ))
    })?;
    for row in rows {
        let (traded_on, side, quantity, unit_price, fees) = row?;
        trades.push((
            traded_on,
            Trade {
                side: if side == "buy" { Side::Buy } else { Side::Sell },
                quantity: decimal(&quantity)?,
                unit_price: decimal(&unit_price)?,
                fees,
            },
        ));
    }

    let mut prices = Vec::new();
    let mut stmt = conn.prepare(
        "SELECT valued_on, unit_price FROM asset_valuations WHERE asset_id = ?1 ORDER BY valued_on",
    )?;
    let rows = stmt.query_map([asset_id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    for row in rows {
        let (valued_on, unit_price) = row?;
        prices.push((valued_on, decimal(&unit_price)?));
    }

    Ok(AssetHistory { trades, prices })
}

/// Cost and value of every holding in one currency at the end of each of the
/// last `months` months.
pub fn history(
    conn: &Connection,
    currency_code: &str,
    months: u32,
) -> AppResult<Vec<PortfolioPoint>> {
    let minor_units = currency::minor_units(currency_code)?;

    let asset_ids: Vec<i64> = conn
        .prepare("SELECT id FROM assets WHERE currency = ?1 AND archived = 0")?
        .query_map([currency_code], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let histories: Vec<AssetHistory> = asset_ids
        .into_iter()
        .map(|id| load_history(conn, id))
        .collect::<AppResult<_>>()?;

    let (this_month, _) = dates::month_bounds(dates::today());
    let mut points = Vec::new();
    for back in (0..months.clamp(1, 120)).rev() {
        let (_, month_end) = dates::month_bounds(this_month - Months::new(back));
        let end = dates::format(month_end);

        let mut invested = 0;
        let mut value = 0;
        for asset in &histories {
            // ISO dates compare correctly as plain strings.
            let held: Vec<Trade> = asset
                .trades
                .iter()
                .filter(|(date, _)| *date <= end)
                .map(|(_, trade)| trade.clone())
                .collect();
            let position = holdings::replay(&held, minor_units)?;
            let price = asset.prices.iter().rev().find(|(date, _)| *date <= end);

            invested += position.cost;
            value += match price {
                Some((_, unit_price)) => position.market_value(*unit_price, minor_units)?,
                None => position.cost,
            };
        }
        points.push(PortfolioPoint {
            month: end[..7].to_owned(),
            invested,
            value,
        });
    }
    Ok(points)
}

/// Turns every trade of every asset into CSV, with the row count. The columns match what
/// the import expects, so a file exported here can be imported elsewhere.
pub fn export_csv(conn: &Connection) -> AppResult<(Vec<u8>, usize)> {
    let mut stmt = conn.prepare(
        "SELECT a.name, a.kind, ifnull(a.symbol, ''), a.currency, t.traded_on, t.side,
                t.quantity, t.unit_price, t.fees, ifnull(t.notes, '')
         FROM asset_trades t
         JOIN assets a ON a.id = t.asset_id
         ORDER BY a.name COLLATE NOCASE, t.traded_on, t.id",
    )?;
    let mut rows = stmt.query([])?;

    let mut writer = csv::Writer::from_writer(Vec::new());
    writer
        .write_record([
            "asset",
            "type",
            "symbol",
            "currency",
            "date",
            "side",
            "quantity",
            "unit_price",
            "fees_minor_units",
            "notes",
        ])
        .map_err(csv_error)?;

    let mut count = 0;
    while let Some(row) = rows.next()? {
        let fees: i64 = row.get(8)?;
        let record: [String; 10] = [
            safe_text(row.get(0)?),
            row.get(1)?,
            safe_text(row.get(2)?),
            row.get(3)?,
            row.get(4)?,
            row.get(5)?,
            row.get(6)?,
            row.get(7)?,
            fees.to_string(),
            safe_text(row.get(9)?),
        ];
        writer.write_record(&record).map_err(csv_error)?;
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

/// Finds an asset by name and currency, or creates it.
fn find_or_create_asset(conn: &Connection, row: &TradeImportRow) -> AppResult<i64> {
    let existing: Option<i64> = conn
        .query_row(
            "SELECT id FROM assets WHERE lower(name) = lower(?1) AND currency = ?2",
            params![row.asset_name.trim(), row.currency],
            |found| found.get(0),
        )
        .optional()?;
    match existing {
        Some(id) => Ok(id),
        None => investments::save_asset(
            conn,
            AssetInput {
                id: None,
                name: row.asset_name.clone(),
                kind: row.kind.clone(),
                symbol: row.symbol.clone(),
                currency: row.currency.clone(),
                account_id: None,
                notes: None,
            },
        ),
    }
}

/// Imports trades, creating assets that do not exist yet. The caller runs
/// this in a transaction, so one bad row means nothing is imported.
pub fn import(conn: &Connection, rows: Vec<TradeImportRow>) -> AppResult<usize> {
    let count = rows.len();

    // Insert in date order so a sale is never checked before its purchase.
    let mut ordered: Vec<(usize, TradeImportRow)> = rows.into_iter().enumerate().collect();
    ordered.sort_by(|a, b| a.1.traded_on.cmp(&b.1.traded_on).then(a.0.cmp(&b.0)));

    for (index, row) in ordered {
        let label = |error: AppError| AppError::invalid(format!("Row {}: {error}", index + 1));
        let asset_id = find_or_create_asset(conn, &row).map_err(label)?;
        investments::save_trade(
            conn,
            TradeInput {
                asset_id,
                side: row.side,
                quantity: row.quantity,
                unit_price: row.unit_price,
                fees: row.fees,
                traded_on: row.traded_on,
                notes: row.notes,
            },
        )
        .map_err(label)?;
    }
    Ok(count)
}

#[tauri::command]
pub fn portfolio_history(
    state: State<'_, AppState>,
    currency: String,
    months: u32,
) -> AppResult<Vec<PortfolioPoint>> {
    state.read(|conn| history(conn, &currency, months))
}

#[tauri::command(async)]
pub fn asset_trades_export_csv(
    app: AppHandle,
    state: State<'_, AppState>,
    path: FilePath,
) -> AppResult<usize> {
    let (bytes, count) = state.read(export_csv)?;
    files::write(&app, &path, &bytes)?;
    Ok(count)
}

#[tauri::command]
pub fn asset_trades_import(
    state: State<'_, AppState>,
    rows: Vec<TradeImportRow>,
) -> AppResult<usize> {
    state.write(|tx| import(tx, rows))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;

    fn row(asset: &str, side: &str, quantity: &str, price: &str, date: &str) -> TradeImportRow {
        TradeImportRow {
            asset_name: asset.into(),
            kind: "stock".into(),
            symbol: None,
            currency: "INR".into(),
            side: side.into(),
            quantity: quantity.into(),
            unit_price: price.into(),
            fees: 0,
            traded_on: date.into(),
            notes: None,
        }
    }

    #[test]
    fn import_creates_assets_once_and_orders_trades_by_date() {
        let conn = test_connection();
        // The sale comes first in the file but later in time.
        let rows = vec![
            row("Acme", "sell", "4", "120", "2026-02-01"),
            row("Acme", "buy", "10", "100", "2026-01-01"),
            row("acme", "buy", "5", "110", "2026-03-01"),
        ];
        assert_eq!(import(&conn, rows).unwrap(), 3);

        let holdings = investments::list(&conn, false).unwrap();
        assert_eq!(holdings.len(), 1);
        assert_eq!(holdings[0].net_worth_value(), 115_000);
    }

    #[test]
    fn a_bad_row_is_named_and_nothing_is_kept() {
        let mut conn = test_connection();
        let rows = vec![
            row("Acme", "buy", "10", "100", "2026-01-01"),
            row("Acme", "sell", "11", "100", "2026-01-02"),
        ];

        let tx = conn.transaction().unwrap();
        let error = import(&tx, rows).unwrap_err();
        drop(tx);

        assert!(error.to_string().starts_with("Row 2"));
        assert!(investments::list(&conn, false).unwrap().is_empty());
    }

    #[test]
    fn export_can_be_read_back() {
        let conn = test_connection();
        import(
            &conn,
            vec![row("Acme", "buy", "2.5", "100.10", "2026-01-01")],
        )
        .unwrap();

        let (bytes, count) = export_csv(&conn).unwrap();
        assert_eq!(count, 1);

        let text = String::from_utf8(bytes).unwrap();
        assert_eq!(
            text.lines().nth(1).unwrap(),
            "Acme,stock,,INR,2026-01-01,buy,2.5,100.1,0,"
        );
    }

    #[test]
    fn history_uses_the_price_known_at_each_month_end() {
        let conn = test_connection();
        let today = dates::today();
        let (this_month, _) = dates::month_bounds(today);
        let two_months_ago = dates::format(this_month - Months::new(2));
        let last_month = dates::format(this_month - Months::new(1));

        import(
            &conn,
            vec![row("Acme", "buy", "10", "100", &two_months_ago)],
        )
        .unwrap();
        let asset_id = investments::list(&conn, false).unwrap()[0].id();
        investments::save_valuation(&conn, asset_id, "130", &last_month).unwrap();

        let points = history(&conn, "INR", 4).unwrap();
        let values: Vec<(i64, i64)> = points.iter().map(|p| (p.invested, p.value)).collect();
        // Nothing held, then held at cost, then at the entered price twice.
        assert_eq!(
            values,
            [
                (0, 0),
                (100_000, 100_000),
                (100_000, 130_000),
                (100_000, 130_000)
            ]
        );
    }
}
