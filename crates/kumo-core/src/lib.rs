//! Domain logic for Kumo Reader: archives, natural ordering, store and progress.

pub mod archive;
pub mod error;
pub mod fingerprint;
#[cfg(feature = "fixtures")]
pub mod fixtures;
pub mod natural;
pub mod store;

pub use error::{CoreError, ErrorCode};
