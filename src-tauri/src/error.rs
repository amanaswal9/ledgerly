//! One error type for the whole backend.
//!
//! Messages are written for the person using the app, because they end up in
//! a toast or under a form field. Nothing here may include a passphrase, a
//! key or a file's contents.

use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Ledgerly is locked. Enter your passphrase to continue.")]
    Locked,

    #[error("That passphrase is not correct.")]
    WrongPassphrase,

    #[error("This file is damaged or was not made by Ledgerly.")]
    Corrupt,

    #[error("{0}")]
    Invalid(String),

    #[error("{0} could not be found. It may have been deleted.")]
    NotFound(&'static str),

    #[error("The database refused that change: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("The file could not be read or written: {0}")]
    Io(#[from] std::io::Error),
}

pub type AppResult<T> = Result<T, AppError>;

impl AppError {
    /// Shorthand for a validation failure.
    pub fn invalid(message: impl Into<String>) -> Self {
        AppError::Invalid(message.into())
    }

    /// A stable identifier the interface can switch on.
    fn code(&self) -> &'static str {
        match self {
            AppError::Locked => "locked",
            AppError::WrongPassphrase => "wrong_passphrase",
            AppError::Corrupt => "corrupt",
            AppError::Invalid(_) => "invalid",
            AppError::NotFound(_) => "not_found",
            AppError::Database(_) => "database",
            AppError::Io(_) => "io",
        }
    }
}

// Tauri sends command errors to the webview as JSON.
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut out = serializer.serialize_struct("AppError", 2)?;
        out.serialize_field("code", self.code())?;
        out.serialize_field("message", &self.to_string())?;
        out.end()
    }
}
