// Shortest new passphrase the backend accepts. Kept in step with
// MIN_PASSPHRASE_CHARS in src-tauri/src/security/mod.rs. It applies only when
// choosing a passphrase, never when entering an existing one.
export const MIN_PASSPHRASE_LENGTH = 12;
