//! Lifecycle of vocab-service: find uv, install, launch, watch, restart once, stop.

use std::ffi::OsStr;
use std::future::Future;
use std::io::{BufRead, BufReader};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex, mpsc};
use std::time::{Duration, Instant};

use tauri::async_runtime::block_on;

use crate::vocab::client::{Health, VocabClient};
use crate::vocab::dto::{ServiceState, VocabError, VocabReason, VocabStatus};

#[derive(Debug, Clone, Copy)]
pub struct Timing {
    /// /health polling while the service starts.
    pub poll: Duration,
    /// /health polling once ready.
    pub monitor: Duration,
}

impl Timing {
    pub const DEFAULT: Timing = Timing {
        poll: Duration::from_millis(500),
        monitor: Duration::from_secs(2),
    };
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstallError {
    pub offline: bool,
    pub detail: String,
}

pub trait ServiceProcess: Send {
    fn has_exited(&mut self) -> bool;
    fn stop(&mut self);
}

pub trait Launcher: Send + Sync {
    /// Prepares the Python environment; blocking.
    fn install(&self) -> Result<(), InstallError>;
    fn launch(&self, port: u16) -> std::io::Result<Box<dyn ServiceProcess>>;
    /// Aborts a running `install` (app quitting).
    fn cancel(&self);
}

const UV_EXE: &str = if cfg!(windows) { "uv.exe" } else { "uv" };

/// First `uv` in PATH, then the usual install locations.
pub fn find_uv(path_var: Option<&OsStr>, home: Option<&Path>) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = path_var
        .map(|p| std::env::split_paths(p).collect())
        .unwrap_or_default();
    if let Some(h) = home {
        dirs.push(h.join(".local").join("bin"));
        dirs.push(h.join(".cargo").join("bin"));
    }
    if !cfg!(windows) {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
    }
    dirs.into_iter()
        .map(|d| d.join(UV_EXE))
        .find(|c| c.is_file())
}

fn port_open(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

enum Probe {
    Free,
    Ours,
    Foreign,
}

fn probe_port(client: &VocabClient, port: u16) -> Probe {
    if !port_open(port) {
        return Probe::Free;
    }
    match block_on(client.health()) {
        Ok(h) if h.service == "kumo-vocab" => Probe::Ours,
        _ => Probe::Foreign,
    }
}

/// A kumo-vocab that was already running (left by another instance): it is not ours to
/// stop, and it is alive while its port accepts connections.
struct Adopted {
    port: u16,
}

impl ServiceProcess for Adopted {
    fn has_exited(&mut self) -> bool {
        !port_open(self.port)
    }

    fn stop(&mut self) {}
}

fn mirror(h: &Health) -> VocabStatus {
    VocabStatus {
        state: h.state,
        reason: h.reason,
        device: h.device.clone(),
        translation: h.translation.as_ref().map(|t| t.state),
        translation_reason: h.translation.as_ref().and_then(|t| t.reason),
    }
}

fn unavailable(reason: VocabReason) -> VocabStatus {
    VocabStatus {
        state: ServiceState::Unavailable,
        reason: Some(reason),
        ..Default::default()
    }
}

enum Outcome {
    Unavailable,
    Crashed,
    Shutdown,
}

#[derive(Default)]
struct Shared {
    status: Option<VocabStatus>,
    child: Option<Box<dyn ServiceProcess>>,
    start_requested: bool,
    wake: bool,
    shutdown: bool,
}

type StatusFn = Box<dyn Fn(&VocabStatus) + Send + Sync>;

pub struct Supervisor {
    client: VocabClient,
    port: u16,
    launcher: Option<Arc<dyn Launcher>>,
    timing: Timing,
    on_status: StatusFn,
    shared: Mutex<Shared>,
    cond: Condvar,
    done: Mutex<Option<mpsc::Receiver<()>>>,
}

impl Supervisor {
    /// `launcher: None` means uv was not found.
    pub fn new(
        port: u16,
        launcher: Option<Arc<dyn Launcher>>,
        timing: Timing,
        on_status: impl Fn(&VocabStatus) + Send + Sync + 'static,
    ) -> Arc<Self> {
        Arc::new(Self {
            client: VocabClient::new(port),
            port,
            launcher,
            timing,
            on_status: Box::new(on_status),
            shared: Mutex::new(Shared::default()),
            cond: Condvar::new(),
            done: Mutex::new(None),
        })
    }

    /// Runs `f` against the service when it is ready. A failure to reach it makes the
    /// watch loop check the service now instead of at its next tick.
    pub async fn call<'a, T, Fut>(
        &'a self,
        f: impl FnOnce(&'a VocabClient) -> Fut,
    ) -> Result<T, VocabError>
    where
        Fut: Future<Output = Result<T, VocabError>>,
    {
        let state = self.status().state;
        if state != ServiceState::Ready {
            return Err(VocabError::new(
                VocabError::MODELS_NOT_READY,
                format!("models are not ready ({state:?})"),
            ));
        }
        let result = f(&self.client).await;
        if result
            .as_ref()
            .is_err_and(|e| e.code == VocabError::UNREACHABLE)
        {
            self.report_unreachable();
        }
        result
    }

    pub fn status(&self) -> VocabStatus {
        self.shared
            .lock()
            .unwrap()
            .status
            .clone()
            .unwrap_or_default()
    }

    /// Starts the worker thread and the first bring-up. Call once.
    pub fn start(self: &Arc<Self>) {
        self.shared.lock().unwrap().start_requested = true;
        let (tx, rx) = mpsc::channel();
        *self.done.lock().unwrap() = Some(rx);
        let me = self.clone();
        std::thread::Builder::new()
            .name("vocab-supervisor".into())
            .spawn(move || {
                me.run();
                let _ = tx.send(());
            })
            .expect("spawn supervisor thread");
    }

    /// Starts again after `unavailable`; ignored in any other state.
    pub fn retry(&self) {
        let mut g = self.shared.lock().unwrap();
        if g.status
            .as_ref()
            .is_some_and(|s| s.state == ServiceState::Unavailable)
        {
            g.start_requested = true;
            self.cond.notify_all();
        }
    }

    /// A command could not reach the service: check it now.
    fn report_unreachable(&self) {
        self.shared.lock().unwrap().wake = true;
        self.cond.notify_all();
    }

    /// Stops our child (never an adopted service) and the worker. Called on app exit.
    pub fn shutdown(&self) {
        let child = {
            let mut g = self.shared.lock().unwrap();
            g.shutdown = true;
            self.cond.notify_all();
            g.child.take()
        };
        if let Some(l) = &self.launcher {
            l.cancel();
        }
        if let Some(mut c) = child {
            c.stop();
        }
        if let Some(rx) = self.done.lock().unwrap().take() {
            let _ = rx.recv_timeout(Duration::from_secs(1));
        }
    }

    #[cfg(test)]
    pub fn set_status_for_test(&self, st: VocabStatus) {
        self.set(st);
    }

    fn set(&self, st: VocabStatus) {
        let changed = {
            let mut g = self.shared.lock().unwrap();
            let changed = g.status.as_ref() != Some(&st);
            if changed {
                g.status = Some(st.clone());
            }
            changed
        };
        if changed {
            log::info!("vocab status: {:?} {:?}", st.state, st.reason);
            (self.on_status)(&st);
        }
    }

    fn is_shutdown(&self) -> bool {
        self.shared.lock().unwrap().shutdown
    }

    /// Sleeps up to `d`, or until shutdown or a wake, which it consumes. True when shutting down.
    fn sleep(&self, d: Duration) -> bool {
        let g = self.shared.lock().unwrap();
        let (mut g, _) = self
            .cond
            .wait_timeout_while(g, d, |g| !g.shutdown && !g.wake)
            .unwrap();
        g.wake = false;
        g.shutdown
    }

    fn run(&self) {
        loop {
            {
                let g = self.shared.lock().unwrap();
                let mut g = self
                    .cond
                    .wait_while(g, |g| !g.start_requested && !g.shutdown)
                    .unwrap();
                if g.shutdown {
                    break;
                }
                g.start_requested = false;
            }
            let mut crashes = 0;
            loop {
                let outcome = self.bring_up();
                self.drop_child();
                match outcome {
                    Outcome::Shutdown => return,
                    Outcome::Crashed => {
                        crashes += 1;
                        if crashes > 1 {
                            self.set(unavailable(VocabReason::Crashed));
                            break;
                        }
                    }
                    // A service that gave up (offline first run, broken model) only answers /health:
                    // it was stopped so that retry starts a fresh one instead of adopting it.
                    Outcome::Unavailable => break,
                }
            }
        }
    }

    fn drop_child(&self) {
        let child = self.shared.lock().unwrap().child.take();
        if let Some(mut c) = child {
            c.stop();
        }
    }

    fn bring_up(&self) -> Outcome {
        self.set(VocabStatus::default());
        let child: Box<dyn ServiceProcess> = match probe_port(&self.client, self.port) {
            Probe::Foreign => {
                self.set(unavailable(VocabReason::PortBusy));
                return Outcome::Unavailable;
            }
            Probe::Ours => Box::new(Adopted { port: self.port }),
            Probe::Free => {
                let Some(launcher) = self.launcher.clone() else {
                    self.set(unavailable(VocabReason::UvMissing));
                    return Outcome::Unavailable;
                };
                self.set(VocabStatus {
                    state: ServiceState::Installing,
                    ..Default::default()
                });
                let installed = launcher.install();
                if self.is_shutdown() {
                    return Outcome::Shutdown;
                }
                if let Err(e) = installed {
                    log::error!("vocab install failed: {}", e.detail);
                    let reason = if e.offline {
                        VocabReason::OfflineFirstRun
                    } else {
                        VocabReason::InstallFailed
                    };
                    self.set(unavailable(reason));
                    return Outcome::Unavailable;
                }
                match launcher.launch(self.port) {
                    Ok(c) => c,
                    Err(e) => {
                        log::error!("vocab launch failed: {e}");
                        return Outcome::Crashed;
                    }
                }
            }
        };
        {
            let mut g = self.shared.lock().unwrap();
            if g.shutdown {
                drop(g);
                let mut child = child;
                child.stop();
                return Outcome::Shutdown;
            }
            g.child = Some(child);
        }
        self.watch()
    }

    /// Mirrors /health until the service dies, gives up, or the app quits.
    fn watch(&self) -> Outcome {
        loop {
            if self.child_exited() {
                return Outcome::Crashed;
            }
            if let Ok(h) = block_on(self.client.health()) {
                self.set(mirror(&h));
                if h.state == ServiceState::Unavailable {
                    return Outcome::Unavailable;
                }
            }
            let pause = if self.status().state == ServiceState::Ready {
                self.timing.monitor
            } else {
                self.timing.poll
            };
            if self.sleep(pause) {
                return Outcome::Shutdown;
            }
        }
    }

    fn child_exited(&self) -> bool {
        let mut g = self.shared.lock().unwrap();
        g.child.as_mut().is_some_and(|c| c.has_exited())
    }
}

/// vocab-service in the source tree, used by debug builds and tests.
pub const SOURCE_PROJECT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vocab-service");

/// Runs vocab-service through uv.
pub struct RealLauncher {
    uv: PathBuf,
    project_dir: PathBuf,
    data_dir: PathBuf,
    fake: bool,
    installing: Mutex<Option<Child>>,
}

impl RealLauncher {
    pub fn new(uv: PathBuf, project_dir: PathBuf, data_dir: PathBuf, fake: bool) -> Self {
        Self {
            uv,
            project_dir,
            data_dir,
            fake,
            installing: Mutex::new(None),
        }
    }

    fn command(&self) -> Command {
        let mut c = Command::new(&self.uv);
        c.env("UV_PROJECT_ENVIRONMENT", self.data_dir.join("venv"));
        // A GUI app spawning a console program gets a console window on Windows unless it asks
        // for none.
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            c.creation_flags(CREATE_NO_WINDOW);
        }
        c
    }
}

fn looks_offline(stderr: &str) -> bool {
    let s = stderr.to_ascii_lowercase();
    ["failed to fetch", "dns", "network", "connect", "offline"]
        .iter()
        .any(|k| s.contains(k))
}

fn log_lines(stream: impl std::io::Read + Send + 'static) {
    std::thread::spawn(move || {
        for line in BufReader::new(stream).lines().map_while(Result::ok) {
            log::info!("vocab: {line}");
        }
    });
}

impl Launcher for RealLauncher {
    fn install(&self) -> Result<(), InstallError> {
        let err = |detail: String| InstallError {
            offline: false,
            detail,
        };
        std::fs::create_dir_all(&self.data_dir).map_err(|e| err(e.to_string()))?;
        let mut child = self
            .command()
            .args(["sync", "--frozen", "--no-dev", "--project"])
            .arg(&self.project_dir)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| err(e.to_string()))?;
        let stderr = child.stderr.take().expect("piped stderr");
        let collected = std::thread::spawn(move || {
            let mut out = String::new();
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                log::info!("vocab install: {line}");
                out.push_str(&line);
                out.push('\n');
            }
            out
        });
        *self.installing.lock().unwrap() = Some(child);
        let status = loop {
            let mut g = self.installing.lock().unwrap();
            let Some(c) = g.as_mut() else {
                return Err(err("cancelled".into()));
            };
            if let Some(st) = c.try_wait().map_err(|e| err(e.to_string()))? {
                g.take();
                break st;
            }
            drop(g);
            std::thread::sleep(Duration::from_millis(100));
        };
        let text = collected.join().unwrap_or_default();
        if status.success() {
            Ok(())
        } else {
            Err(InstallError {
                offline: looks_offline(&text),
                detail: text,
            })
        }
    }

    fn launch(&self, port: u16) -> std::io::Result<Box<dyn ServiceProcess>> {
        let mut cmd = self.command();
        cmd.args(["run", "--frozen", "--no-sync", "--project"])
            .arg(&self.project_dir)
            .args(["kumo-vocab", "--data-dir"])
            .arg(&self.data_dir)
            .args(["--port", &port.to_string(), "--exit-on-stdin-close"]);
        if self.fake {
            cmd.arg("--fake");
        }
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        log_lines(child.stdout.take().expect("piped stdout"));
        log_lines(child.stderr.take().expect("piped stderr"));
        let stdin = child.stdin.take();
        Ok(Box::new(RealProcess { child, stdin }))
    }

    fn cancel(&self) {
        if let Some(mut c) = self.installing.lock().unwrap().take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
}

struct RealProcess {
    child: Child,
    stdin: Option<ChildStdin>,
}

/// How long a stopped child gets after its stdin closes.
const STOP_GRACE: Duration = Duration::from_secs(3);

impl ServiceProcess for RealProcess {
    fn has_exited(&mut self) -> bool {
        !matches!(self.child.try_wait(), Ok(None))
    }

    fn stop(&mut self) {
        drop(self.stdin.take()); // the service exits when its stdin closes
        let end = Instant::now() + STOP_GRACE;
        while Instant::now() < end {
            if !matches!(self.child.try_wait(), Ok(None)) {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Drop for RealProcess {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            self.stop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vocab::dto::TranslationState;
    use crate::vocab::testutil::health_json;
    use std::collections::VecDeque;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::mpsc;

    const FAST: Timing = Timing {
        poll: Duration::from_millis(20),
        monitor: Duration::from_millis(40),
    };

    fn free_port() -> u16 {
        std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port()
    }

    /// A fake service process: an HTTP server on `port` whose /health state the test sets.
    struct FakeProcState {
        exited: AtomicBool,
        stopped: AtomicBool,
        server: Mutex<Option<Arc<tiny_http::Server>>>,
    }

    impl FakeProcState {
        fn close(&self) {
            if let Some(s) = self.server.lock().unwrap().take() {
                s.unblock();
            }
        }
    }

    struct FakeProcess(Arc<FakeProcState>);

    impl ServiceProcess for FakeProcess {
        fn has_exited(&mut self) -> bool {
            self.0.exited.load(Ordering::SeqCst)
        }
        fn stop(&mut self) {
            self.0.stopped.store(true, Ordering::SeqCst);
            self.0.close();
        }
    }

    /// Like a real process exit: the port is closed before the exit is observable.
    fn crash(p: &FakeProcState, port: u16) {
        p.close();
        let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
        for _ in 0..200 {
            if std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(20)).is_err() {
                break;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        p.exited.store(true, Ordering::SeqCst);
    }

    struct FakeLauncher {
        state: Arc<Mutex<String>>,
        translation: Arc<Mutex<Option<String>>>,
        installs: Mutex<VecDeque<Result<(), InstallError>>>,
        block_install: Mutex<Option<mpsc::Receiver<()>>>,
        release: Mutex<Option<mpsc::Sender<()>>>,
        cancelled: AtomicBool,
        launches: AtomicUsize,
        health_calls: Arc<AtomicUsize>,
        procs: Mutex<Vec<Arc<FakeProcState>>>,
    }

    impl FakeLauncher {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                state: Arc::new(Mutex::new("loading".into())),
                translation: Arc::new(Mutex::new(None)),
                installs: Mutex::new(VecDeque::new()),
                block_install: Mutex::new(None),
                release: Mutex::new(None),
                cancelled: AtomicBool::new(false),
                launches: AtomicUsize::new(0),
                health_calls: Arc::default(),
                procs: Mutex::new(Vec::new()),
            })
        }
        fn set_state(&self, s: &str) {
            *self.state.lock().unwrap() = s.into();
        }
        fn set_translation(&self, s: &str) {
            *self.translation.lock().unwrap() = Some(s.into());
        }
        fn last(&self) -> Arc<FakeProcState> {
            self.procs.lock().unwrap().last().unwrap().clone()
        }
    }

    impl Launcher for FakeLauncher {
        fn install(&self) -> Result<(), InstallError> {
            if let Some(rx) = self.block_install.lock().unwrap().take() {
                let _ = rx.recv(); // released by cancel() dropping the sender side
            }
            self.installs.lock().unwrap().pop_front().unwrap_or(Ok(()))
        }
        fn launch(&self, port: u16) -> std::io::Result<Box<dyn ServiceProcess>> {
            self.launches.fetch_add(1, Ordering::SeqCst);
            let server = Arc::new(tiny_http::Server::http(("127.0.0.1", port)).unwrap());
            let (srv, state) = (server.clone(), self.state.clone());
            let (translation, calls) = (self.translation.clone(), self.health_calls.clone());
            std::thread::spawn(move || {
                for req in srv.incoming_requests() {
                    calls.fetch_add(1, Ordering::SeqCst);
                    let body = health_json(
                        &state.lock().unwrap(),
                        translation.lock().unwrap().as_deref(),
                    );
                    let _ = req.respond(tiny_http::Response::from_string(body));
                }
            });
            let p = Arc::new(FakeProcState {
                exited: AtomicBool::new(false),
                stopped: AtomicBool::new(false),
                server: Mutex::new(Some(server)),
            });
            self.procs.lock().unwrap().push(p.clone());
            Ok(Box::new(FakeProcess(p)))
        }
        fn cancel(&self) {
            self.cancelled.store(true, Ordering::SeqCst);
            self.release.lock().unwrap().take();
        }
    }

    type Seen = Arc<Mutex<Vec<String>>>;

    fn supervisor(port: u16, launcher: Option<Arc<FakeLauncher>>) -> (Arc<Supervisor>, Seen) {
        let seen: Seen = Arc::new(Mutex::new(Vec::new()));
        let s2 = seen.clone();
        let sup = Supervisor::new(
            port,
            launcher.map(|l| l as Arc<dyn Launcher>),
            FAST,
            move |st: &VocabStatus| s2.lock().unwrap().push(label(st)),
        );
        (sup, seen)
    }

    /// `state` or `state/reason`, as the service spells them.
    fn label(st: &VocabStatus) -> String {
        let name = |v: serde_json::Value| v.as_str().unwrap().to_owned();
        let state = name(serde_json::to_value(st.state).unwrap());
        match st.reason {
            Some(r) => format!("{state}/{}", name(serde_json::to_value(r).unwrap())),
            None => state,
        }
    }

    fn wait_for(sup: &Supervisor, want: &str) {
        let end = std::time::Instant::now() + Duration::from_secs(5);
        while std::time::Instant::now() < end {
            if label(&sup.status()) == want {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("never reached {want}; now {:?}", sup.status());
    }

    #[test]
    fn find_uv_prefers_path_over_known_dirs() {
        let path_dir = tempfile::TempDir::new().unwrap();
        let home = tempfile::TempDir::new().unwrap();
        let local = home.path().join(".local").join("bin");
        std::fs::create_dir_all(&local).unwrap();
        std::fs::write(local.join(UV_EXE), "").unwrap();
        let path = std::env::join_paths([path_dir.path()]).unwrap();
        assert_eq!(
            find_uv(Some(&path), Some(home.path())),
            Some(local.join(UV_EXE))
        );
        std::fs::write(path_dir.path().join(UV_EXE), "").unwrap();
        assert_eq!(
            find_uv(Some(&path), Some(home.path())),
            Some(path_dir.path().join(UV_EXE))
        );
    }

    #[test]
    fn foreign_listener_is_port_busy() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for s in listener.incoming() {
                use std::io::Write;
                let _ = s.unwrap().write_all(b"garbage\r\n\r\n");
            }
        });
        let launcher = FakeLauncher::new();
        let (sup, _) = supervisor(port, Some(launcher.clone()));
        sup.start();
        wait_for(&sup, "unavailable/port_busy");
        assert_eq!(launcher.launches.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn adopts_running_kumo_vocab_without_launching() {
        let port = free_port();
        let other = FakeLauncher::new();
        other.set_state("ready");
        let _running = other.launch(port).unwrap();
        let launcher = FakeLauncher::new();
        let (sup, _) = supervisor(port, Some(launcher.clone()));
        sup.start();
        wait_for(&sup, "ready");
        assert_eq!(launcher.launches.load(Ordering::SeqCst), 0);
        sup.shutdown();
        assert!(
            !other.last().stopped.load(Ordering::SeqCst),
            "an adopted service is never stopped"
        );
    }

    #[test]
    fn uv_missing_reports_unavailable() {
        let (sup, _) = supervisor(free_port(), None);
        sup.start();
        wait_for(&sup, "unavailable/uv_missing");
    }

    #[test]
    fn offline_install_reports_offline_first_run() {
        let port = free_port();
        let launcher = FakeLauncher::new();
        launcher
            .installs
            .lock()
            .unwrap()
            .push_back(Err(InstallError {
                offline: true,
                detail: "dns".into(),
            }));
        let (sup, _) = supervisor(port, Some(launcher));
        sup.start();
        wait_for(&sup, "unavailable/offline_first_run");
    }

    #[test]
    fn failed_install_reports_install_failed() {
        let port = free_port();
        let launcher = FakeLauncher::new();
        launcher
            .installs
            .lock()
            .unwrap()
            .push_back(Err(InstallError {
                offline: false,
                detail: "x".into(),
            }));
        let (sup, _) = supervisor(port, Some(launcher));
        sup.start();
        wait_for(&sup, "unavailable/install_failed");
    }

    #[test]
    fn mirrors_service_states_until_ready() {
        let port = free_port();
        let launcher = FakeLauncher::new();
        launcher.set_state("downloading_models");
        let (sup, seen) = supervisor(port, Some(launcher.clone()));
        sup.start();
        wait_for(&sup, "downloading_models");
        launcher.set_state("loading");
        wait_for(&sup, "loading");
        launcher.set_state("ready");
        wait_for(&sup, "ready");
        assert_eq!(sup.status().device.as_deref(), Some("mps"));
        assert_eq!(
            *seen.lock().unwrap(),
            vec![
                "starting",
                "installing",
                "downloading_models",
                "loading",
                "ready"
            ]
        );
        sup.shutdown();
    }

    #[test]
    fn crash_restarts_once_then_reports_crashed_until_retry() {
        let port = free_port();
        let launcher = FakeLauncher::new();
        launcher.set_state("ready");
        let (sup, _) = supervisor(port, Some(launcher.clone()));
        sup.start();
        wait_for(&sup, "ready");
        crash(&launcher.last(), port);
        let end = std::time::Instant::now() + Duration::from_secs(5);
        while launcher.launches.load(Ordering::SeqCst) < 2 && std::time::Instant::now() < end {
            std::thread::sleep(Duration::from_millis(10));
        }
        wait_for(&sup, "ready");
        assert_eq!(launcher.launches.load(Ordering::SeqCst), 2);
        crash(&launcher.last(), port);
        wait_for(&sup, "unavailable/crashed");
        assert_eq!(launcher.launches.load(Ordering::SeqCst), 2);
        sup.retry();
        wait_for(&sup, "ready");
        assert_eq!(launcher.launches.load(Ordering::SeqCst), 3);
        sup.shutdown();
    }

    #[test]
    fn retry_after_service_unavailable_relaunches() {
        let port = free_port();
        let launcher = FakeLauncher::new();
        launcher.set_state("unavailable");
        let (sup, _) = supervisor(port, Some(launcher.clone()));
        sup.start();
        wait_for(&sup, "unavailable");
        let end = std::time::Instant::now() + Duration::from_secs(2);
        while !launcher.last().stopped.load(Ordering::SeqCst) && std::time::Instant::now() < end {
            std::thread::sleep(Duration::from_millis(10));
        }
        assert!(
            launcher.last().stopped.load(Ordering::SeqCst),
            "a useless child is stopped"
        );
        launcher.set_state("ready");
        sup.retry();
        wait_for(&sup, "ready");
        assert_eq!(launcher.launches.load(Ordering::SeqCst), 2);
        sup.shutdown();
    }

    #[test]
    fn unreachable_call_with_dead_child_restarts_before_the_next_tick() {
        let port = free_port();
        let launcher = FakeLauncher::new();
        launcher.set_state("ready");
        let slow_monitor = Timing {
            poll: Duration::from_millis(20),
            monitor: Duration::from_secs(10),
        };
        let l: Arc<dyn Launcher> = launcher.clone();
        let sup = Supervisor::new(port, Some(l), slow_monitor, |_: &VocabStatus| {});
        sup.start();
        wait_for(&sup, "ready");
        crash(&launcher.last(), port);
        let err = block_on(sup.call(|c| c.health())).unwrap_err();
        assert_eq!(err.code, VocabError::UNREACHABLE);
        let end = std::time::Instant::now() + Duration::from_secs(1);
        while launcher.launches.load(Ordering::SeqCst) < 2 && std::time::Instant::now() < end {
            std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(launcher.launches.load(Ordering::SeqCst), 2);
        sup.shutdown();
    }

    #[test]
    fn report_unreachable_while_starting_keeps_the_poll_interval() {
        let port = free_port();
        let launcher = FakeLauncher::new();
        let (sup, _) = supervisor(port, Some(launcher.clone()));
        sup.start();
        wait_for(&sup, "loading");
        sup.report_unreachable();
        let before = launcher.health_calls.load(Ordering::SeqCst);
        std::thread::sleep(Duration::from_millis(200));
        let calls = launcher.health_calls.load(Ordering::SeqCst) - before;
        // One poll every 20 ms is about 10; a busy loop is hundreds.
        assert!(calls < 30, "{calls} /health calls in 200 ms");
        sup.shutdown();
    }

    #[test]
    fn shutdown_stops_child_in_every_state() {
        // installing: the launcher's install blocks until cancelled
        let port = free_port();
        let launcher = FakeLauncher::new();
        let (tx, rx) = mpsc::channel::<()>();
        *launcher.block_install.lock().unwrap() = Some(rx);
        *launcher.release.lock().unwrap() = Some(tx);
        let (sup, _) = supervisor(port, Some(launcher.clone()));
        sup.start();
        wait_for(&sup, "installing");
        let t = std::time::Instant::now();
        sup.shutdown();
        assert!(t.elapsed() < Duration::from_secs(1));
        assert!(launcher.cancelled.load(Ordering::SeqCst));
        assert_eq!(launcher.launches.load(Ordering::SeqCst), 0);

        // loading and ready: the child is stopped
        for state in ["loading", "ready"] {
            let port = free_port();
            let launcher = FakeLauncher::new();
            launcher.set_state(state);
            let (sup, _) = supervisor(port, Some(launcher.clone()));
            sup.start();
            wait_for(&sup, state);
            let t = std::time::Instant::now();
            sup.shutdown();
            assert!(t.elapsed() < Duration::from_secs(1), "{state}");
            assert!(launcher.last().stopped.load(Ordering::SeqCst), "{state}");
        }
    }

    /// Needs uv and, on the first run, network. `cargo test -p kumo-app real_launcher_smoke -- --ignored`
    #[test]
    #[ignore]
    fn real_launcher_smoke() {
        let uv = find_uv(
            std::env::var_os("PATH").as_deref(),
            std::env::home_dir().as_deref(),
        )
        .expect("uv installed");
        let data = tempfile::TempDir::new().unwrap();
        let project = PathBuf::from(SOURCE_PROJECT);
        let port = free_port();
        let launcher = Arc::new(RealLauncher::new(
            uv,
            project,
            data.path().to_path_buf(),
            true,
        ));
        let t = Instant::now();
        launcher.install().expect("uv sync");
        eprintln!("install: {:?}", t.elapsed());
        let mut child = launcher.launch(port).unwrap();
        let client = VocabClient::new(port);
        let end = Instant::now() + Duration::from_secs(120);
        let state = loop {
            if let Ok(h) = block_on(client.health())
                && h.state == ServiceState::Ready
            {
                break h.state;
            }
            assert!(Instant::now() < end, "service never became ready");
            std::thread::sleep(Duration::from_millis(200));
        };
        eprintln!("ready after {:?}", t.elapsed());
        assert_eq!(state, ServiceState::Ready);
        let t = Instant::now();
        child.stop();
        eprintln!("stopped in {:?}", t.elapsed());
        assert!(child.has_exited());
        assert!(
            matches!(probe_port(&client, port), Probe::Free),
            "port still in use"
        );
        let pattern = data.path().to_string_lossy().to_string();
        let left = Command::new("pgrep")
            .args(["-f", &pattern])
            .output()
            .unwrap();
        assert!(
            left.stdout.is_empty(),
            "leftover process: {}",
            String::from_utf8_lossy(&left.stdout)
        );
    }

    #[test]
    fn status_events_fire_only_on_change() {
        let port = free_port();
        let launcher = FakeLauncher::new();
        launcher.set_state("ready");
        let (sup, seen) = supervisor(port, Some(launcher));
        sup.start();
        wait_for(&sup, "ready");
        std::thread::sleep(Duration::from_millis(200));
        let s = seen.lock().unwrap().clone();
        assert_eq!(s.iter().filter(|x| *x == "ready").count(), 1, "{s:?}");
        sup.shutdown();
    }

    #[test]
    fn translation_turning_ready_after_the_service_reaches_the_ui() {
        let port = free_port();
        let launcher = FakeLauncher::new();
        launcher.set_translation("loading");
        launcher.set_state("ready");
        let (sup, _seen) = supervisor(port, Some(launcher.clone()));
        sup.start();
        wait_for(&sup, "ready");
        assert_eq!(sup.status().translation, Some(TranslationState::Loading));
        launcher.set_translation("ready");
        let end = std::time::Instant::now() + Duration::from_secs(5);
        while sup.status().translation != Some(TranslationState::Ready) {
            assert!(
                std::time::Instant::now() < end,
                "translation never reached ready"
            );
            std::thread::sleep(Duration::from_millis(10));
        }
        sup.shutdown();
    }
}
