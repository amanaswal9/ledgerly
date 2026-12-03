//! The bundled ISO 4217 catalogue.
//!
//! The same JSON file is imported by the interface, so both sides agree on
//! which codes exist and how many decimal places each one has. There is no
//! exchange rate data here and none is ever fetched.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Deserialize;

use crate::error::{AppError, AppResult};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    code: String,
    minor_units: u32,
}

/// Currency code to number of decimal places.
fn catalogue() -> &'static HashMap<String, u32> {
    static CATALOGUE: OnceLock<HashMap<String, u32>> = OnceLock::new();
    CATALOGUE.get_or_init(|| {
        let entries: Vec<Entry> =
            serde_json::from_str(include_str!("../../../shared/currencies.json"))
                .expect("the bundled currency catalogue is valid JSON");
        entries
            .into_iter()
            .map(|entry| (entry.code, entry.minor_units))
            .collect()
    })
}

/// Fails unless `code` is a currency we ship.
pub fn ensure_known(code: &str) -> AppResult<()> {
    if catalogue().contains_key(code) {
        Ok(())
    } else {
        Err(AppError::invalid(format!(
            "{code} is not a supported currency code."
        )))
    }
}

/// Decimal places used by a currency: 2 for INR, 0 for JPY, 3 for KWD.
pub fn minor_units(code: &str) -> AppResult<u32> {
    catalogue()
        .get(code)
        .copied()
        .ok_or_else(|| AppError::invalid(format!("{code} is not a supported currency code.")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn precision_follows_iso_4217() {
        assert_eq!(minor_units("INR").unwrap(), 2);
        assert_eq!(minor_units("JPY").unwrap(), 0);
        assert_eq!(minor_units("KWD").unwrap(), 3);
    }

    #[test]
    fn unknown_codes_are_rejected() {
        assert!(ensure_known("XXX").is_err());
        assert!(ensure_known("inr").is_err());
    }
}
