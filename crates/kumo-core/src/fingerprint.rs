//! Content fingerprint used to invalidate caches and recognize moved files.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use crate::error::CoreError;

const SAMPLE: u64 = 64 * 1024;

/// blake3 of the file size plus its first and last 64 KiB, as 32 hex chars.
pub fn compute(path: &Path) -> Result<String, CoreError> {
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let mut hasher = blake3::Hasher::new();
    hasher.update(&size.to_le_bytes());
    let mut buf = Vec::new();
    (&mut file).take(SAMPLE).read_to_end(&mut buf)?;
    hasher.update(&buf);
    if size > SAMPLE {
        buf.clear();
        file.seek(SeekFrom::Start(size.saturating_sub(SAMPLE).max(SAMPLE)))?;
        file.take(SAMPLE).read_to_end(&mut buf)?;
        hasher.update(&buf);
    }
    Ok(hasher.finalize().to_hex()[..32].to_string())
}
