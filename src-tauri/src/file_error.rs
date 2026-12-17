use std::io;

#[derive(Debug, serde::Serialize)]
pub(crate) struct FileError {
    code: &'static str,
    params: serde_json::Value,
    detail: Option<String>,
}

impl FileError {
    pub fn new(code: &'static str) -> Self {
        Self {
            code,
            params: serde_json::json!({}),
            detail: None,
        }
    }

    pub fn exists(name: &str) -> Self {
        Self {
            params: serde_json::json!({ "name": name }),
            ..Self::new("EXISTS")
        }
    }

    pub fn path(mut self, path: &str) -> Self {
        self.params["path"] = path.into();
        self
    }

    pub fn io(code: &'static str, error: impl ToString) -> Self {
        Self {
            detail: Some(error.to_string()),
            ..Self::new(code)
        }
    }

    pub fn write(path: &str, error: io::Error) -> Self {
        // Keep diagnostic details, including any backup or recovery file paths.
        let code = match error.kind() {
            io::ErrorKind::ResourceBusy => "CONFLICT",
            io::ErrorKind::PermissionDenied => "DENIED",
            _ => "SAVE",
        };
        Self::io(code, error).path(path)
    }

    pub fn image(error: io::Error) -> Self {
        if error.kind() == io::ErrorKind::InvalidInput {
            return Self::new("IMAGE_PATH");
        }
        Self::io("IO", error)
    }
}
