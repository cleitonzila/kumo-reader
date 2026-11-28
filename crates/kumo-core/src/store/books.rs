//! Book records.

use std::path::{Path, PathBuf};

use rusqlite::params;

use super::{BookId, BookRecord, Store, db_error, now_unix};
use crate::archive::ArchiveIndex;
use crate::error::CoreError;

impl Store {
    /// Inserts or refreshes a book, unique by path. Progress is kept.
    pub fn upsert_book(&self, path: &Path, index: &ArchiveIndex) -> Result<BookId, CoreError> {
        let path_s = path.to_string_lossy();
        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        self.conn
            .execute(
                "INSERT INTO book (path, file_name, title, fingerprint, file_size, modified_unix, page_count, added_unix)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(path) DO UPDATE SET
                   file_name = excluded.file_name, title = excluded.title, fingerprint = excluded.fingerprint,
                   file_size = excluded.file_size, modified_unix = excluded.modified_unix,
                   page_count = excluded.page_count, available = 1",
                params![
                    path_s,
                    file_name,
                    index.title,
                    index.fingerprint,
                    index.file_size as i64,
                    index.modified_unix,
                    index.pages.len() as i64,
                    now_unix()
                ],
            )
            .map_err(db_error)?;
        let id: BookId = self
            .conn
            .query_row("SELECT id FROM book WHERE path = ?1", [&path_s], |r| {
                r.get(0)
            })
            .map_err(db_error)?;
        self.conn
            .execute("INSERT OR IGNORE INTO progress (book_id) VALUES (?1)", [id])
            .map_err(db_error)?;
        Ok(id)
    }

    pub fn book(&self, id: BookId) -> Result<BookRecord, CoreError> {
        self.conn
            .query_row(
                "SELECT id, path, title, page_count FROM book WHERE id = ?1",
                [id],
                |r| {
                    Ok(BookRecord {
                        id: r.get(0)?,
                        path: PathBuf::from(r.get::<_, String>(1)?),
                        title: r.get(2)?,
                        page_count: r.get(3)?,
                    })
                },
            )
            .map_err(db_error)
    }
}
