//! Opening files handed over by the OS: CLI arguments, a second instance,
//! and macOS "open document" events.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Emitter, Manager};

use crate::commands::open_paths_inner;
use crate::dto::BooksAdded;
use crate::state::AppState;

/// Extracts file paths from a process's arguments, skipping the binary and flags.
pub fn paths_from_args<S: AsRef<OsStr>>(args: &[S], cwd: &Path) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .map(|a| a.as_ref())
        .filter(|a| !a.as_encoded_bytes().starts_with(b"-"))
        .filter_map(|a| {
            if let Some(url) = a.to_str().filter(|s| s.starts_with("file://")) {
                tauri::Url::parse(url).ok()?.to_file_path().ok()
            } else {
                let p = PathBuf::from(a);
                Some(if p.is_absolute() { p } else { cwd.join(p) })
            }
        })
        .collect()
}

/// Opens paths in the running app, or queues them until the UI is ready so
/// no event is lost before React subscribes.
pub fn handle_open_request(app: &AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    let state = app.state::<AppState>();
    if let Some(pending) = state.pending_open.lock().unwrap().as_mut() {
        pending.extend(paths);
        return;
    }
    emit_open_result(app, &state, paths);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn emit_open_result(app: &AppHandle, state: &AppState, paths: Vec<PathBuf>) {
    match open_paths_inner(state, paths) {
        Ok(r) => {
            if let Some(book) = r.opened {
                let _ = app.emit("book-opened", book);
            }
            if r.added > 0 || r.ignored > 0 {
                let _ = app.emit(
                    "books-added",
                    BooksAdded {
                        added: r.added,
                        ignored: r.ignored,
                    },
                );
            }
        }
        Err(e) => {
            let _ = app.emit("open-failed", e);
        }
    }
}

pub fn ui_ready(app: &AppHandle) {
    let state = app.state::<AppState>();
    let pending = state.pending_open.lock().unwrap().take();
    if let Some(paths) = pending.filter(|p| !p.is_empty()) {
        emit_open_result(app, &state, paths);
    }
}

/// Centers the window when its restored position is off every monitor.
pub fn ensure_on_screen(window: &tauri::WebviewWindow) {
    let (Ok(pos), Ok(size), Ok(monitors)) = (
        window.outer_position(),
        window.outer_size(),
        window.available_monitors(),
    ) else {
        return;
    };
    let (cx, cy) = (
        pos.x + size.width as i32 / 2,
        pos.y + size.height as i32 / 2,
    );
    let visible = monitors.iter().any(|m| {
        let (mp, ms) = (m.position(), m.size());
        cx >= mp.x && cy >= mp.y && cx < mp.x + ms.width as i32 && cy < mp.y + ms.height as i32
    });
    if !visible {
        let _ = window.center();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[cfg(unix)]
    #[test]
    fn paths_from_args_skips_binary_and_flags() {
        let cwd = Path::new("/home/u");
        assert_eq!(
            paths_from_args(&s(&["kumo-app", "--flag", "-x", "a.cbz"]), cwd),
            [PathBuf::from("/home/u/a.cbz")]
        );
    }

    #[test]
    fn paths_from_args_keeps_absolute() {
        let abs = std::env::temp_dir().join("b.cbz");
        let got = paths_from_args(
            &s(&["kumo-app", abs.to_str().unwrap()]),
            Path::new("/elsewhere"),
        );
        assert_eq!(got, [abs]);
    }

    #[cfg(unix)]
    #[test]
    fn paths_from_args_decodes_file_urls() {
        let got = paths_from_args(&s(&["kumo-app", "file:///tmp/a%20b.cbz"]), Path::new("/x"));
        assert_eq!(got, [PathBuf::from("/tmp/a b.cbz")]);
    }

    #[cfg(unix)]
    #[test]
    fn paths_from_args_keeps_non_utf8_names() {
        use std::os::unix::ffi::OsStrExt;
        let raw = std::ffi::OsStr::from_bytes(b"/m/caf\xe9.cbz").to_os_string();
        let args = vec![std::ffi::OsString::from("kumo-app"), raw.clone()];
        assert_eq!(
            paths_from_args(&args, Path::new("/x")),
            [PathBuf::from(raw)]
        );
    }

    #[test]
    fn paths_from_args_empty_when_only_binary() {
        assert!(paths_from_args(&s(&["kumo-app"]), Path::new("/x")).is_empty());
    }
}
