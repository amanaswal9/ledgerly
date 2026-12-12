//! Passphrase based encryption for the vault file and for backups.
//!
//! File layout, all in one blob:
//!
//! ```text
//! magic (8 bytes) | salt (16) | nonce (24) | ciphertext + tag
//! ```
//!
//! The key comes from the passphrase through Argon2id. The data is sealed
//! with XChaCha20-Poly1305, and the magic and salt are bound in as associated
//! data so a header cannot be swapped between files. The passphrase itself is
//! never stored anywhere, in any form.

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use zeroize::Zeroizing;

use crate::error::{AppError, AppResult};

const MAGIC: &[u8; 8] = b"LDGRVLT1";
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 24;
const KEY_LEN: usize = 32;
const HEADER_LEN: usize = MAGIC.len() + SALT_LEN + NONCE_LEN;

/// Argon2id cost: 64 MiB of memory, three passes, one lane. Slow enough to
/// make guessing expensive, light enough for a mid-range phone.
const KDF_MEMORY_KIB: u32 = 64 * 1024;
const KDF_PASSES: u32 = 3;
const KDF_LANES: u32 = 1;

/// Applies to new passphrases only. Files sealed with a shorter one, from
/// before this was raised, still open.
pub const MIN_PASSPHRASE_CHARS: usize = 12;

/// A derived key together with the salt that produced it. The key bytes are
/// wiped from memory when this is dropped.
pub struct VaultKey {
    key: Zeroizing<[u8; KEY_LEN]>,
    salt: [u8; SALT_LEN],
}

impl VaultKey {
    /// Derives a key for a brand new file, with a fresh random salt.
    pub fn create(passphrase: &str) -> AppResult<Self> {
        check_strength(passphrase)?;
        let mut salt = [0u8; SALT_LEN];
        fill_random(&mut salt)?;
        Self::derive(passphrase, salt)
    }

    /// Derives the key for an existing file from the salt in its header.
    pub fn for_blob(passphrase: &str, blob: &[u8]) -> AppResult<Self> {
        if blob.len() < HEADER_LEN || &blob[..MAGIC.len()] != MAGIC {
            return Err(AppError::Corrupt);
        }
        let mut salt = [0u8; SALT_LEN];
        salt.copy_from_slice(&blob[MAGIC.len()..MAGIC.len() + SALT_LEN]);
        Self::derive(passphrase, salt)
    }

    fn derive(passphrase: &str, salt: [u8; SALT_LEN]) -> AppResult<Self> {
        let params = Params::new(KDF_MEMORY_KIB, KDF_PASSES, KDF_LANES, Some(KEY_LEN))
            .map_err(|_| AppError::invalid("The key settings are not valid."))?;
        let kdf = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);

        let mut key = Zeroizing::new([0u8; KEY_LEN]);
        kdf.hash_password_into(passphrase.as_bytes(), &salt, key.as_mut())
            .map_err(|_| AppError::invalid("The passphrase could not be processed."))?;
        Ok(Self { key, salt })
    }

    /// Encrypts `plain`. Every call uses a new random nonce.
    pub fn seal(&self, plain: &[u8]) -> AppResult<Vec<u8>> {
        let mut nonce = [0u8; NONCE_LEN];
        fill_random(&mut nonce)?;

        let mut blob = Vec::with_capacity(HEADER_LEN + plain.len() + 16);
        blob.extend_from_slice(MAGIC);
        blob.extend_from_slice(&self.salt);

        let sealed = self
            .cipher()?
            .encrypt(
                &XNonce::from(nonce),
                Payload {
                    msg: plain,
                    aad: &blob,
                },
            )
            .map_err(|_| AppError::invalid("The data could not be encrypted."))?;

        blob.extend_from_slice(&nonce);
        blob.extend_from_slice(&sealed);
        Ok(blob)
    }

    /// Decrypts a blob made by `seal`. A wrong passphrase and a tampered file
    /// look the same to the cipher, so both are reported as a wrong passphrase.
    pub fn open(&self, blob: &[u8]) -> AppResult<Zeroizing<Vec<u8>>> {
        if blob.len() < HEADER_LEN || &blob[..MAGIC.len()] != MAGIC {
            return Err(AppError::Corrupt);
        }
        let (associated, rest) = blob.split_at(MAGIC.len() + SALT_LEN);
        let (nonce, sealed) = rest.split_at(NONCE_LEN);

        let mut nonce_bytes = [0u8; NONCE_LEN];
        nonce_bytes.copy_from_slice(nonce);

        self.cipher()?
            .decrypt(
                &XNonce::from(nonce_bytes),
                Payload {
                    msg: sealed,
                    aad: associated,
                },
            )
            .map(Zeroizing::new)
            .map_err(|_| AppError::WrongPassphrase)
    }

    fn cipher(&self) -> AppResult<XChaCha20Poly1305> {
        XChaCha20Poly1305::new_from_slice(self.key.as_ref())
            .map_err(|_| AppError::invalid("The encryption key is not valid."))
    }
}

/// Rejects passphrases that are too short to be worth the name.
pub fn check_strength(passphrase: &str) -> AppResult<()> {
    if passphrase.chars().count() < MIN_PASSPHRASE_CHARS {
        return Err(AppError::invalid(format!(
            "Use a passphrase of at least {MIN_PASSPHRASE_CHARS} characters."
        )));
    }
    Ok(())
}

/// Random bytes from the operating system.
fn fill_random(buffer: &mut [u8]) -> AppResult<()> {
    getrandom::fill(buffer)
        .map_err(|_| AppError::invalid("The system could not provide random numbers."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_returns_the_original_bytes() {
        let key = VaultKey::create("correct horse battery").unwrap();
        let blob = key.seal(b"salary 52000").unwrap();

        let again = VaultKey::for_blob("correct horse battery", &blob).unwrap();
        assert_eq!(again.open(&blob).unwrap().as_slice(), b"salary 52000");
    }

    #[test]
    fn ciphertext_does_not_contain_the_plaintext() {
        let key = VaultKey::create("correct horse battery").unwrap();
        let blob = key.seal(b"very secret account name").unwrap();
        assert!(!blob.windows(11).any(|w| w == b"very secret"));
    }

    #[test]
    fn wrong_passphrase_is_rejected() {
        let blob = VaultKey::create("correct horse battery")
            .unwrap()
            .seal(b"x")
            .unwrap();
        let wrong = VaultKey::for_blob("incorrect horse", &blob).unwrap();
        assert!(matches!(wrong.open(&blob), Err(AppError::WrongPassphrase)));
    }

    #[test]
    fn tampering_is_detected() {
        let key = VaultKey::create("correct horse battery").unwrap();
        let mut blob = key.seal(b"balance").unwrap();
        let last = blob.len() - 1;
        blob[last] ^= 1;
        assert!(key.open(&blob).is_err());
    }

    #[test]
    fn two_seals_of_the_same_data_differ() {
        let key = VaultKey::create("correct horse battery").unwrap();
        assert_ne!(key.seal(b"same").unwrap(), key.seal(b"same").unwrap());
    }

    #[test]
    fn short_passphrases_are_refused() {
        assert!(VaultKey::create("short").is_err());
        assert!(VaultKey::create("eleven char").is_err());
        assert!(VaultKey::create("twelve chars").is_ok());
    }

    #[test]
    fn files_with_an_older_shorter_passphrase_still_open() {
        let blob = VaultKey::derive("8 letter", [7; SALT_LEN])
            .unwrap()
            .seal(b"balance")
            .unwrap();
        let key = VaultKey::for_blob("8 letter", &blob).unwrap();
        assert_eq!(key.open(&blob).unwrap().as_slice(), b"balance");
    }

    #[test]
    fn foreign_files_are_reported_as_corrupt() {
        let result = VaultKey::for_blob("whatever it is", b"not a vault");
        assert!(matches!(result, Err(AppError::Corrupt)));
    }
}
