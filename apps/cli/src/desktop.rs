//! Connect to the user's live editor. Never substitute saved disk content.
use crate::{Error, Language, Result};
use mdkit_protocol::{FRAME_LIMIT, Method, Request, SessionDescriptor};
use serde_json::Value;
use std::{env, fs, path::Path, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    time::timeout,
};

fn valid_endpoint(dir: &Path, endpoint: &str) -> bool {
    #[cfg(windows)]
    let suffix = {
        let _ = dir;
        endpoint.strip_prefix(r"\\.\pipe\mdkit-")
    };
    #[cfg(unix)]
    let suffix = {
        let path = Path::new(endpoint);
        if path.parent() != Some(dir) {
            return false;
        }
        path.file_name()
            .and_then(|name| name.to_str())
            .and_then(|name| name.strip_suffix(".sock"))
    };
    suffix
        .is_some_and(|s| s.len() == 32 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')))
}

pub fn call(method: Method, params: Value, lang: Language) -> Result<Value> {
    let unavailable = || Error::new("APP_UNAVAILABLE", lang.text("unavailable"));
    let dir = env::home_dir()
        .filter(|p| p.is_absolute())
        .ok_or_else(unavailable)?
        .join(".mdkit");
    let SessionDescriptor { endpoint, token } = fs::read(dir.join("desktop.json"))
        .ok()
        .and_then(|data| serde_json::from_slice::<SessionDescriptor>(&data).ok())
        .filter(|s| !s.token.is_empty() && valid_endpoint(&dir, &s.endpoint))
        .ok_or_else(unavailable)?;
    let request = Request {
        token,
        id: uuid::Uuid::new_v4().to_string(),
        method,
        params,
    };
    let mut bytes =
        serde_json::to_vec(&request).map_err(|_| Error::invalid(lang.text("protocol")))?;
    bytes.push(b'\n');
    if bytes.len() > FRAME_LIMIT {
        return Err(Error::invalid(lang.text("request")));
    }

    let exchange = async {
        #[cfg(windows)]
        let mut stream = tokio::net::windows::named_pipe::ClientOptions::new()
            .open(&endpoint)
            .map_err(|_| unavailable())?;
        #[cfg(unix)]
        let mut stream = tokio::net::UnixStream::connect(&endpoint)
            .await
            .map_err(|_| unavailable())?;
        stream.write_all(&bytes).await.map_err(|_| unavailable())?;
        let mut frame = Vec::new();
        BufReader::new(stream.take(FRAME_LIMIT as u64 + 1))
            .read_until(b'\n', &mut frame)
            .await
            .map_err(|_| unavailable())?;
        if frame.len() > FRAME_LIMIT {
            return Err(Error::new("PROTOCOL_ERROR", lang.text("response")));
        }
        if !frame.ends_with(b"\n") {
            return Err(unavailable());
        }
        decode(&frame, lang)
    };
    let request = async {
        timeout(Duration::from_secs(15), exchange)
            .await
            .map_err(|_| Error::new("APP_TIMEOUT", lang.text("timeout")))?
    };
    // MCP dispatches blocking work away from the I/O driver. Standalone CLI
    // only initializes a runtime for commands which actually contact the app.
    match tokio::runtime::Handle::try_current() {
        Ok(handle) => handle.block_on(request),
        Err(_) => crate::runtime()?.block_on(request),
    }
}

fn decode(bytes: &[u8], lang: Language) -> Result<Value> {
    let invalid = || Error::new("PROTOCOL_ERROR", lang.text("protocol"));
    let data: Value = serde_json::from_slice(bytes).map_err(|_| invalid())?;
    match data["ok"].as_bool() {
        Some(true) => Ok(data),
        Some(false) => Err(Error::new(
            data["error"]["code"].as_str().ok_or_else(invalid)?,
            data["error"]["message"].as_str().ok_or_else(invalid)?,
        )),
        None => Err(invalid()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_accept_session_endpoints() {
        let dir = Path::new("/home/guest/.mdkit");
        #[cfg(windows)]
        let prefix = r"\\.\pipe\mdkit-";
        #[cfg(unix)]
        let prefix = "/home/guest/.mdkit/";
        let suffix = if cfg!(windows) { "" } else { ".sock" };
        assert!(valid_endpoint(
            dir,
            &format!("{prefix}{}{suffix}", "ab".repeat(16))
        ));
        assert!(!valid_endpoint(
            dir,
            &format!("{prefix}{}{suffix}", "A".repeat(32))
        ));
        assert!(!valid_endpoint(
            dir,
            &format!("{prefix}../{}{suffix}", "3".repeat(32))
        ));
        assert!(!valid_endpoint(dir, ""));
    }

    #[test]
    fn errors_from_editor_are_forwarded_intact() {
        let error = decode(
            br#"{"ok":false,"error":{"code":"EDITOR_BUSY","message":"Loading"}}"#,
            Language::English,
        )
        .unwrap_err();
        assert_eq!(error.code, "EDITOR_BUSY");
        assert_eq!(error.message, "Loading");
    }
}
