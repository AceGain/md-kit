//! The first window must be recoverable even if the page never executes JavaScript.
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogResult};
use tauri_plugin_opener::OpenerExt;
use webview2_com::{Microsoft::Web::WebView2::Win32::*, ProcessFailedEventHandler};

#[derive(Default)]
pub struct Startup {
    current: Mutex<Attempt>,
}

const SHOW_LOADING_MS: u64 = 800;

#[derive(Default)]
struct Attempt {
    started: Option<Instant>,
    html: bool,
    finished: bool,
    native_frame: bool,
    dialog: bool,
}

impl Attempt {
    fn pending(&self, started: Instant) -> bool {
        self.started == Some(started) && !self.finished
    }

    // Ready and timeout notifications may cross while the UI thread is busy.
    fn request_dialog(&mut self, failure: Failure) -> bool {
        if self.dialog || matches!(failure, Failure::Timeout(t) if !self.pending(t)) {
            return false;
        }
        self.dialog = true;
        self.finished = true;
        self.native_frame = true;
        true
    }

    fn can_retry(&self, attempt: Option<Instant>) -> bool {
        self.started == attempt && self.native_frame
    }
}

fn log_path(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_log_dir()?.join("startup.log"))
}

// Only fixed event names are accepted. Never log URLs, paths or exception text.
fn log(app: &AppHandle, event: &str) {
    let Ok(path) = log_path(app) else { return };
    let startup = app.state::<Startup>();
    let elapsed = startup
        .current
        .lock()
        .unwrap()
        .started
        .map_or(0, |t| t.elapsed().as_millis());
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    if fs::metadata(&path).is_ok_and(|m| m.len() >= 128 * 1024) {
        let _ = fs::rename(&path, path.with_extension("previous.log"));
    }
    if let Ok(mut out) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(out, "{timestamp} +{elapsed}ms {event}");
    }
}

#[tauri::command]
pub fn open_startup_log(app: AppHandle) -> Result<(), String> {
    let path = log_path(&app).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

fn reveal(window: &WebviewWindow) {
    if !window.is_visible().unwrap_or(false) && window.show().is_ok() {
        let _ = window.set_focus();
        log(window.app_handle(), "window-shown");
    }
}

#[derive(serde::Deserialize, Debug)]
#[serde(rename_all = "kebab-case")]
pub enum Event {
    Html,
    ReadyMica,
    ReadyFallback,
    EntryError,
    RenderError,
    TimeoutVisible,
    Responsive,
    Retry,
}

#[tauri::command]
pub fn startup_event(window: WebviewWindow, event: Event) {
    if window.label() != "main" {
        return;
    }
    let app = window.app_handle();
    let startup = app.state::<Startup>();
    log(app, &format!("{event:?}"));
    let mut state = startup.current.lock().unwrap();
    match event {
        Event::Html => {
            state.html = true;
            if !state
                .started
                .is_some_and(|t| t.elapsed() >= Duration::from_millis(SHOW_LOADING_MS))
            {
                return;
            }
        }
        Event::Retry => return,
        _ => state.finished = true,
    }
    let restore_frame = std::mem::take(&mut state.native_frame);
    drop(state);
    if restore_frame {
        let _ = window.set_decorations(false);
    }
    reveal(&window);
}

// Navigation callbacks may arrive before or after setup. Arm the initial
// deadline even if the dev server never returns the first byte of HTML.
pub fn begin(app: &AppHandle, setup: bool) {
    let startup = app.state::<Startup>();
    let mut state = startup.current.lock().unwrap();
    if setup && state.started.is_some() {
        return;
    }
    let started = Instant::now();
    state.started = Some(started);
    state.html = false;
    state.finished = false;
    drop(state);
    log(
        app,
        if setup {
            "window-created"
        } else {
            "navigation-start"
        },
    );
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        for ms in [SHOW_LOADING_MS, 5000, 10000, 11000] {
            tokio::time::sleep_until((started + Duration::from_millis(ms)).into()).await;
            let Some(window) = app.get_webview_window("main") else {
                return;
            };
            let html = {
                let startup = app.state::<Startup>();
                let state = startup.current.lock().unwrap();
                if !state.pending(started) {
                    return;
                }
                state.html
            };
            match ms {
                SHOW_LOADING_MS if html => reveal(&window),
                5000 => {
                    log(&app, "still-loading");
                    let _ = window.eval("window.dispatchEvent(new Event('mdkit:slow'))");
                }
                10000 if html => {
                    log(&app, "startup-timeout");
                    let _ = window.eval("window.dispatchEvent(new Event('mdkit:timeout'))");
                }
                10000 | 11000 => {
                    // HTML did not arrive or did not acknowledge the timeout.
                    log(&app, "no-page-response");
                    native_recovery(&window, Failure::Timeout(started));
                    return;
                }
                _ => {}
            }
        }
    });
}

#[derive(Clone, Copy)]
enum Failure {
    Timeout(Instant),
    RendererExited,
    BrowserExited,
    Unresponsive,
}

fn native_recovery(window: &WebviewWindow, failure: Failure) {
    let app = window.app_handle();
    let startup = app.state::<Startup>();
    let attempt = {
        let mut state = startup.current.lock().unwrap();
        if !state.request_dialog(failure) {
            return;
        }
        state.started
    };
    let labels = crate::language::messages();
    let reason = match failure {
        Failure::Timeout(_) => labels["nativeTimeout"],
        Failure::RendererExited => labels["rendererExited"],
        Failure::BrowserExited => labels["browserExited"],
        Failure::Unresponsive => labels["unresponsive"],
    };
    // Supply a system close button when the custom title bar is unavailable.
    let _ = window.set_decorations(true);
    reveal(window);
    if matches!(failure, Failure::Unresponsive) {
        // A busy renderer can recover without navigation. Acknowledge that
        // before accepting a destructive action from a stale dialog.
        let _ = window.eval("window.dispatchEvent(new Event('mdkit:probe'))");
    }
    let browser_exited = matches!(failure, Failure::BrowserExited);
    let action = if browser_exited {
        labels["quit"]
    } else {
        labels["retry"]
    };
    let window = window.clone();
    app.dialog()
        .message(format!("{reason}\n{}", labels["warning"]))
        .title("MD Kit")
        .buttons(MessageDialogButtons::YesNoCancelCustom(
            labels["log"].into(),
            action.into(),
            if matches!(failure, Failure::BrowserExited | Failure::RendererExited) {
                labels["cancel"].into()
            } else {
                labels["wait"].into()
            },
        ))
        .show_with_result(move |result| {
            let app = window.app_handle();
            let startup = app.state::<Startup>();
            startup.current.lock().unwrap().dialog = false;
            let MessageDialogResult::Custom(choice) = result else {
                return;
            };
            if choice == labels["log"] {
                let _ = open_startup_log(app.clone());
            } else if choice == action {
                if !startup.current.lock().unwrap().can_retry(attempt) {
                    return;
                }
                if browser_exited {
                    log(app, "close-after-browser-exit");
                    let _ = window.destroy();
                } else {
                    log(app, "native-retry");
                    let _ = window.reload();
                }
            }
        });
}

pub fn monitor(window: &WebviewWindow) {
    begin(window.app_handle(), true);
    let app = window.app_handle().clone();
    // Register on WebView2's UI thread. The controller owns the handler until
    // it closes. Do not retain the controller or run dialogs in the callback.
    let registered = window.with_webview(move |platform| unsafe {
        let handler = ProcessFailedEventHandler::create(Box::new({
            let app = app.clone();
            move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                args.ProcessFailedKind(&mut kind)?;
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    log(&app, &format!("webview2-process-failed kind={}", kind.0));
                    let Some(window) = app.get_webview_window("main") else {
                        return;
                    };
                    match kind {
                        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => {
                            native_recovery(&window, Failure::RendererExited)
                        }
                        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => {
                            native_recovery(&window, Failure::BrowserExited)
                        }
                        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => {
                            native_recovery(&window, Failure::Unresponsive)
                        }
                        _ => {} // WebView2 recovers auxiliary processes itself.
                    }
                });
                Ok(())
            }
        }));
        if platform
            .controller()
            .CoreWebView2()
            .and_then(|webview| webview.add_ProcessFailed(&handler, &mut 0))
            .is_err()
        {
            log(&app, "process-monitor-unavailable");
        }
    });
    if registered.is_err() {
        log(window.app_handle(), "process-monitor-unavailable");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timeouts_only_apply_to_the_pending_navigation() {
        let now = Instant::now();
        let mut attempt = Attempt {
            started: Some(now),
            ..Default::default()
        };
        assert!(!attempt.request_dialog(Failure::Timeout(now + Duration::from_secs(1))));
        assert!(attempt.request_dialog(Failure::Timeout(now)));
        assert!(!attempt.request_dialog(Failure::Unresponsive));
        attempt.dialog = false;
        assert!(!attempt.request_dialog(Failure::Timeout(now)));
    }

    #[test]
    fn a_recovered_or_replaced_page_rejects_stale_reload() {
        let now = Instant::now();
        let mut attempt = Attempt {
            started: Some(now),
            finished: true,
            ..Default::default()
        };
        assert!(attempt.request_dialog(Failure::Unresponsive));
        assert!(attempt.can_retry(Some(now)));
        assert!(!attempt.can_retry(Some(now + Duration::from_secs(1))));
        attempt.native_frame = false;
        assert!(!attempt.can_retry(Some(now)));
    }
}
