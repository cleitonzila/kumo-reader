//! Vocab commands: the UI asks by book and page; Rust reads the page and talks to the service.

use std::future::Future;

use kumo_core::archive::{self, PageEntry};
use kumo_core::store::BookId;

use crate::state::AppState;
use crate::vocab::VocabState;
use crate::vocab::client::{VocabClient, page_hash};
use crate::vocab::config::VocabConfig;
use crate::vocab::dto::{
    VocabError, VocabPage, VocabStatus, VocabTranslation, VocabUiConfig, VocabUiPatch,
};

fn not_found() -> VocabError {
    VocabError::new(VocabError::NOT_FOUND, "book or page is not open")
}

fn read(path: &std::path::Path, page: &PageEntry) -> Result<Vec<u8>, VocabError> {
    archive::read_page(path, page).map_err(|e| VocabError::new("invalid_image", e.to_string()))
}

/// Sends page `page` of an open book to the service through `f`.
async fn with_page<'a, T, Fut>(
    state: &AppState,
    vocab: &'a VocabState,
    id: BookId,
    page: u32,
    f: impl FnOnce(&'a VocabClient, Vec<u8>) -> Fut,
) -> Result<T, VocabError>
where
    Fut: Future<Output = Result<T, VocabError>>,
{
    let (path, entry) = state.page(id, page).ok_or_else(not_found)?;
    vocab
        .supervisor
        .call(|c| async move { f(c, read(&path, &entry)?).await })
        .await
}

pub fn vocab_status_inner(vocab: &VocabState) -> VocabStatus {
    vocab.supervisor.status()
}

pub async fn vocab_page_inner(
    state: &AppState,
    vocab: &VocabState,
    id: BookId,
    page: u32,
) -> Result<VocabPage, VocabError> {
    with_page(state, vocab, id, page, |c, image| c.analyze(image)).await
}

/// English translation of the page's balloons.
pub async fn vocab_translate_inner(
    state: &AppState,
    vocab: &VocabState,
    id: BookId,
    page: u32,
) -> Result<VocabTranslation, VocabError> {
    with_page(state, vocab, id, page, |c, image| c.translate(image)).await
}

/// Marks `surface` as a character name.
pub async fn vocab_add_name_inner(vocab: &VocabState, surface: &str) -> Result<(), VocabError> {
    vocab.supervisor.call(|c| c.add_name(surface)).await
}

/// Rejects a detected name, or deletes one the reader marked.
pub async fn vocab_remove_name_inner(vocab: &VocabState, surface: &str) -> Result<(), VocabError> {
    vocab.supervisor.call(|c| c.remove_name(surface)).await
}

/// Queues pages `from_page..from_page + count` (clamped to the book) that the cache does not have.
pub async fn vocab_prefetch_inner(
    state: &AppState,
    vocab: &VocabState,
    id: BookId,
    from_page: u32,
    count: u32,
) -> Result<u32, VocabError> {
    let last = from_page.saturating_add(count.saturating_sub(1));
    let (path, entries) = state.pages(id, from_page, last).ok_or_else(not_found)?;
    if entries.is_empty() {
        return Ok(0);
    }
    vocab
        .supervisor
        .call(|c| async move {
            let mut images = Vec::new();
            for entry in &entries {
                // An unreadable page is reported when the reader reaches it, not here.
                let Ok(bytes) = read(&path, entry) else {
                    continue;
                };
                if c.cached_page(&page_hash(&bytes)).await?.is_none() {
                    images.push(bytes);
                }
            }
            // Each request replaces the queue: pages the reader has left are not worth analyzing.
            c.clear_prefetch().await?;
            if images.is_empty() {
                return Ok(0);
            }
            c.prefetch(images).await
        })
        .await
}

/// Nothing is queued while the service is not ready, so there is nothing to clear.
pub async fn vocab_clear_prefetch_inner(vocab: &VocabState) -> Result<u32, VocabError> {
    match vocab.supervisor.call(|c| c.clear_prefetch()).await {
        Err(e) if e.code == VocabError::MODELS_NOT_READY => Ok(0),
        r => r,
    }
}

pub fn vocab_get_ui_inner(vocab: &VocabState) -> VocabUiConfig {
    VocabConfig::load(&VocabConfig::path(&vocab.dir)).ui()
}

pub fn vocab_update_ui_inner(
    vocab: &VocabState,
    patch: VocabUiPatch,
) -> Result<VocabUiConfig, VocabError> {
    VocabConfig::update_ui(&VocabConfig::path(&vocab.dir), patch)
        .map_err(|e| VocabError::new("io_error", e.to_string()))
}

pub mod handlers {
    //! `#[tauri::command]` wrappers registered in `lib.rs`.
    use super::*;
    use tauri::State;

    #[tauri::command]
    pub fn vocab_status(vocab: State<'_, VocabState>) -> VocabStatus {
        vocab_status_inner(&vocab)
    }

    #[tauri::command]
    pub async fn vocab_page(
        state: State<'_, AppState>,
        vocab: State<'_, VocabState>,
        id: BookId,
        page: u32,
    ) -> Result<VocabPage, VocabError> {
        vocab_page_inner(&state, &vocab, id, page).await
    }

    #[tauri::command]
    pub async fn vocab_translate(
        state: State<'_, AppState>,
        vocab: State<'_, VocabState>,
        id: BookId,
        page: u32,
    ) -> Result<VocabTranslation, VocabError> {
        vocab_translate_inner(&state, &vocab, id, page).await
    }

    #[tauri::command]
    pub async fn vocab_add_name(
        vocab: State<'_, VocabState>,
        surface: String,
    ) -> Result<(), VocabError> {
        vocab_add_name_inner(&vocab, &surface).await
    }

    #[tauri::command]
    pub async fn vocab_remove_name(
        vocab: State<'_, VocabState>,
        surface: String,
    ) -> Result<(), VocabError> {
        vocab_remove_name_inner(&vocab, &surface).await
    }

    #[tauri::command]
    pub async fn vocab_prefetch(
        state: State<'_, AppState>,
        vocab: State<'_, VocabState>,
        id: BookId,
        from_page: u32,
        count: u32,
    ) -> Result<u32, VocabError> {
        vocab_prefetch_inner(&state, &vocab, id, from_page, count).await
    }

    #[tauri::command]
    pub async fn vocab_clear_prefetch(vocab: State<'_, VocabState>) -> Result<u32, VocabError> {
        vocab_clear_prefetch_inner(&vocab).await
    }

    #[tauri::command]
    pub fn vocab_retry(vocab: State<'_, VocabState>) {
        vocab.supervisor.retry();
    }

    #[tauri::command]
    pub fn vocab_get_ui(vocab: State<'_, VocabState>) -> VocabUiConfig {
        vocab_get_ui_inner(&vocab)
    }

    #[tauri::command]
    pub fn vocab_update_ui(
        vocab: State<'_, VocabState>,
        patch: VocabUiPatch,
    ) -> Result<VocabUiConfig, VocabError> {
        vocab_update_ui_inner(&vocab, patch)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::open_paths_inner;
    use crate::vocab::dto::ServiceState;
    use crate::vocab::supervisor::{Supervisor, Timing};
    use crate::vocab::testutil::{PAGE_JSON, Seen, fake_service};
    use kumo_core::fixtures::{CbzBuilder, png};
    use kumo_core::store::Store;
    use std::sync::{Arc, Mutex};
    use tauri::async_runtime::block_on;
    use tempfile::TempDir;

    /// A book whose pages all differ, so their hashes differ.
    fn open_book(dir: &TempDir, pages: u32) -> (AppState, BookId) {
        let p = dir.path().join("Saga.cbz");
        let mut b = CbzBuilder::new();
        for i in 1..=pages {
            b = b.stored(&format!("{i:02}.png"), png(i + 1, 3));
        }
        b.write(&p);
        let s = AppState::new(Store::open_in_memory().unwrap(), None);
        let id = open_paths_inner(&s, vec![p]).unwrap().opened.unwrap().id;
        (s, id)
    }

    fn page_bytes(s: &AppState, id: BookId, n: u32) -> Vec<u8> {
        let open = s.open.lock().unwrap();
        let e = open.get(&id).unwrap();
        kumo_core::archive::read_page(&e.path, &e.index.pages[n as usize - 1]).unwrap()
    }

    fn vocab(dir: &TempDir, port: u16, state: ServiceState) -> VocabState {
        let sup = Supervisor::new(port, None, Timing::DEFAULT, |_| {});
        sup.set_status_for_test(VocabStatus {
            state,
            ..Default::default()
        });
        VocabState::new(dir.path().join("vocab"), sup)
    }

    #[test]
    fn vocab_page_sends_the_open_book_page() {
        let d = TempDir::new().unwrap();
        let (s, id) = open_book(&d, 3);
        let expected = page_bytes(&s, id, 2);
        let got: Arc<Mutex<Vec<u8>>> = Arc::default();
        let g = got.clone();
        let port = fake_service(Arc::new(move |seen: &Seen| {
            *g.lock().unwrap() = seen.body.clone();
            (200, PAGE_JSON.into())
        }));
        let v = vocab(&d, port, ServiceState::Ready);
        let page = block_on(vocab_page_inner(&s, &v, id, 2)).unwrap();
        assert_eq!(page.words[0].lemma, "死ぬ");
        let body = got.lock().unwrap().clone();
        assert!(
            body.windows(expected.len())
                .any(|w| w == expected.as_slice())
        );
    }

    #[test]
    fn vocab_page_for_closed_book_is_not_found() {
        let d = TempDir::new().unwrap();
        let (s, _) = open_book(&d, 3);
        let v = vocab(&d, 1, ServiceState::Ready);
        let e = block_on(vocab_page_inner(&s, &v, 999, 1)).unwrap_err();
        assert_eq!(e.code, "not_found");
        let e = block_on(vocab_page_inner(&s, &v, 1, 99)).unwrap_err();
        assert_eq!(e.code, "not_found");
    }

    #[test]
    fn vocab_page_before_ready_skips_http() {
        let d = TempDir::new().unwrap();
        let (s, id) = open_book(&d, 3);
        let calls = Arc::new(Mutex::new(0));
        let c = calls.clone();
        let port = fake_service(Arc::new(move |_: &Seen| {
            *c.lock().unwrap() += 1;
            (200, PAGE_JSON.into())
        }));
        let v = vocab(&d, port, ServiceState::Loading);
        let e = block_on(vocab_page_inner(&s, &v, id, 1)).unwrap_err();
        assert_eq!(e.code, "models_not_ready");
        assert_eq!(*calls.lock().unwrap(), 0);
    }

    #[test]
    fn analyze_error_is_reported_not_panicked() {
        let d = TempDir::new().unwrap();
        let (s, id) = open_book(&d, 3);
        let port = fake_service(Arc::new(|_: &Seen| {
            (
                500,
                r#"{"error":"analysis_failed","message":"MPS out of memory"}"#.into(),
            )
        }));
        let v = vocab(&d, port, ServiceState::Ready);
        let e = block_on(vocab_page_inner(&s, &v, id, 1)).unwrap_err();
        assert_eq!(e.code, "analysis_failed");
    }

    #[test]
    fn prefetch_clamps_and_skips_cached() {
        let d = TempDir::new().unwrap();
        let (s, id) = open_book(&d, 10);
        let cached = page_hash(&page_bytes(&s, id, 9));
        let sent = Arc::new(Mutex::new(0usize));
        let sent2 = sent.clone();
        let port = fake_service(Arc::new(move |seen: &Seen| match seen.method.as_str() {
            "GET" if seen.url.starts_with(&format!("/pages/{cached}")) => (200, PAGE_JSON.into()),
            "GET" => (404, r#"{"error":"not_found","message":""}"#.into()),
            "DELETE" => (200, r#"{"cleared": 0}"#.into()),
            _ => {
                let n = String::from_utf8_lossy(&seen.body)
                    .matches("name=\"images\"")
                    .count();
                *sent2.lock().unwrap() = n;
                (202, format!(r#"{{"queued": {n}}}"#))
            }
        }));
        let v = vocab(&d, port, ServiceState::Ready);
        let queued = block_on(vocab_prefetch_inner(&s, &v, id, 9, 5)).unwrap();
        assert_eq!(queued, 1);
        assert_eq!(*sent.lock().unwrap(), 1, "only page 10 is sent");
        assert_eq!(
            block_on(vocab_prefetch_inner(&s, &v, id, 11, 5)).unwrap(),
            0
        );
    }

    #[test]
    fn prefetch_replaces_the_queue() {
        let d = TempDir::new().unwrap();
        let (s, id) = open_book(&d, 10);
        let calls: Arc<Mutex<Vec<String>>> = Arc::default();
        let c = calls.clone();
        let port = fake_service(Arc::new(move |seen: &Seen| {
            c.lock().unwrap().push(seen.method.clone());
            match seen.method.as_str() {
                "GET" => (404, r#"{"error":"not_found","message":""}"#.into()),
                "DELETE" => (200, r#"{"cleared": 4}"#.into()),
                _ => (202, r#"{"queued": 2}"#.into()),
            }
        }));
        let v = vocab(&d, port, ServiceState::Ready);
        block_on(vocab_prefetch_inner(&s, &v, id, 3, 2)).unwrap();
        let calls = calls.lock().unwrap().clone();
        let delete = calls
            .iter()
            .position(|m| m == "DELETE")
            .expect("queue cleared");
        let post = calls.iter().position(|m| m == "POST").unwrap();
        assert!(delete < post, "{calls:?}");
    }

    #[test]
    fn get_ui_tells_where_the_config_file_is() {
        let d = TempDir::new().unwrap();
        let v = vocab(&d, 1, ServiceState::Ready);
        assert!(
            vocab_get_ui_inner(&v)
                .config_path
                .ends_with("vocab-config.json")
        );
    }

    #[test]
    fn update_ui_persists() {
        let d = TempDir::new().unwrap();
        let v = vocab(&d, 1, ServiceState::Ready);
        let ui = vocab_update_ui_inner(
            &v,
            VocabUiPatch {
                panel_open: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(ui.panel_open);
        assert!(vocab_get_ui_inner(&v).panel_open);
    }

    #[test]
    fn vocab_translate_sends_the_open_book_page() {
        let d = TempDir::new().unwrap();
        let (s, id) = open_book(&d, 3);
        let expected = page_bytes(&s, id, 3);
        let got: Arc<Mutex<(String, Vec<u8>)>> = Arc::default();
        let g = got.clone();
        let port = fake_service(Arc::new(move |seen: &Seen| {
            *g.lock().unwrap() = (seen.url.clone(), seen.body.clone());
            (
                200,
                r#"{"page_hash": "x", "translations": {"b0": "Hi"}}"#.into(),
            )
        }));
        let v = vocab(&d, port, ServiceState::Ready);
        let t = block_on(vocab_translate_inner(&s, &v, id, 3)).unwrap();
        assert_eq!(t.translations["b0"], "Hi");
        let (url, body) = got.lock().unwrap().clone();
        assert_eq!(url, "/pages/translate");
        assert!(
            body.windows(expected.len())
                .any(|w| w == expected.as_slice())
        );
    }
}
