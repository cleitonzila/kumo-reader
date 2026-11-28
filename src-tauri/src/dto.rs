//! Types that cross the IPC boundary. Exported to TypeScript.

use kumo_core::store::{BookId, EffectiveSettings};
use kumo_core::{CoreError, ErrorCode};
use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct OpenedBook {
    #[ts(type = "number")]
    pub id: BookId,
    pub title: String,
    pub path: String,
    pub page_count: u32,
    pub fingerprint: String,
    pub resume_page: u32,
    pub page_names: Vec<String>,
    pub settings: EffectiveSettings,
}

/// What dropping or opening a set of paths does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum OpenIntent {
    /// Exactly one `.cbz`: it opens; anything else is ignored.
    Open,
    /// Several `.cbz`: they are added to the library without opening.
    Add,
    Reject,
    /// No `.cbz` but folders, which the library cannot take yet.
    FoldersUnsupported,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct OpenPathsResult {
    pub opened: Option<OpenedBook>,
    pub added: u32,
    pub ignored: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct BooksAdded {
    pub added: u32,
    pub ignored: u32,
}

/// Shown once after startup when the database could not be used as is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum StartupNotice {
    DbRecovered,
    DbUnavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CommandError {
    pub code: ErrorCode,
    pub looks_like_rar: bool,
    pub path: Option<String>,
}

impl CommandError {
    pub fn from_core(e: CoreError, path: Option<&std::path::Path>) -> Self {
        log::warn!("{e}");
        Self {
            code: e.code,
            looks_like_rar: e.looks_like_rar,
            path: path.map(|p| p.display().to_string()),
        }
    }
}

impl From<CoreError> for CommandError {
    fn from(e: CoreError) -> Self {
        Self::from_core(e, None)
    }
}
