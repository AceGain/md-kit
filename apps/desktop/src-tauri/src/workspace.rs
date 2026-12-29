use crate::file_error::FileError;
pub(super) use crate::workspace_files::is_markdown_file;
use crate::workspace_files::{DirectoryListing, EntryKind, file_kind, scan_dir};
use std::fs;
use std::path::Path;
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
pub(super) async fn search_documents(
    roots: Vec<String>,
    query: String,
    documents: Vec<crate::workspace_files::OpenDocument>,
) -> Result<crate::workspace_files::DesktopResults, FileError> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::workspace_files::search_documents(&roots, &query, &documents)
    })
    .await
    .map_err(|e| FileError::io("IO", e))
}

#[tauri::command]
pub(super) async fn read_dir_tree(
    root: String,
    show_other_files: bool,
) -> Result<DirectoryListing, FileError> {
    tauri::async_runtime::spawn_blocking(move || scan_dir(Path::new(&root), 0, show_other_files))
        .await
        .map_err(|e| FileError::io("IO", e))?
        .map_err(|e| FileError::io("READ_FOLDER", e))
}

// Recheck at activation time. Never hand arbitrary files or shortcuts to the OS opener.
fn check_attachment(root: &Path, path: &Path) -> Result<(), FileError> {
    let metadata = fs::symlink_metadata(path).map_err(|e| FileError::io("IO", e))?;
    if !metadata.is_file()
        || !matches!(
            file_kind(path),
            EntryKind::Image | EntryKind::Media | EntryKind::Office
        )
    {
        return Err(FileError::new("OPEN_EXTERNALLY"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o111 != 0 {
            return Err(FileError::new("OPEN_EXTERNALLY"));
        }
    }
    let real_root = root.canonicalize().map_err(|e| FileError::io("IO", e))?;
    let real_path = path.canonicalize().map_err(|e| FileError::io("IO", e))?;
    if !path.is_absolute()
        || !real_path.starts_with(real_root)
        || file_kind(&real_path) != file_kind(path)
    {
        return Err(FileError::new("OUTSIDE"));
    }
    Ok(())
}

#[tauri::command]
pub(super) fn open_workspace_attachment(
    app: tauri::AppHandle,
    root: String,
    path: String,
) -> Result<(), FileError> {
    check_attachment(Path::new(&root), Path::new(&path))?;
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| FileError::io("IO", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_counts_cr_lf_and_crlf_and_skips_open_documents() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("mix.md");
        fs::write(&file, "\u{feff}zero\rone\r\nneedle\ntwo\rneedle").unwrap();
        let root = dir.path().to_string_lossy().to_string();
        let hits = crate::search_workspace(root.clone(), "needle".into(), None).unwrap();
        assert_eq!(hits.iter().map(|hit| hit.line).collect::<Vec<_>>(), [3, 5]);
        assert!(hits.iter().all(|hit| hit.snippet == "needle"));
        let open = vec![file.to_string_lossy().to_string()];
        assert!(
            crate::search_workspace(root, "needle".into(), Some(open))
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn new_document_cannot_create_a_disguised_attachment() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().into_owned();
        assert!(crate::create_markdown_file(root.clone(), "image.png".into()).is_err());
        assert!(!dir.path().join("image.png").exists());
        assert!(crate::create_markdown_file(root, "notes".into()).is_ok());
        assert!(dir.path().join("notes.md").exists());
    }

    #[test]
    fn rechecks_file_type_and_root_before_external_open() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("workspace");
        fs::create_dir(&root).unwrap();
        for name in [
            "a.exe",
            "a.jpg.cmd",
            "a.ps1",
            "a.lnk",
            "a.url",
            "a.js",
            "a",
            "a.md",
        ] {
            let path = root.join(name);
            fs::write(&path, "").unwrap();
            assert!(check_attachment(&root, &path).is_err());
        }
        let pdf = root.join("a.PDF");
        fs::write(&pdf, "").unwrap();
        assert!(check_attachment(&root, &pdf).is_ok());
        let outside = dir.path().join("outside.pdf");
        fs::write(&outside, "").unwrap();
        assert!(check_attachment(&root, &outside).is_err());
        assert!(check_attachment(&root, &root.join("missing.pdf")).is_err());
    }
}
