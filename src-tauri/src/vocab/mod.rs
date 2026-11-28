//! Japanese vocabulary panel: config, client and supervisor of `vocab-service`.

pub mod client;
pub mod commands;
pub mod config;
pub mod dto;
pub mod supervisor;
#[cfg(test)]
pub mod testutil;

use std::path::PathBuf;
use std::sync::Arc;

use supervisor::Supervisor;

/// Managed Tauri state for everything vocabulary.
pub struct VocabState {
    /// `<app data dir>/vocab`: config, cache, models and the Python environment.
    pub dir: PathBuf,
    pub supervisor: Arc<Supervisor>,
}

impl VocabState {
    pub fn new(dir: PathBuf, supervisor: Arc<Supervisor>) -> Self {
        Self { dir, supervisor }
    }
}
