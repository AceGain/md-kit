//! One authenticated, newline-delimited request per local connection. The webview
//! owns the editor state, so publish discovery only after its listener is ready.
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs, io,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::Emitter;
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader},
    sync::{OnceCell, Semaphore, oneshot},
    time::timeout,
};
use uuid::Uuid;

const FRAME_LIMIT: usize = 8 * 1024 * 1024;
const IO_TIMEOUT: Duration = Duration::from_secs(3);
const EDITOR_TIMEOUT: Duration = Duration::from_secs(10);

type Replies = Arc<Mutex<HashMap<String, oneshot::Sender<Value>>>>;

#[derive(Default)]
pub(super) struct Bridge {
    replies: Replies,
    session: OnceCell<Session>,
}

struct Session {
    path: PathBuf,
    descriptor: Vec<u8>,
    #[cfg(unix)]
    socket: String,
}

impl Bridge {
    pub(super) fn cleanup(&self) {
        if let Some(session) = self.session.get() {
            // Another instance may already have published a newer session.
            if fs::read(&session.path).is_ok_and(|bytes| bytes == session.descriptor) {
                let _ = fs::remove_file(&session.path);
            }
            #[cfg(unix)]
            let _ = fs::remove_file(&session.socket);
        }
    }
}

#[tauri::command]
pub(super) async fn mdkit_ready(
    window: tauri::WebviewWindow,
    bridge: tauri::State<'_, Bridge>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main editor can start the CLI bridge".into());
    }
    bridge
        .session
        .get_or_try_init(|| async {
            let home =
                std::env::home_dir().ok_or_else(|| io::Error::other("Missing home directory"))?;
            start(
                &home.join(".mdkit"),
                bridge.replies.clone(),
                move |request| window.emit_to("main", "mdkit-request", request).is_ok(),
            )
        })
        .await
        .map(|_| ())
        .map_err(|e: io::Error| e.to_string())
}

#[tauri::command]
pub(super) fn mdkit_reply(
    window: tauri::WebviewWindow,
    bridge: tauri::State<'_, Bridge>,
    id: String,
    response: Value,
) {
    if window.label() == "main" {
        reply(&bridge.replies, &id, response);
    }
}

fn reply(replies: &Replies, id: &str, response: Value) {
    if let Some(sender) = replies.lock().unwrap().remove(id) {
        let _ = sender.send(response);
    }
}

struct Server {
    token: String,
    replies: Replies,
    emit: Box<dyn Fn(Value) -> bool + Sync + Send>,
}

fn error(code: &str, message: &str) -> Value {
    json!({ "ok": false, "error": { "code": code, "message": message } })
}

impl Server {
    async fn dispatch(&self, bytes: &[u8]) -> Value {
        let Ok(mut request) = serde_json::from_slice::<Value>(bytes) else {
            return error("INVALID_REQUEST", "Expected JSON");
        };
        if request["token"].as_str() != Some(&self.token) {
            return error("UNAUTHORIZED", "Invalid desktop session");
        }
        let method = request["method"].as_str().unwrap_or_default();
        if !matches!(
            method,
            "tabs" | "active" | "selection" | "replace-selection" | "save" | "open" | "view"
        ) || !request["params"].is_object()
            || !request["id"].is_string()
        {
            return error("INVALID_REQUEST", "Invalid desktop request");
        }
        if method == "open" {
            let path = Path::new(request["params"]["path"].as_str().unwrap_or_default());
            if !path.is_absolute() || !crate::is_markdown_file(path) || !path.is_file() {
                return error(
                    "INVALID_PATH",
                    "Expected an absolute path to an existing document",
                );
            }
        }
        // Never reuse client IDs: a late response must not complete a subsequent operation.
        let id = Uuid::new_v4().simple().to_string();
        let (sender, receiver) = oneshot::channel();
        self.replies.lock().unwrap().insert(id.clone(), sender);
        let expires_at = (SystemTime::now() + EDITOR_TIMEOUT)
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let mut event = json!({ "id": id, "expiresAt": expires_at });
        event["method"] = request["method"].take();
        event["params"] = request["params"].take();
        if (self.emit)(event)
            && let Ok(Ok(response)) = timeout(EDITOR_TIMEOUT, receiver).await
        {
            return response;
        }
        self.replies.lock().unwrap().remove(&id);
        error(
            "APP_TIMEOUT",
            "No editor reply. Check the document before retrying.",
        )
    }

    async fn serve(&self, mut stream: impl AsyncRead + AsyncWrite + Unpin) -> io::Result<()> {
        let mut bytes = Vec::new();
        let mut read = BufReader::new((&mut stream).take(FRAME_LIMIT as u64));
        let response = match timeout(IO_TIMEOUT, read.read_until(b'\n', &mut bytes)).await {
            Ok(Ok(_)) if bytes.ends_with(b"\n") => self.dispatch(&bytes).await,
            Ok(Ok(_)) => error(
                "INVALID_REQUEST",
                "Missing newline or request exceeds 8 MiB",
            ),
            Ok(Err(e)) => return Err(e),
            Err(_) => return Ok(()),
        };
        let mut frame = serde_json::to_vec(&response)?;
        if frame.len() >= FRAME_LIMIT {
            frame = serde_json::to_vec(&error("TOO_LARGE", "Response exceeds 8 MiB"))?;
        }
        frame.push(b'\n');
        timeout(IO_TIMEOUT, stream.write_all(&frame)).await?
    }
}

fn start(
    dir: &Path,
    replies: Replies,
    emit: impl Fn(Value) -> bool + Send + Sync + 'static,
) -> io::Result<Session> {
    if !dir.is_absolute() {
        return Err(io::Error::other("Invalid CLI session directory"));
    }
    let mut folder = fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut folder, 0o700);
    folder.recursive(true).create(dir)?;
    if !fs::symlink_metadata(dir)?.is_dir() {
        return Err(io::Error::other("Invalid CLI session directory"));
    }
    let (endpoint, mut listener) = transport::bind(dir)?;
    let server = Arc::new(Server {
        token: Uuid::new_v4().simple().to_string(),
        replies,
        emit: Box::new(emit),
    });
    let descriptor = serde_json::to_vec(&json!({ "endpoint": endpoint, "token": server.token }))?;
    let path = dir.join("desktop.json");
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    #[cfg(windows)]
    transport::protect(file.path())?;
    io::Write::write_all(&mut file, &descriptor)?;
    file.persist(&path)?;
    let address = endpoint.clone();
    tokio::spawn(async move {
        let slots = Arc::new(Semaphore::new(8));
        while let Ok(permit) = slots.clone().acquire_owned().await {
            let stream = match transport::accept(&mut listener, &address).await {
                Ok(stream) => stream,
                Err(err) => {
                    eprintln!("MD Kit CLI stopped: {err}");
                    break;
                }
            };
            let server = server.clone();
            tokio::spawn(async move {
                let _permit = permit;
                let _ = server.serve(stream).await;
            });
        }
    });
    Ok(Session {
        path,
        descriptor,
        #[cfg(unix)]
        socket: endpoint,
    })
}

#[cfg(unix)]
mod transport {
    use super::*;
    use std::os::unix::fs::MetadataExt;
    use tokio::net::{UnixListener, UnixStream};

    pub(super) fn bind(dir: &Path) -> io::Result<(String, UnixListener)> {
        let meta = dir.metadata()?;
        if meta.uid() != rustix::process::geteuid().as_raw() || meta.mode() & 0o022 != 0 {
            return Err(io::Error::other("Unsafe CLI session directory permissions"));
        }
        let path = dir.join(format!("{}.sock", Uuid::new_v4().simple()));
        let listener = UnixListener::bind(&path)?;
        Ok((path.to_string_lossy().into_owned(), listener))
    }

    pub(super) async fn accept(listener: &mut UnixListener, _: &str) -> io::Result<UnixStream> {
        loop {
            let (stream, _) = listener.accept().await?;
            if stream
                .peer_cred()
                .is_ok_and(|c| c.uid() == rustix::process::geteuid().as_raw())
            {
                return Ok(stream);
            }
        }
    }
}

#[cfg(windows)]
mod transport {
    use super::*;
    use std::{os::windows::ffi::OsStrExt, ptr};
    use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::{
            Authorization::{
                ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
            },
            DACL_SECURITY_INFORMATION, PROTECTED_DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR,
            SECURITY_ATTRIBUTES, SetFileSecurityW,
        },
    };

    // Restrict both the pipe and the (initially empty) discovery file to their
    // owner. Keep the descriptor alive for the synchronous Windows API call.
    fn owner_only<T>(apply: impl FnOnce(PSECURITY_DESCRIPTOR) -> io::Result<T>) -> io::Result<T> {
        let mut descriptor = ptr::null_mut();
        let ok = unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                windows_sys::core::w!("D:P(A;;GA;;;OW)"),
                SDDL_REVISION_1,
                &mut descriptor,
                ptr::null_mut(),
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        let result = apply(descriptor);
        unsafe {
            LocalFree(descriptor);
        }
        result
    }

    pub(super) fn protect(path: &Path) -> io::Result<()> {
        let path: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
        owner_only(|descriptor| {
            let flags = DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION;
            if unsafe { SetFileSecurityW(path.as_ptr(), flags, descriptor) } == 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        })
    }

    fn pipe(endpoint: &str, first: bool) -> io::Result<NamedPipeServer> {
        owner_only(|descriptor| {
            let mut attributes = SECURITY_ATTRIBUTES {
                nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: descriptor,
                bInheritHandle: 0,
            };
            unsafe {
                ServerOptions::new()
                    .first_pipe_instance(first)
                    .reject_remote_clients(true)
                    .create_with_security_attributes_raw(
                        endpoint,
                        ptr::from_mut(&mut attributes).cast(),
                    )
            }
        })
    }

    pub(super) fn bind(_: &Path) -> io::Result<(String, NamedPipeServer)> {
        let endpoint = format!(r"\\.\pipe\mdkit-{}", Uuid::new_v4().simple());
        let listener = pipe(&endpoint, true)?;
        Ok((endpoint, listener))
    }

    pub(super) async fn accept(
        listener: &mut NamedPipeServer,
        endpoint: &str,
    ) -> io::Result<NamedPipeServer> {
        loop {
            let result = listener.connect().await;
            let connected = std::mem::replace(listener, pipe(endpoint, false)?);
            // The previous client may have disconnected before connect() returned.
            if result.is_ok() {
                return Ok(connected);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn request(endpoint: &str, data: Value) -> Value {
        #[cfg(windows)]
        let mut client = tokio::net::windows::named_pipe::ClientOptions::new()
            .open(endpoint)
            .unwrap();
        #[cfg(unix)]
        let mut client = tokio::net::UnixStream::connect(endpoint).await.unwrap();
        client
            .write_all(format!("{data}\n").as_bytes())
            .await
            .unwrap();
        let mut result = String::new();
        timeout(IO_TIMEOUT, BufReader::new(client).read_line(&mut result))
            .await
            .unwrap()
            .unwrap();
        assert!(result.ends_with('\n'));
        serde_json::from_str(&result).unwrap()
    }

    #[tokio::test]
    async fn authenticated_local_round_trip_and_session_cleanup() {
        let home = tempfile::tempdir().unwrap();
        let bridge = Bridge::default();
        let replies = bridge.replies.clone();
        let session = start(&home.path().join(".mdkit"), replies.clone(), move |event| {
            assert_ne!(event["id"], "client-id");
            assert!(event["expiresAt"].is_number());
            assert_eq!(event["method"], "active");
            assert!(event.get("token").is_none());
            reply(
                &replies,
                event["id"].as_str().unwrap(),
                json!({ "ok": true, "content": "中文\n".repeat(65536) }),
            );
            true
        })
        .unwrap();
        let path = session.path.clone();
        assert!(bridge.session.set(session).is_ok());
        let descriptor: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let endpoint = descriptor["endpoint"].as_str().unwrap();
        let mut data = json!({"method":"active", "id":"client-id", "params":{}, "token":"wrong"});
        assert_eq!(
            request(endpoint, data.clone()).await["error"]["code"],
            "UNAUTHORIZED"
        );
        data["token"] = descriptor["token"].clone();
        assert_eq!(
            request(endpoint, data.clone()).await["content"],
            "中文\n".repeat(65536)
        );
        data["method"] = json!("delete");
        assert_eq!(
            request(endpoint, data.clone()).await["error"]["code"],
            "INVALID_REQUEST"
        );
        data["method"] = json!("open");
        data["params"]["path"] = json!("relative.md");
        assert_eq!(
            request(endpoint, data).await["error"]["code"],
            "INVALID_PATH"
        );
        assert!(bridge.replies.lock().unwrap().is_empty());
        bridge.cleanup();
        assert!(!path.exists());
    }

    #[tokio::test]
    async fn unreachable_editor_cannot_leak_or_reuse_request_ids() {
        let server = Server {
            token: "secret".to_owned(),
            replies: Replies::default(),
            emit: Box::new(|_| false),
        };
        let request = br#"{"method":"view","id":"same","params":{},"token":"secret"}"#;
        assert_eq!(
            server.dispatch(request).await["error"]["code"],
            "APP_TIMEOUT"
        );
        assert!(server.replies.lock().unwrap().is_empty());
        reply(&server.replies, "same", json!({"ok":true}));
        assert_eq!(
            server.dispatch(request).await["error"]["code"],
            "APP_TIMEOUT"
        );
    }
}
