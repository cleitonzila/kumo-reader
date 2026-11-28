//! SQLite-backed store for books, progress and settings.

mod books;
pub mod progress;
pub mod settings;

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, ErrorCode as SqlCode};
use rusqlite_migration::{M, Migrations};

use crate::error::{CoreError, ErrorCode};
pub use progress::{Progress, ReadStatus, resume_page};
pub use settings::*;

pub type BookId = i64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BookRecord {
    pub id: BookId,
    pub path: PathBuf,
    pub title: String,
    pub page_count: u32,
}

pub struct Store {
    conn: Connection,
    recovered: bool,
}

const MIGRATION_1: &str = "
CREATE TABLE book (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  title TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  modified_unix INTEGER NOT NULL,
  page_count INTEGER NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  added_unix INTEGER NOT NULL
);
CREATE TABLE progress (
  book_id INTEGER PRIMARY KEY REFERENCES book(id) ON DELETE CASCADE,
  page INTEGER,
  status TEXT NOT NULL DEFAULT 'unread',
  last_read_unix INTEGER,
  finished_unix INTEGER
);
CREATE TABLE book_settings (
  book_id INTEGER PRIMARY KEY REFERENCES book(id) ON DELETE CASCADE,
  mode TEXT,
  direction TEXT,
  fit TEXT,
  cover_alone INTEGER
);
CREATE TABLE setting (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
";

fn migrations() -> Migrations<'static> {
    Migrations::new(vec![M::up(MIGRATION_1)])
}

pub(crate) fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

pub(crate) fn db_error(e: rusqlite::Error) -> CoreError {
    match e {
        rusqlite::Error::QueryReturnedNoRows => {
            CoreError::new(ErrorCode::NotFound, "no such record")
        }
        other => CoreError::new(ErrorCode::IoError, other.to_string()),
    }
}

fn is_corruption(e: &rusqlite_migration::Error) -> bool {
    let sql = match e {
        rusqlite_migration::Error::RusqliteError { err, .. } => err,
        _ => return false,
    };
    matches!(
        sql.sqlite_error_code(),
        Some(SqlCode::NotADatabase | SqlCode::DatabaseCorrupt)
    )
}

fn prepare(mut conn: Connection) -> Result<Connection, rusqlite_migration::Error> {
    conn.pragma_update(None, "foreign_keys", "ON")
        .map_err(|err| rusqlite_migration::Error::RusqliteError {
            query: "PRAGMA foreign_keys".into(),
            err,
        })?;
    migrations().to_latest(&mut conn)?;
    Ok(conn)
}

impl Store {
    /// Opens (or creates) the database. An unreadable file is kept as
    /// `<name>.corrupt-<unix>` and a fresh database is started.
    pub fn open(path: &Path) -> Result<Store, CoreError> {
        let open = || -> Result<Connection, rusqlite_migration::Error> {
            let conn =
                Connection::open(path).map_err(|err| rusqlite_migration::Error::RusqliteError {
                    query: "open".into(),
                    err,
                })?;
            let _ = conn.pragma_update(None, "journal_mode", "WAL");
            prepare(conn)
        };
        match open() {
            Ok(conn) => Ok(Store {
                conn,
                recovered: false,
            }),
            Err(e) if is_corruption(&e) => {
                let mut backup = path.as_os_str().to_owned();
                backup.push(format!(".corrupt-{}", now_unix()));
                std::fs::rename(path, &backup)
                    .map_err(|e| CoreError::new(ErrorCode::IoError, e.to_string()))?;
                for suffix in ["-wal", "-shm"] {
                    let mut side = path.as_os_str().to_owned();
                    side.push(suffix);
                    let _ = std::fs::remove_file(side);
                }
                let conn = open().map_err(|e| CoreError::new(ErrorCode::IoError, e.to_string()))?;
                Ok(Store {
                    conn,
                    recovered: true,
                })
            }
            Err(e) => Err(CoreError::new(ErrorCode::IoError, e.to_string())),
        }
    }

    pub fn open_in_memory() -> Result<Store, CoreError> {
        let conn = Connection::open_in_memory().map_err(db_error)?;
        let conn = prepare(conn).map_err(|e| CoreError::new(ErrorCode::IoError, e.to_string()))?;
        Ok(Store {
            conn,
            recovered: false,
        })
    }

    pub fn recovered_from_corruption(&self) -> bool {
        self.recovered
    }
}
