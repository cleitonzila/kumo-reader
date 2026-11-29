pub mod commands;
pub mod dto;
pub mod os_open;
pub mod protocol;
pub mod state;
pub mod vocab;

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{Emitter, Manager};

use crate::commands::handlers;
use crate::state::AppState;
use crate::vocab::VocabState;
use crate::vocab::config::VocabConfig;
use crate::vocab::supervisor::{
    Launcher, RealLauncher, SOURCE_PROJECT, Supervisor, Timing, find_uv,
};

/// Release builds carry vocab-service as a bundle resource; debug builds use the source tree,
/// so edits to the service apply without rebuilding the app.
fn bundled_or_source(app: &tauri::App) -> PathBuf {
    if cfg!(debug_assertions) {
        return PathBuf::from(SOURCE_PROJECT);
    }
    app.path()
        .resource_dir()
        .map(|d| d.join("vocab-service"))
        .unwrap_or_else(|_| PathBuf::from(SOURCE_PROJECT))
}

/// Starts supervising vocab-service; it lives in `<data dir>/vocab`.
fn start_vocab(app: &tauri::App, data_dir: &std::path::Path) -> VocabState {
    let dir = data_dir.join("vocab");
    let port = VocabConfig::load(&VocabConfig::path(&dir)).service_port();
    let project = std::env::var_os("KUMO_VOCAB_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| bundled_or_source(app));
    let fake = std::env::var("KUMO_VOCAB_FAKE").is_ok_and(|v| v == "1");
    let launcher = find_uv(
        std::env::var_os("PATH").as_deref(),
        std::env::home_dir().as_deref(),
    )
    .map(|uv| Arc::new(RealLauncher::new(uv, project, dir.clone(), fake)) as Arc<dyn Launcher>);
    let handle = app.handle().clone();
    let supervisor = Supervisor::new(port, launcher, Timing::DEFAULT, move |status| {
        let _ = handle.emit("vocab-status", status);
    });
    supervisor.start();
    VocabState::new(dir, supervisor)
}

/// App data dir. E2e builds never use the user's: `KUMO_DATA_DIR`, or a temp dir.
fn data_dir(app: &tauri::App) -> tauri::Result<std::path::PathBuf> {
    #[cfg(feature = "e2e")]
    {
        let _ = app;
        Ok(std::env::var_os("KUMO_DATA_DIR")
            .map(Into::into)
            .unwrap_or_else(|| std::env::temp_dir().join("kumo-reader-e2e")))
    }
    #[cfg(not(feature = "e2e"))]
    {
        let dir = app.path().app_data_dir()?;
        if let Some(parent) = dir.parent() {
            state::adopt_old_data_dir(&dir, &parent.join(state::OLD_IDENTIFIER));
        }
        Ok(dir)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            os_open::handle_open_request(
                app,
                os_open::paths_from_args(&argv, std::path::Path::new(&cwd)),
            );
        }))
        // Size, position and maximized only: never relaunch in fullscreen.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        - tauri_plugin_window_state::StateFlags::FULLSCREEN,
                )
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .setup(|app| {
            let dir = data_dir(app)?;
            std::fs::create_dir_all(&dir)?;
            let (store, notice) = state::open_store(&dir.join("kumo.db"));
            app.manage(AppState::new(store, notice));
            let vocab_state = start_vocab(app, &dir);
            app.manage(vocab_state);
            if let Some(w) = app.get_webview_window("main") {
                os_open::ensure_on_screen(&w);
            }
            let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
            let cwd = std::env::current_dir().unwrap_or_default();
            os_open::handle_open_request(app.handle(), os_open::paths_from_args(&args, &cwd));
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("kumo", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let path = request.uri().path().to_string();
            tauri::async_runtime::spawn_blocking(move || {
                let state = app.state::<AppState>();
                responder.respond(protocol::serve(&state, &path));
            });
        })
        .invoke_handler(tauri::generate_handler![
            handlers::classify_paths,
            handlers::open_paths,
            handlers::set_progress,
            handlers::close_book,
            handlers::set_book_settings,
            handlers::get_settings,
            handlers::startup_notice,
            handlers::ui_ready,
            vocab::commands::handlers::vocab_status,
            vocab::commands::handlers::vocab_page,
            vocab::commands::handlers::vocab_translate,
            vocab::commands::handlers::vocab_add_name,
            vocab::commands::handlers::vocab_remove_name,
            vocab::commands::handlers::vocab_prefetch,
            vocab::commands::handlers::vocab_clear_prefetch,
            vocab::commands::handlers::vocab_retry,
            vocab::commands::handlers::vocab_get_ui,
            vocab::commands::handlers::vocab_update_ui,
        ]);
    #[cfg(feature = "e2e")]
    let builder = builder
        .plugin(tauri_plugin_wdio::init())
        .plugin(tauri_plugin_wdio_webdriver::init());
    builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            // Any way of quitting: keep the reading position, then stop vocab-service.
            tauri::RunEvent::Exit => {
                if let Some(state) = app.try_state::<AppState>() {
                    commands::on_exit(&state);
                }
                if let Some(vocab) = app.try_state::<VocabState>() {
                    vocab.supervisor.shutdown();
                }
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                let paths = urls
                    .into_iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .collect();
                os_open::handle_open_request(app, paths);
            }
            _ => {}
        });
}
