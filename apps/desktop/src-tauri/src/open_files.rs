use crate::workspace::is_markdown_file;
use std::{path::Path, sync::Mutex};

// Explorer can send more files before the webview has subscribed to events.
pub struct PendingFiles(Mutex<Vec<String>>);

fn documents(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .map(|arg| cwd.join(arg))
        .filter(|path| is_markdown_file(path) && path.is_file())
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

impl PendingFiles {
    pub fn has_documents(&self) -> bool {
        !self.0.lock().unwrap().is_empty()
    }

    pub fn startup() -> Self {
        let args = std::env::args_os().map(|arg| arg.to_string_lossy().into_owned());
        let cwd = std::env::current_dir().unwrap_or_default();
        Self(Mutex::new(documents(args, &cwd)))
    }
}

#[tauri::command]
pub fn take_open_files(files: tauri::State<'_, PendingFiles>) -> Vec<String> {
    std::mem::take(&mut *files.0.lock().unwrap())
}

#[cfg(windows)]
pub fn forward(app: &tauri::AppHandle, args: Vec<String>, cwd: String) {
    use tauri::{Emitter, Manager};
    let paths = documents(args, Path::new(&cwd));
    if !paths.is_empty() {
        app.state::<PendingFiles>().0.lock().unwrap().extend(paths);
        let _ = app.emit_to("main", "open-files", ());
    }
    if let Some(window) = app.get_webview_window("main")
        && window.is_visible().unwrap_or(false)
    {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_absolute_and_relative_documents_with_spaces_only() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for name in ["说明 文档.MD", "another.markdown", "skip.exe"] {
            std::fs::write(root.join(name), "").unwrap();
        }
        std::fs::create_dir(root.join("directory.md")).unwrap();
        let absolute = root.join("another.markdown").to_string_lossy().into_owned();
        let args = [
            "ignored.md",
            "--flag",
            "说明 文档.MD",
            &absolute,
            "skip.exe",
            "directory.md",
            "missing.md",
        ];
        assert_eq!(
            documents(args.map(String::from), root),
            [
                root.join("说明 文档.MD").to_string_lossy().into_owned(),
                absolute
            ]
        );
    }
}
