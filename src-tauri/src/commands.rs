//! IPC commands. Logic lives in plain functions over `AppState` so it can be
//! tested without a running webview; `#[tauri::command]` wrappers stay thin.

use std::path::{Path, PathBuf};

use kumo_core::archive;
use kumo_core::store::{BookId, BookSettingsPatch, EffectiveSettings, Settings, resume_page};

use crate::dto::{CommandError, OpenIntent, OpenPathsResult, OpenedBook, StartupNotice};
use crate::state::{AppState, OpenEntry};

/// By extension only: a missing or unreadable `.cbz` must reach `archive::open`
/// so it reports NOT_FOUND / PERMISSION_DENIED instead of being ignored.
fn is_cbz(p: &Path) -> bool {
    !p.is_dir() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("cbz"))
}

/// What `open_paths_inner` does with these paths, and the `.cbz` among them.
fn classify(paths: Vec<PathBuf>) -> (OpenIntent, Vec<PathBuf>, Vec<PathBuf>) {
    let (cbz, rest): (Vec<_>, Vec<_>) = paths.into_iter().partition(|p| is_cbz(p));
    let intent = match cbz.len() {
        1 => OpenIntent::Open,
        0 if rest.iter().any(|p| p.is_dir()) => OpenIntent::FoldersUnsupported,
        0 => OpenIntent::Reject,
        _ => OpenIntent::Add,
    };
    (intent, cbz, rest)
}

/// Opens or registers a file and returns its id; loose books are recorded too.
fn register(state: &AppState, path: &Path) -> Result<BookId, CommandError> {
    let index = archive::open(path).map_err(|e| CommandError::from_core(e, Some(path)))?;
    let id = state.store.lock().unwrap().upsert_book(path, &index)?;
    state.open.lock().unwrap().insert(
        id,
        OpenEntry {
            path: path.to_path_buf(),
            index,
        },
    );
    Ok(id)
}

/// Single entry point for every way of opening files (regra 10.6.3).
pub fn open_paths_inner(
    state: &AppState,
    paths: Vec<PathBuf>,
) -> Result<OpenPathsResult, CommandError> {
    let (intent, cbz, rest) = classify(paths);
    let mut result = OpenPathsResult {
        opened: None,
        added: 0,
        ignored: rest.len() as u32,
    };
    match intent {
        OpenIntent::Open => result.opened = Some(show(state, register(state, &cbz[0])?)?),
        OpenIntent::Add => {
            for p in &cbz {
                match register(state, p) {
                    Ok(_) => result.added += 1,
                    Err(_) => result.ignored += 1,
                }
            }
        }
        OpenIntent::Reject | OpenIntent::FoldersUnsupported => {}
    }
    Ok(result)
}

/// The registered book `id`, which becomes the one on screen.
fn show(state: &AppState, id: BookId) -> Result<OpenedBook, CommandError> {
    *state.reading.lock().unwrap() = Some(id);
    let open = state.open.lock().unwrap();
    let entry = &open[&id];
    let store = state.store.lock().unwrap();
    let record = store.book(id)?;
    let page_count = entry.index.pages.len() as u32;
    Ok(OpenedBook {
        id,
        title: record.title,
        path: entry.path.to_string_lossy().into_owned(),
        page_count,
        fingerprint: entry.index.fingerprint.clone(),
        resume_page: resume_page(&store.progress(id)?, page_count),
        page_names: entry.index.pages.iter().map(|p| p.name.clone()).collect(),
        settings: store.effective_settings(id)?,
    })
}

pub fn set_progress_inner(state: &AppState, id: BookId, page: u32) -> Result<(), CommandError> {
    state.store.lock().unwrap().record_page(id, page)?;
    *state.reading.lock().unwrap() = Some(id);
    Ok(())
}

pub fn close_book_inner(state: &AppState, id: BookId, page: u32) -> Result<(), CommandError> {
    {
        let mut reading = state.reading.lock().unwrap();
        if *reading == Some(id) {
            *reading = None;
        }
    }
    Ok(state.store.lock().unwrap().close_at(id, page)?)
}

pub fn set_book_settings_inner(
    state: &AppState,
    id: BookId,
    patch: BookSettingsPatch,
) -> Result<EffectiveSettings, CommandError> {
    Ok(state.store.lock().unwrap().set_book_settings(id, patch)?)
}

pub fn get_settings_inner(state: &AppState) -> Result<Settings, CommandError> {
    Ok(state.store.lock().unwrap().settings()?)
}

/// Called when the app is exiting by any route (Cmd+Q, Dock, logout): leaving
/// the book being read applies the same rule as closing it.
pub fn on_exit(state: &AppState) {
    let Some(id) = state.reading.lock().unwrap().take() else {
        return;
    };
    let store = state.store.lock().unwrap();
    let closed = store
        .progress(id)
        .and_then(|p| store.close_at(id, p.page.unwrap_or(1)));
    if let Err(e) = closed {
        log::warn!("closing book on exit: {e}");
    }
}

pub mod handlers {
    //! `#[tauri::command]` wrappers registered in `lib.rs`.
    use super::*;
    use tauri::State;

    #[tauri::command]
    pub async fn classify_paths(paths: Vec<PathBuf>) -> OpenIntent {
        classify(paths).0
    }

    #[tauri::command]
    pub async fn open_paths(
        state: State<'_, AppState>,
        paths: Vec<PathBuf>,
    ) -> Result<OpenPathsResult, CommandError> {
        open_paths_inner(&state, paths)
    }

    #[tauri::command]
    pub fn set_progress(
        state: State<'_, AppState>,
        id: BookId,
        page: u32,
    ) -> Result<(), CommandError> {
        set_progress_inner(&state, id, page)
    }

    #[tauri::command]
    pub fn close_book(
        state: State<'_, AppState>,
        id: BookId,
        page: u32,
    ) -> Result<(), CommandError> {
        close_book_inner(&state, id, page)
    }

    #[tauri::command]
    pub fn set_book_settings(
        state: State<'_, AppState>,
        id: BookId,
        patch: BookSettingsPatch,
    ) -> Result<EffectiveSettings, CommandError> {
        set_book_settings_inner(&state, id, patch)
    }

    #[tauri::command]
    pub fn get_settings(state: State<'_, AppState>) -> Result<Settings, CommandError> {
        get_settings_inner(&state)
    }

    #[tauri::command]
    pub fn startup_notice(state: State<'_, AppState>) -> Option<StartupNotice> {
        state.notice.lock().unwrap().take()
    }

    #[tauri::command]
    pub fn ui_ready(app: tauri::AppHandle) {
        crate::os_open::ui_ready(&app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kumo_core::ErrorCode;
    use kumo_core::fixtures::{CbzBuilder, png};
    use kumo_core::store::{Fit, Store};
    use tempfile::TempDir;

    fn state() -> AppState {
        AppState::new(Store::open_in_memory().unwrap(), None)
    }

    fn reopen(s: &AppState, p: &Path) -> OpenedBook {
        open_paths_inner(s, vec![p.to_path_buf()])
            .unwrap()
            .opened
            .unwrap()
    }

    fn book(dir: &TempDir, name: &str, pages: u32) -> PathBuf {
        let p = dir.path().join(name);
        let mut b = CbzBuilder::new();
        for i in 1..=pages {
            b = b.stored(&format!("{i:02}.png"), png(2, 3));
        }
        b.write(&p);
        p
    }

    #[test]
    fn open_paths_single_cbz_opens() {
        let d = TempDir::new().unwrap();
        let s = state();
        let r = open_paths_inner(&s, vec![book(&d, "Saga v01.cbz", 10)]).unwrap();
        let b = r.opened.unwrap();
        assert_eq!(
            (
                b.title.as_str(),
                b.page_count,
                b.resume_page,
                b.page_names.len()
            ),
            ("Saga v01", 10, 1, 10)
        );
        assert_eq!(b.page_names[0], "01.png");
        assert_eq!((r.added, r.ignored), (0, 0));
    }

    #[test]
    fn open_paths_same_file_twice_returns_same_id() {
        let d = TempDir::new().unwrap();
        let s = state();
        let p = book(&d, "a.cbz", 10);
        let first = open_paths_inner(&s, vec![p.clone()])
            .unwrap()
            .opened
            .unwrap();
        set_progress_inner(&s, first.id, 7).unwrap();
        let second = open_paths_inner(&s, vec![p]).unwrap().opened.unwrap();
        assert_eq!(second.id, first.id);
        assert_eq!(second.resume_page, 7);
    }

    #[test]
    fn open_paths_three_cbz_adds_without_opening() {
        let d = TempDir::new().unwrap();
        let s = state();
        let paths = vec![
            book(&d, "a.cbz", 2),
            book(&d, "b.cbz", 2),
            book(&d, "c.CBZ", 2),
        ];
        let r = open_paths_inner(&s, paths).unwrap();
        assert_eq!((r.opened.is_none(), r.added, r.ignored), (true, 3, 0));
    }

    #[test]
    fn open_paths_mixed_counts_ignored() {
        let d = TempDir::new().unwrap();
        let s = state();
        let pdf = d.path().join("b.pdf");
        std::fs::write(&pdf, "x").unwrap();
        let r = open_paths_inner(&s, vec![book(&d, "a.cbz", 2), pdf]).unwrap();
        assert_eq!(r.opened.unwrap().title, "a");
        assert_eq!(r.ignored, 1);
    }

    #[test]
    fn open_paths_without_cbz_ignores_all() {
        let d = TempDir::new().unwrap();
        let s = state();
        let pdf = d.path().join("notas.pdf");
        std::fs::write(&pdf, "x").unwrap();
        let r = open_paths_inner(&s, vec![pdf]).unwrap();
        assert_eq!((r.opened.is_none(), r.added, r.ignored), (true, 0, 1));
    }

    #[test]
    fn open_paths_rar_renamed_returns_not_a_zip_with_rar_flag() {
        let d = TempDir::new().unwrap();
        let s = state();
        let p = d.path().join("antigo.cbz");
        std::fs::write(&p, b"Rar!\x1a\x07\x00").unwrap();
        let e = open_paths_inner(&s, vec![p.clone()]).unwrap_err();
        assert_eq!((e.code, e.looks_like_rar), (ErrorCode::NotAZip, true));
        assert_eq!(e.path.as_deref(), Some(p.to_string_lossy().as_ref()));
    }

    #[test]
    fn open_paths_missing_cbz_is_not_found() {
        let d = TempDir::new().unwrap();
        let s = state();
        let e = open_paths_inner(&s, vec![d.path().join("typo.cbz")]).unwrap_err();
        assert_eq!(e.code, ErrorCode::NotFound);
    }

    #[test]
    fn opened_book_carries_its_path() {
        let d = TempDir::new().unwrap();
        let s = state();
        let p = book(&d, "a.cbz", 2);
        let b = open_paths_inner(&s, vec![p.clone()])
            .unwrap()
            .opened
            .unwrap();
        assert_eq!(b.path, p.to_string_lossy());
    }

    #[test]
    fn exit_closes_the_book_being_read() {
        let d = TempDir::new().unwrap();
        let s = state();
        let p = book(&d, "a.cbz", 5);
        let b = reopen(&s, &p);
        set_progress_inner(&s, b.id, 5).unwrap();
        on_exit(&s);
        assert_eq!(reopen(&s, &p).resume_page, 1, "finished on quit");
    }

    #[test]
    fn exit_after_close_does_nothing() {
        let d = TempDir::new().unwrap();
        let s = state();
        let p = book(&d, "a.cbz", 5);
        let b = reopen(&s, &p);
        set_progress_inner(&s, b.id, 3).unwrap();
        close_book_inner(&s, b.id, 3).unwrap();
        on_exit(&s);
        assert_eq!(reopen(&s, &p).resume_page, 3);
    }

    #[test]
    fn open_paths_reindexes_a_file_that_came_back() {
        let d = TempDir::new().unwrap();
        let s = state();
        let p = book(&d, "a.cbz", 5);
        reopen(&s, &p);
        std::fs::remove_file(&p).unwrap();
        assert_eq!(
            open_paths_inner(&s, vec![p.clone()]).unwrap_err().code,
            ErrorCode::NotFound
        );
        book(&d, "a.cbz", 7);
        assert_eq!(reopen(&s, &p).page_count, 7);
    }

    #[test]
    fn classify_says_what_open_paths_does() {
        let d = TempDir::new().unwrap();
        let pdf = d.path().join("y.pdf");
        std::fs::write(&pdf, "x").unwrap();
        let sub = d.path().join("pasta");
        std::fs::create_dir(&sub).unwrap();
        let (a, b) = (book(&d, "a.CBZ", 1), book(&d, "b.cbz", 1));
        for (paths, intent) in [
            (vec![a.clone()], OpenIntent::Open),
            (vec![a.clone(), sub.clone(), pdf.clone()], OpenIntent::Open),
            (vec![a.clone(), b.clone()], OpenIntent::Add),
            (
                vec![sub.clone(), pdf.clone()],
                OpenIntent::FoldersUnsupported,
            ),
            (vec![pdf.clone()], OpenIntent::Reject),
            (vec![], OpenIntent::Reject),
        ] {
            assert_eq!(classify(paths.clone()).0, intent, "{paths:?}");
            let r = open_paths_inner(&state(), paths).unwrap();
            assert_eq!(r.opened.is_some(), intent == OpenIntent::Open, "{intent:?}");
            assert_eq!(r.added > 0, intent == OpenIntent::Add, "{intent:?}");
        }
    }

    #[test]
    fn close_book_on_last_page_finishes() {
        let d = TempDir::new().unwrap();
        let s = state();
        let p = book(&d, "a.cbz", 5);
        let b = reopen(&s, &p);
        set_progress_inner(&s, b.id, 3).unwrap();
        close_book_inner(&s, b.id, 5).unwrap();
        assert_eq!(reopen(&s, &p).resume_page, 1);
    }

    #[test]
    fn book_settings_round_trip() {
        let d = TempDir::new().unwrap();
        let s = state();
        let p = book(&d, "a.cbz", 2);
        let b = reopen(&s, &p);
        let eff = set_book_settings_inner(
            &s,
            b.id,
            BookSettingsPatch {
                fit: Some(Fit::Width),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(eff.fit, Fit::Width);
        assert_eq!(reopen(&s, &p).settings.fit, Fit::Width);
        assert!(get_settings_inner(&s).unwrap().cover_alone);
    }
}
