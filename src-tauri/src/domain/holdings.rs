//! Cost basis for investments.
//!
//! Ledgerly uses the weighted average cost method for every asset type:
//!
//! * A purchase adds `quantity x price + fees` to the cost of the holding.
//! * A sale removes cost in proportion to the units sold, at the average cost
//!   per unit just before the sale. The realised gain is what the sale brought
//!   in, after fees, minus the cost removed.
//!
//! This is not the FIFO method some tax authorities require, so the figures
//! are for tracking and should not be copied into a tax return.

use std::str::FromStr;

use rust_decimal::prelude::ToPrimitive;
use rust_decimal::{Decimal, RoundingStrategy};

use crate::error::{AppError, AppResult};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Buy,
    Sell,
}

/// One purchase or sale. Prices are in whole currency units ("1523.45") and
/// fees are in minor units, the same as everywhere else.
#[derive(Clone, Debug)]
pub struct Trade {
    pub side: Side,
    pub quantity: Decimal,
    pub unit_price: Decimal,
    pub fees: i64,
}

/// Where a holding stands after a list of trades. Money is in minor units.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Position {
    pub quantity: Decimal,
    pub cost: i64,
    pub realised_gain: i64,
}

impl Position {
    /// Average cost of one unit, in whole currency units.
    pub fn average_cost(&self, minor_units: u32) -> Option<Decimal> {
        if self.quantity.is_zero() {
            return None;
        }
        Some((Decimal::from(self.cost) / scale(minor_units) / self.quantity).round_dp(6))
    }

    /// What the holding is worth at `unit_price`, in minor units.
    pub fn market_value(&self, unit_price: Decimal, minor_units: u32) -> AppResult<i64> {
        to_minor(self.quantity * unit_price, minor_units)
    }
}

/// Parses a positive decimal such as a quantity or a price.
pub fn parse_positive(text: &str, label: &str) -> AppResult<Decimal> {
    let value = Decimal::from_str(text.trim())
        .map_err(|_| AppError::invalid(format!("{label} must be a number.")))?;
    if value <= Decimal::ZERO {
        return Err(AppError::invalid(format!(
            "{label} must be greater than zero."
        )));
    }
    Ok(value.normalize())
}

/// Replays trades in order. They must already be sorted by date.
pub fn replay(trades: &[Trade], minor_units: u32) -> AppResult<Position> {
    let mut quantity = Decimal::ZERO;
    // Kept as a decimal while replaying so rounding happens once, at the end.
    let mut cost = Decimal::ZERO;
    let mut realised = Decimal::ZERO;

    for trade in trades {
        let gross = trade.quantity * trade.unit_price * scale(minor_units);
        let fees = Decimal::from(trade.fees);

        match trade.side {
            Side::Buy => {
                quantity += trade.quantity;
                cost += gross + fees;
            }
            Side::Sell => {
                if trade.quantity > quantity {
                    return Err(AppError::invalid(
                        "A sale cannot be larger than the quantity held on that date.",
                    ));
                }
                let cost_removed = cost * trade.quantity / quantity;
                realised += gross - fees - cost_removed;
                cost -= cost_removed;
                quantity -= trade.quantity;
            }
        }
    }

    // Selling everything must leave no stray fraction of cost behind.
    if quantity.is_zero() {
        cost = Decimal::ZERO;
    }

    Ok(Position {
        quantity: quantity.normalize(),
        cost: round_to_i64(cost)?,
        realised_gain: round_to_i64(realised)?,
    })
}

/// Converts whole currency units to minor units, rounding halves away from zero.
pub fn to_minor(amount: Decimal, minor_units: u32) -> AppResult<i64> {
    round_to_i64(amount * scale(minor_units))
}

fn scale(minor_units: u32) -> Decimal {
    Decimal::from(10_i64.pow(minor_units))
}

fn round_to_i64(value: Decimal) -> AppResult<i64> {
    value
        .round_dp_with_strategy(0, RoundingStrategy::MidpointAwayFromZero)
        .to_i64()
        .ok_or_else(|| AppError::invalid("That amount is too large."))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn trade(side: Side, quantity: &str, price: &str, fees: i64) -> Trade {
        Trade {
            side,
            quantity: Decimal::from_str(quantity).unwrap(),
            unit_price: Decimal::from_str(price).unwrap(),
            fees,
        }
    }

    #[test]
    fn purchases_add_cost_and_fees() {
        // 10 x 100.00 + 20.00 fees, then 10 x 120.00 + 20.00 fees.
        let trades = [
            trade(Side::Buy, "10", "100", 2000),
            trade(Side::Buy, "10", "120", 2000),
        ];
        let position = replay(&trades, 2).unwrap();

        assert_eq!(position.quantity, Decimal::from(20));
        assert_eq!(position.cost, 224_000);
        assert_eq!(position.average_cost(2), Some(Decimal::from(112)));
    }

    #[test]
    fn a_sale_realises_gain_at_average_cost() {
        // Average cost is 110.00. Selling 5 at 150.00 with 10.00 fees:
        // proceeds 740.00, cost removed 550.00, gain 190.00.
        let trades = [
            trade(Side::Buy, "10", "100", 0),
            trade(Side::Buy, "10", "120", 0),
            trade(Side::Sell, "5", "150", 1000),
        ];
        let position = replay(&trades, 2).unwrap();

        assert_eq!(position.quantity, Decimal::from(15));
        assert_eq!(position.cost, 165_000);
        assert_eq!(position.realised_gain, 19_000);
    }

    #[test]
    fn a_loss_is_negative() {
        let trades = [
            trade(Side::Buy, "4", "250", 0),
            trade(Side::Sell, "4", "200", 0),
        ];
        let position = replay(&trades, 2).unwrap();

        assert_eq!(position.realised_gain, -20_000);
        assert_eq!(position.cost, 0);
        assert!(position.quantity.is_zero());
        assert_eq!(position.average_cost(2), None);
    }

    #[test]
    fn fractional_units_are_supported() {
        // 0.015 BTC bought at 4,000,000.00 costs 60,000.00.
        let position = replay(&[trade(Side::Buy, "0.015", "4000000", 0)], 2).unwrap();
        assert_eq!(position.cost, 6_000_000);
        assert_eq!(
            position.market_value(Decimal::from(5_000_000), 2).unwrap(),
            7_500_000
        );
    }

    #[test]
    fn zero_decimal_currencies_are_not_scaled() {
        // Yen has no minor unit: 3 x 2,500 is 7,500.
        let position = replay(&[trade(Side::Buy, "3", "2500", 0)], 0).unwrap();
        assert_eq!(position.cost, 7_500);
    }

    #[test]
    fn overselling_is_refused() {
        let trades = [
            trade(Side::Buy, "1", "10", 0),
            trade(Side::Sell, "2", "10", 0),
        ];
        assert!(replay(&trades, 2).is_err());
    }

    #[test]
    fn rounding_goes_to_the_nearest_minor_unit() {
        assert_eq!(
            to_minor(Decimal::from_str("10.005").unwrap(), 2).unwrap(),
            1001
        );
        assert_eq!(
            to_minor(Decimal::from_str("10.004").unwrap(), 2).unwrap(),
            1000
        );
    }
}
