//! Shared application state.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use kumo_core::archive::{ArchiveIndex, PageEntry};
use kumo_core::store::{BookId, Store};

use crate::dto::StartupNotice;

pub struct OpenEntry {
    pub path: PathBuf,
    pub index: ArchiveIndex,
}

pub struct AppState {
    pub store: Mutex<Store>,
    pub open: Mutex<HashMap<BookId, OpenEntry>>,
    /// Paths the OS asked to open before the UI could listen; `None` once it is ready.
    pub pending_open: Mutex<Option<Vec<PathBuf>>>,
    pub notice: Mutex<Option<StartupNotice>>,
    /// The book on screen, closed at its stored page on exit.
    pub reading: Mutex<Option<BookId>>,
}

/// Opens the database, falling back to an in-memory store when it cannot be
/// opened at all, so the app still starts.
pub fn open_store(path: &std::path::Path) -> (Store, Option<StartupNotice>) {
    match Store::open(path) {
        Ok(store) => {
            let notice = store
                .recovered_from_corruption()
                .then_some(StartupNotice::DbRecovered);
            (store, notice)
        }
        Err(e) => {
            log::error!("cannot open database at {}: {e}", path.display());
            let store = Store::open_in_memory().expect("in-memory sqlite always opens");
            (store, Some(StartupNotice::DbUnavailable))
        }
    }
}

/// Data dir of the app before it was renamed (identifier com.kumoreader.desktop).
pub const OLD_IDENTIFIER: &str = "com.kumoreader.desktop";

/// Moves the data dir left by the app's old name to `new`, when `new` does not exist yet, so the
/// library, progress and downloaded models carry over. The Python venv stays behind: its scripts
/// hold absolute paths to the old dir, and vocab-service rebuilds it from uv's cache.
pub fn adopt_old_data_dir(new: &std::path::Path, old: &std::path::Path) {
    if new.exists() || !old.is_dir() {
        return;
    }
    if let Some(parent) = new.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    match std::fs::rename(old, new) {
        Ok(()) => {
            log::info!("moved data dir {} to {}", old.display(), new.display());
            let _ = std::fs::remove_dir_all(new.join("vocab").join("venv"));
        }
        Err(e) => log::warn!("cannot move data dir {}: {e}", old.display()),
    }
}

impl AppState {
    pub fn new(store: Store, notice: Option<StartupNotice>) -> Self {
        Self {
            store: Mutex::new(store),
            open: Mutex::new(HashMap::new()),
            pending_open: Mutex::new(Some(Vec::new())),
            notice: Mutex::new(notice),
            reading: Mutex::new(None),
        }
    }

    /// The file and entries of pages `first..=last` (1-based, clamped to the book) of an open book.
    pub fn pages(&self, id: BookId, first: u32, last: u32) -> Option<(PathBuf, Vec<PageEntry>)> {
        let open = self.open.lock().unwrap();
        let entry = open.get(&id)?;
        let last = last.min(entry.index.pages.len() as u32);
        let slice = if first == 0 || first > last {
            Vec::new()
        } else {
            entry.index.pages[(first - 1) as usize..last as usize].to_vec()
        };
        Some((entry.path.clone(), slice))
    }

    /// Page `n` (1-based) of an open book.
    pub fn page(&self, id: BookId, n: u32) -> Option<(PathBuf, PageEntry)> {
        let (path, mut pages) = self.pages(id, n, n)?;
        Some((path, pages.pop()?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unusable_db_path_falls_back_to_memory_with_notice() {
        let dir = tempfile::TempDir::new().unwrap();
        // A directory where the database file should be cannot be opened.
        let (store, notice) = open_store(dir.path());
        assert_eq!(notice, Some(StartupNotice::DbUnavailable));
        assert!(store.settings().is_ok());
    }

    #[test]
    fn corrupt_db_is_recovered_with_notice() {
        let dir = tempfile::TempDir::new().unwrap();
        let db = dir.path().join("kumo.db");
        std::fs::write(&db, vec![0x42u8; 4096]).unwrap();
        assert_eq!(open_store(&db).1, Some(StartupNotice::DbRecovered));
    }

    #[test]
    fn old_data_dir_moves_to_the_new_one_without_its_venv() {
        let root = tempfile::TempDir::new().unwrap();
        let (old, new) = (root.path().join("old"), root.path().join("new"));
        std::fs::create_dir_all(old.join("vocab").join("venv").join("bin")).unwrap();
        std::fs::create_dir_all(old.join("vocab").join("models")).unwrap();
        std::fs::write(old.join("kumo.db"), b"db").unwrap();
        adopt_old_data_dir(&new, &old);
        assert!(!old.exists());
        assert_eq!(std::fs::read(new.join("kumo.db")).unwrap(), b"db");
        assert!(new.join("vocab").join("models").is_dir());
        assert!(!new.join("vocab").join("venv").exists());
    }

    #[test]
    fn existing_new_data_dir_is_left_alone() {
        let root = tempfile::TempDir::new().unwrap();
        let (old, new) = (root.path().join("old"), root.path().join("new"));
        std::fs::create_dir_all(&old).unwrap();
        std::fs::create_dir_all(&new).unwrap();
        std::fs::write(new.join("kumo.db"), b"new").unwrap();
        adopt_old_data_dir(&new, &old);
        assert!(old.exists());
        assert_eq!(std::fs::read(new.join("kumo.db")).unwrap(), b"new");
    }

    #[test]
    fn usable_db_path_has_no_notice() {
        let dir = tempfile::TempDir::new().unwrap();
        let (_store, notice) = open_store(&dir.path().join("kumo.db"));
        assert_eq!(notice, None);
    }
}
