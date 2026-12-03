//! The investment portfolio: assets, trades and hand-entered valuations.
//!
//! There are no price feeds. A holding is worth whatever the user last said
//! it was worth, and every valuation is kept so history can be charted.

use std::str::FromStr;

use rusqlite::{params, Connection, OptionalExtension};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use tauri::State;

use super::{optional, required};
use crate::domain::holdings::{self, Position, Side, Trade};
use crate::domain::{currency, dates};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

const KINDS: &[&str] = &[
    "stock",
    "mutual_fund",
    "etf",
    "bond",
    "fixed_deposit",
    "gold",
    "crypto",
    "custom",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Holding {
    id: i64,
    name: String,
    kind: String,
    symbol: Option<String>,
    currency: String,
    account_id: Option<i64>,
    notes: Option<String>,
    archived: bool,
    /// Units held, as decimal text.
    quantity: String,
    /// What the units still held cost, fees included.
    invested: i64,
    average_cost: Option<String>,
    last_price: Option<String>,
    last_valued_on: Option<String>,
    /// `None` until the user enters a price.
    market_value: Option<i64>,
    unrealised_gain: Option<i64>,
    realised_gain: i64,
}

impl Holding {
    pub fn id(&self) -> i64 {
        self.id
    }

    pub fn currency(&self) -> &str {
        &self.currency
    }

    /// The figure used for net worth: the last entered value, or what the
    /// holding cost when no price has been entered yet.
    pub fn net_worth_value(&self) -> i64 {
        self.market_value.unwrap_or(self.invested)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetInput {
    pub id: Option<i64>,
    pub name: String,
    pub kind: String,
    pub symbol: Option<String>,
    pub currency: String,
    pub account_id: Option<i64>,
    pub notes: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TradeRow {
    id: i64,
    side: String,
    quantity: String,
    unit_price: String,
    fees: i64,
    traded_on: String,
    notes: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TradeInput {
    pub asset_id: i64,
    pub side: String,
    pub quantity: String,
    pub unit_price: String,
    pub fees: i64,
    pub traded_on: String,
    pub notes: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Valuation {
    unit_price: String,
    valued_on: String,
}

/// Loads an asset's trades in the order they happened.
fn trades_of(conn: &Connection, asset_id: i64) -> AppResult<Vec<Trade>> {
    let mut stmt = conn.prepare(
        "SELECT side, quantity, unit_price, fees FROM asset_trades
         WHERE asset_id = ?1 ORDER BY traded_on, id",
    )?;
    let rows = stmt.query_map([asset_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get(3)?,
        ))
    })?;

    let mut trades = Vec::new();
    for row in rows {
        let (side, quantity, unit_price, fees) = row?;
        trades.push(Trade {
            side: if side == "buy" { Side::Buy } else { Side::Sell },
            quantity: Decimal::from_str(&quantity).map_err(|_| AppError::Corrupt)?,
            unit_price: Decimal::from_str(&unit_price).map_err(|_| AppError::Corrupt)?,
            fees,
        });
    }
    Ok(trades)
}

fn position_of(conn: &Connection, asset_id: i64, currency_code: &str) -> AppResult<Position> {
    holdings::replay(
        &trades_of(conn, asset_id)?,
        currency::minor_units(currency_code)?,
    )
}

pub fn list(conn: &Connection, include_archived: bool) -> AppResult<Vec<Holding>> {
    let mut stmt = conn.prepare(
        "SELECT s.id, s.name, s.kind, s.symbol, s.currency, s.account_id, s.notes, s.archived,
                v.unit_price, v.valued_on
         FROM assets s
         LEFT JOIN asset_valuations v ON v.id = (
             SELECT id FROM asset_valuations
             WHERE asset_id = s.id ORDER BY valued_on DESC LIMIT 1)
         WHERE s.archived = 0 OR ?1
         ORDER BY s.currency, s.name COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([include_archived], |row| {
        Ok(Holding {
            id: row.get(0)?,
            name: row.get(1)?,
            kind: row.get(2)?,
            symbol: row.get(3)?,
            currency: row.get(4)?,
            account_id: row.get(5)?,
            notes: row.get(6)?,
            archived: row.get(7)?,
            last_price: row.get(8)?,
            last_valued_on: row.get(9)?,
            quantity: String::new(),
            invested: 0,
            average_cost: None,
            market_value: None,
            unrealised_gain: None,
            realised_gain: 0,
        })
    })?;

    let mut result = Vec::new();
    for row in rows {
        let mut holding = row?;
        let minor_units = currency::minor_units(&holding.currency)?;
        let position = position_of(conn, holding.id, &holding.currency)?;

        holding.quantity = position.quantity.to_string();
        holding.invested = position.cost;
        holding.realised_gain = position.realised_gain;
        holding.average_cost = position
            .average_cost(minor_units)
            .map(|cost| cost.normalize().to_string());

        if let Some(price) = &holding.last_price {
            let price = Decimal::from_str(price).map_err(|_| AppError::Corrupt)?;
            let value = position.market_value(price, minor_units)?;
            holding.market_value = Some(value);
            holding.unrealised_gain = Some(value - position.cost);
        }
        result.push(holding);
    }
    Ok(result)
}

pub fn save_asset(conn: &Connection, input: AssetInput) -> AppResult<i64> {
    let name = required(&input.name, "The asset name")?;
    if !KINDS.contains(&input.kind.as_str()) {
        return Err(AppError::invalid("Choose an asset type from the list."));
    }
    currency::ensure_known(&input.currency)?;

    match input.id {
        None => {
            conn.execute(
                "INSERT INTO assets (name, kind, symbol, currency, account_id, notes)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    name,
                    input.kind,
                    optional(input.symbol),
                    input.currency,
                    input.account_id,
                    optional(input.notes),
                ],
            )?;
            Ok(conn.last_insert_rowid())
        }
        Some(id) => {
            let existing: String = conn
                .query_row("SELECT currency FROM assets WHERE id = ?1", [id], |row| {
                    row.get(0)
                })
                .optional()?
                .ok_or(AppError::NotFound("That asset"))?;
            if existing != input.currency && !trades_of(conn, id)?.is_empty() {
                return Err(AppError::invalid(
                    "This asset already has trades, so its currency cannot be changed.",
                ));
            }
            conn.execute(
                "UPDATE assets SET name = ?1, kind = ?2, symbol = ?3, currency = ?4,
                                   account_id = ?5, notes = ?6
                 WHERE id = ?7",
                params![
                    name,
                    input.kind,
                    optional(input.symbol),
                    input.currency,
                    input.account_id,
                    optional(input.notes),
                    id,
                ],
            )?;
            Ok(id)
        }
    }
}

fn currency_of(conn: &Connection, asset_id: i64) -> AppResult<String> {
    conn.query_row(
        "SELECT currency FROM assets WHERE id = ?1",
        [asset_id],
        |row| row.get(0),
    )
    .optional()?
    .ok_or(AppError::NotFound("That asset"))
}

/// Records a purchase or sale. The whole history is replayed afterwards, so a
/// back-dated sale that would take the holding below zero is rejected too.
pub fn save_trade(conn: &Connection, input: TradeInput) -> AppResult<i64> {
    if input.side != "buy" && input.side != "sell" {
        return Err(AppError::invalid("A trade is a purchase or a sale."));
    }
    let quantity = holdings::parse_positive(&input.quantity, "The quantity")?;
    let unit_price = holdings::parse_positive(&input.unit_price, "The unit price")?;
    if input.fees < 0 {
        return Err(AppError::invalid("Fees cannot be negative."));
    }
    dates::parse(&input.traded_on)?;
    let currency_code = currency_of(conn, input.asset_id)?;

    conn.execute(
        "INSERT INTO asset_trades (asset_id, side, quantity, unit_price, fees, traded_on, notes)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            input.asset_id,
            input.side,
            quantity.to_string(),
            unit_price.to_string(),
            input.fees,
            input.traded_on,
            optional(input.notes),
        ],
    )?;
    let id = conn.last_insert_rowid();

    position_of(conn, input.asset_id, &currency_code)?;
    Ok(id)
}

/// Removes a trade, unless doing so would leave a later sale uncovered.
pub fn delete_trade(conn: &Connection, trade_id: i64) -> AppResult<()> {
    let asset_id: i64 = conn
        .query_row(
            "SELECT asset_id FROM asset_trades WHERE id = ?1",
            [trade_id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or(AppError::NotFound("That trade"))?;
    conn.execute("DELETE FROM asset_trades WHERE id = ?1", [trade_id])?;
    position_of(conn, asset_id, &currency_of(conn, asset_id)?)?;
    Ok(())
}

pub fn trades(conn: &Connection, asset_id: i64) -> AppResult<Vec<TradeRow>> {
    let mut stmt = conn.prepare(
        "SELECT id, side, quantity, unit_price, fees, traded_on, notes FROM asset_trades
         WHERE asset_id = ?1 ORDER BY traded_on DESC, id DESC",
    )?;
    let rows = stmt.query_map([asset_id], |row| {
        Ok(TradeRow {
            id: row.get(0)?,
            side: row.get(1)?,
            quantity: row.get(2)?,
            unit_price: row.get(3)?,
            fees: row.get(4)?,
            traded_on: row.get(5)?,
            notes: row.get(6)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Stores the price for a day. Entering the same day again corrects it.
pub fn save_valuation(
    conn: &Connection,
    asset_id: i64,
    unit_price: &str,
    valued_on: &str,
) -> AppResult<()> {
    let price = holdings::parse_positive(unit_price, "The price")?;
    dates::parse(valued_on)?;
    currency_of(conn, asset_id)?;
    conn.execute(
        "INSERT INTO asset_valuations (asset_id, unit_price, valued_on) VALUES (?1, ?2, ?3)
         ON CONFLICT (asset_id, valued_on) DO UPDATE SET unit_price = excluded.unit_price",
        params![asset_id, price.to_string(), valued_on],
    )?;
    Ok(())
}

pub fn valuations(conn: &Connection, asset_id: i64) -> AppResult<Vec<Valuation>> {
    let mut stmt = conn.prepare(
        "SELECT unit_price, valued_on FROM asset_valuations WHERE asset_id = ?1 ORDER BY valued_on",
    )?;
    let rows = stmt.query_map([asset_id], |row| {
        Ok(Valuation {
            unit_price: row.get(0)?,
            valued_on: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[tauri::command]
pub fn assets_list(state: State<'_, AppState>, include_archived: bool) -> AppResult<Vec<Holding>> {
    state.read(|conn| list(conn, include_archived))
}

#[tauri::command]
pub fn asset_save(state: State<'_, AppState>, input: AssetInput) -> AppResult<i64> {
    state.write(|tx| save_asset(tx, input))
}

#[tauri::command]
pub fn asset_set_archived(state: State<'_, AppState>, id: i64, archived: bool) -> AppResult<()> {
    state.write(|tx| {
        tx.execute(
            "UPDATE assets SET archived = ?1 WHERE id = ?2",
            params![archived, id],
        )?;
        Ok(())
    })
}

#[tauri::command]
pub fn asset_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state.write(|tx| {
        Ok(tx
            .execute("DELETE FROM assets WHERE id = ?1", [id])
            .map(|_| ())?)
    })
}

#[tauri::command]
pub fn asset_trades(state: State<'_, AppState>, asset_id: i64) -> AppResult<Vec<TradeRow>> {
    state.read(|conn| trades(conn, asset_id))
}

#[tauri::command]
pub fn asset_trade_save(state: State<'_, AppState>, input: TradeInput) -> AppResult<i64> {
    state.write(|tx| save_trade(tx, input))
}

#[tauri::command]
pub fn asset_trade_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state.write(|tx| delete_trade(tx, id))
}

#[tauri::command]
pub fn asset_valuations(state: State<'_, AppState>, asset_id: i64) -> AppResult<Vec<Valuation>> {
    state.read(|conn| valuations(conn, asset_id))
}

#[tauri::command]
pub fn asset_valuation_save(
    state: State<'_, AppState>,
    asset_id: i64,
    unit_price: String,
    valued_on: String,
) -> AppResult<()> {
    state.write(|tx| save_valuation(tx, asset_id, &unit_price, &valued_on))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;

    fn asset(conn: &Connection) -> i64 {
        save_asset(
            conn,
            AssetInput {
                id: None,
                name: "Index fund".into(),
                kind: "mutual_fund".into(),
                symbol: None,
                currency: "INR".into(),
                account_id: None,
                notes: None,
            },
        )
        .unwrap()
    }

    fn trade(asset_id: i64, side: &str, quantity: &str, price: &str, date: &str) -> TradeInput {
        TradeInput {
            asset_id,
            side: side.into(),
            quantity: quantity.into(),
            unit_price: price.into(),
            fees: 0,
            traded_on: date.into(),
            notes: None,
        }
    }

    #[test]
    fn a_holding_reports_cost_value_and_gains() {
        let conn = test_connection();
        let id = asset(&conn);
        save_trade(&conn, trade(id, "buy", "100", "50", "2026-01-10")).unwrap();
        save_trade(&conn, trade(id, "sell", "40", "60", "2026-02-10")).unwrap();
        save_valuation(&conn, id, "55", "2026-02-01").unwrap();
        save_valuation(&conn, id, "65.5", "2026-03-01").unwrap();

        let holding = &list(&conn, false).unwrap()[0];
        assert_eq!(holding.quantity, "60");
        assert_eq!(holding.invested, 300_000);
        assert_eq!(holding.realised_gain, 40_000);
        assert_eq!(holding.last_price.as_deref(), Some("65.5"));
        assert_eq!(holding.market_value, Some(393_000));
        assert_eq!(holding.unrealised_gain, Some(93_000));
    }

    #[test]
    fn a_sale_larger_than_the_holding_is_not_saved() {
        let mut conn = test_connection();
        let id = asset(&conn);
        save_trade(&conn, trade(id, "buy", "10", "50", "2026-01-10")).unwrap();

        let tx = conn.transaction().unwrap();
        assert!(save_trade(&tx, trade(id, "sell", "11", "60", "2026-02-10")).is_err());
        drop(tx);

        assert_eq!(trades(&conn, id).unwrap().len(), 1);
    }

    #[test]
    fn a_valuation_on_the_same_day_replaces_the_earlier_one() {
        let conn = test_connection();
        let id = asset(&conn);
        save_valuation(&conn, id, "10", "2026-03-01").unwrap();
        save_valuation(&conn, id, "12", "2026-03-01").unwrap();

        let history = valuations(&conn, id).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].unit_price, "12");
    }

    #[test]
    fn a_holding_without_a_price_has_no_market_value() {
        let conn = test_connection();
        let id = asset(&conn);
        save_trade(&conn, trade(id, "buy", "1", "100", "2026-01-10")).unwrap();
        let holding = &list(&conn, false).unwrap()[0];
        assert_eq!(holding.market_value, None);
        assert_eq!(holding.unrealised_gain, None);
    }
}
