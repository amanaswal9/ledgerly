//! Keeps exported text from being run as a spreadsheet formula.
//!
//! Excel, LibreOffice and Google Sheets treat a cell that starts with `=`,
//! `+`, `-` or `@` as a formula. A title such as `=HYPERLINK(...)` typed into
//! Ledgerly, or brought in from a bank's file, would turn into a live link or
//! a calculation the moment someone opens the export. Text cells that start
//! with one of those characters get an apostrophe in front, which every
//! spreadsheet shows as plain text. The importer takes it off again.
//!
//! Only text goes through here. Amounts and dates are written by Ledgerly
//! itself and a negative amount must stay a number.

/// Returns the text ready for a CSV cell.
pub fn safe_text(text: String) -> String {
    match text.chars().next() {
        Some('=' | '+' | '-' | '@' | '\t' | '\r') => format!("'{text}"),
        _ => text,
    }
}

#[cfg(test)]
mod tests {
    use super::safe_text;

    #[test]
    fn formulas_become_plain_text() {
        assert_eq!(safe_text("=1+1".into()), "'=1+1");
        assert_eq!(safe_text("+91 98".into()), "'+91 98");
        assert_eq!(safe_text("-sale".into()), "'-sale");
        assert_eq!(safe_text("@SUM(A1)".into()), "'@SUM(A1)");
        assert_eq!(safe_text("\tcell".into()), "'\tcell");
    }

    #[test]
    fn ordinary_text_is_unchanged() {
        assert_eq!(safe_text("Groceries".into()), "Groceries");
        assert_eq!(safe_text(String::new()), "");
        assert_eq!(safe_text("Rent = 2 months".into()), "Rent = 2 months");
    }
}
