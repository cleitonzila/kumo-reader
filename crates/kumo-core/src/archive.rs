//! Reading CBZ archives.
//!
//! Entry names are only ever used as labels and sort keys; they are never
//! joined to filesystem paths.

use std::fs::File;
use std::io::{self, BufReader, Read};
use std::path::Path;
use std::time::UNIX_EPOCH;

use zip::ZipArchive;
use zip::result::ZipError;

use crate::error::{CoreError, ErrorCode};
use crate::{fingerprint, natural};

/// Largest uncompressed entry that will be loaded.
const MAX_ENTRY_BYTES: u64 = 256 * 1024 * 1024;
/// Largest image, in pixels, that will be served.
const MAX_PIXELS: u64 = 200_000_000;

const PAGE_TYPES: [(&str, &str); 5] = [
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("png", "image/png"),
    ("webp", "image/webp"),
    ("gif", "image/gif"),
];
const IGNORED_BASENAMES: [&str; 2] = ["thumbs.db", "desktop.ini"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PageEntry {
    pub zip_index: usize,
    pub name: String,
    pub uncompressed_size: u64,
}

impl PageEntry {
    pub fn content_type(&self) -> &'static str {
        page_type(&self.name).unwrap_or("application/octet-stream")
    }
}

#[derive(Debug, Clone)]
pub struct ArchiveIndex {
    pub pages: Vec<PageEntry>,
    pub title: String,
    pub fingerprint: String,
    pub file_size: u64,
    pub modified_unix: i64,
}

pub fn open(path: &Path) -> Result<ArchiveIndex, CoreError> {
    let file = File::open(path)?;
    let meta = file.metadata()?;
    check_magic(&file)?;

    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(archive_error)?;
    let mut pages = Vec::new();
    let mut any_encrypted = false;
    for i in 0..zip.len() {
        let entry = zip.by_index_raw(i).map_err(archive_error)?;
        let name = decode_name(entry.name_raw());
        if entry.is_dir() || entry.size() == 0 || !is_page_name(&name) {
            continue;
        }
        if entry.encrypted() {
            any_encrypted = true;
            continue;
        }
        pages.push(PageEntry {
            zip_index: i,
            name,
            uncompressed_size: entry.size(),
        });
    }
    if pages.is_empty() {
        let code = if any_encrypted {
            ErrorCode::Encrypted
        } else {
            ErrorCode::NoPages
        };
        return Err(CoreError::new(code, path.display().to_string()));
    }
    pages.sort_by(|a, b| natural::compare_paths(&a.name, &b.name));

    let modified_unix = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs() as i64);
    Ok(ArchiveIndex {
        pages,
        title: title_of(path),
        fingerprint: fingerprint::compute(path)?,
        file_size: meta.len(),
        modified_unix,
    })
}

/// Reads one page's bytes, enforcing the size and pixel limits.
pub fn read_page(path: &Path, page: &PageEntry) -> Result<Vec<u8>, CoreError> {
    if page.uncompressed_size > MAX_ENTRY_BYTES {
        return Err(unreadable(page, "entry exceeds size limit"));
    }
    let file = File::open(path)?;
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|e| match e {
        ZipError::Io(io) => io.into(),
        _ => CoreError::new(ErrorCode::IoError, e.to_string()),
    })?;
    let entry = zip
        .by_index(page.zip_index)
        .map_err(|e| unreadable(page, &e.to_string()))?;
    let mut bytes = Vec::with_capacity(page.uncompressed_size as usize);
    entry
        .take(MAX_ENTRY_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| unreadable(page, &e.to_string()))?;
    if bytes.len() as u64 > MAX_ENTRY_BYTES {
        return Err(unreadable(page, "entry exceeds size limit"));
    }
    let size = imagesize::blob_size(&bytes).map_err(|e| unreadable(page, &e.to_string()))?;
    if (size.width as u64) * (size.height as u64) > MAX_PIXELS {
        return Err(unreadable(page, "image exceeds pixel limit"));
    }
    Ok(bytes)
}

fn check_magic(file: &File) -> Result<(), CoreError> {
    let mut head = [0u8; 8];
    let mut n = 0;
    let mut reader = file;
    while n < head.len() {
        match reader.read(&mut head[n..]) {
            Ok(0) => break,
            Ok(k) => n += k,
            Err(e) => return Err(e.into()),
        }
    }
    let head = &head[..n];
    let is_zip = [b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08"]
        .iter()
        .any(|m| head.starts_with(*m));
    if is_zip {
        return Ok(());
    }
    let mut e = CoreError::new(ErrorCode::NotAZip, "missing zip signature");
    e.looks_like_rar = head.starts_with(b"Rar!\x1a\x07");
    Err(e)
}

fn is_page_name(name: &str) -> bool {
    if name.starts_with("__MACOSX/") || name.split('/').any(|seg| seg.starts_with('.')) {
        return false;
    }
    let base = name.rsplit('/').next().unwrap_or(name).to_lowercase();
    if IGNORED_BASENAMES.contains(&base.as_str()) {
        return false;
    }
    page_type(&base).is_some()
}

fn page_type(name: &str) -> Option<&'static str> {
    let ext = name.rsplit_once('.')?.1.to_ascii_lowercase();
    PAGE_TYPES.iter().find(|(e, _)| *e == ext).map(|(_, t)| *t)
}

fn title_of(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// UTF-8 when the bytes are valid UTF-8 (which covers the UTF-8 flag), CP437 otherwise.
fn decode_name(raw: &[u8]) -> String {
    match std::str::from_utf8(raw) {
        Ok(s) => s.to_owned(),
        Err(_) => raw.iter().map(|&b| cp437(b)).collect(),
    }
}

fn cp437(b: u8) -> char {
    const HIGH: &str = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u{a0}";
    if b < 0x80 {
        b as char
    } else {
        HIGH.chars().nth((b - 0x80) as usize).unwrap_or('\u{fffd}')
    }
}

fn archive_error(e: ZipError) -> CoreError {
    match e {
        ZipError::Io(io) if io.kind() != io::ErrorKind::UnexpectedEof => io.into(),
        ZipError::UnsupportedArchive(msg) if msg.to_lowercase().contains("password") => {
            CoreError::new(ErrorCode::Encrypted, msg)
        }
        other => CoreError::new(ErrorCode::CorruptArchive, other.to_string()),
    }
}

fn unreadable(page: &PageEntry, why: &str) -> CoreError {
    CoreError::new(ErrorCode::PageUnreadable, format!("{}: {why}", page.name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cp437_table_covers_high_half() {
        assert_eq!(cp437(0x80), 'Ç');
        assert_eq!(cp437(0x82), 'é');
        assert_eq!(cp437(0xff), '\u{a0}');
    }
}
