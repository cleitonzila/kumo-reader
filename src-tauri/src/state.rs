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
    fn usable_db_path_has_no_notice() {
        let dir = tempfile::TempDir::new().unwrap();
        let (_store, notice) = open_store(&dir.path().join("kumo.db"));
        assert_eq!(notice, None);
    }
}
