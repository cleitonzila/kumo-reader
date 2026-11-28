//! Reading status and resume page.

use rusqlite::{OptionalExtension, params};

use super::{BookId, Store, db_error, now_unix};
use crate::error::CoreError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadStatus {
    Unread,
    InProgress,
    Read,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Progress {
    pub page: Option<u32>,
    pub status: ReadStatus,
}

pub fn resume_page(p: &Progress, page_count: u32) -> u32 {
    match (p.status, p.page) {
        (ReadStatus::InProgress, Some(page)) => page.clamp(1, page_count.max(1)),
        _ => 1,
    }
}

impl ReadStatus {
    fn as_str(self) -> &'static str {
        match self {
            ReadStatus::Unread => "unread",
            ReadStatus::InProgress => "in-progress",
            ReadStatus::Read => "read",
        }
    }

    fn parse(s: &str) -> ReadStatus {
        match s {
            "in-progress" => ReadStatus::InProgress,
            "read" => ReadStatus::Read,
            _ => ReadStatus::Unread,
        }
    }
}

impl Store {
    pub fn progress(&self, id: BookId) -> Result<Progress, CoreError> {
        self.book(id)?;
        let row = self
            .conn
            .query_row(
                "SELECT page, status FROM progress WHERE book_id = ?1",
                [id],
                |r| Ok((r.get::<_, Option<u32>>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(db_error)?;
        Ok(match row {
            Some((page, status)) => Progress {
                page,
                status: ReadStatus::parse(&status),
            },
            None => Progress {
                page: None,
                status: ReadStatus::Unread,
            },
        })
    }

    fn write_progress(
        &self,
        id: BookId,
        page: Option<u32>,
        status: ReadStatus,
    ) -> Result<(), CoreError> {
        self.book(id)?;
        let finished = (status == ReadStatus::Read).then(now_unix);
        self.conn
            .execute(
                "INSERT INTO progress (book_id, page, status, last_read_unix, finished_unix)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(book_id) DO UPDATE SET page = excluded.page, status = excluded.status,
                   last_read_unix = excluded.last_read_unix,
                   finished_unix = COALESCE(excluded.finished_unix, progress.finished_unix)",
                params![id, page, status.as_str(), now_unix(), finished],
            )
            .map_err(db_error)?;
        Ok(())
    }

    /// Records the current page. Any page past the first makes the book
    /// in progress, also when rereading a finished one.
    pub fn record_page(&self, id: BookId, page: u32) -> Result<(), CoreError> {
        let status = if page > 1 {
            ReadStatus::InProgress
        } else {
            self.progress(id)?.status
        };
        self.write_progress(id, Some(page), status)
    }

    /// Called when leaving a book: leaving on the last page finishes it.
    pub fn close_at(&self, id: BookId, page: u32) -> Result<(), CoreError> {
        let page_count = self.book(id)?.page_count;
        if page_count > 0 && page >= page_count {
            self.finish(id)
        } else {
            self.record_page(id, page)
        }
    }

    pub fn finish(&self, id: BookId) -> Result<(), CoreError> {
        let count = self.book(id)?.page_count;
        self.write_progress(id, Some(count), ReadStatus::Read)
    }
}
