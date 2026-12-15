use serde::Serialize;
use std::fs;
use std::path::Path;
use tauri_plugin_opener::OpenerExt;

// Bound recursion for directory scans and the nested IPC response.
pub(super) const MAX_DEPTH: usize = 32;

pub(super) const IGNORED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    ".next",
    ".vscode",
    ".idea",
    "__pycache__",
];

pub(super) fn is_markdown_file(path: &Path) -> bool {
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) => matches!(
            ext.to_lowercase().as_str(),
            "md" | "markdown" | "mdx" | "mdown" | "mkd" | "txt"
        ),
        None => false,
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum EntryKind {
    Folder,
    Document,
    Image,
    Media,
    Office,
    Other,
}

fn file_kind(path: &Path) -> EntryKind {
    if is_markdown_file(path) {
        return EntryKind::Document;
    }
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    match ext.to_ascii_lowercase().as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "avif" | "svg" => EntryKind::Image,
        "mp3" | "wav" | "flac" | "m4a" | "mp4" | "mov" | "webm" | "mkv" => EntryKind::Media,
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp"
        | "csv" => EntryKind::Office,
        _ => EntryKind::Other,
    }
}

#[derive(Serialize)]
struct FileNode {
    path: String,
    name: String,
    kind: EntryKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    children: Option<DirectoryListing>,
}

#[derive(Default, Serialize)]
pub(super) struct DirectoryListing {
    truncated: bool,
    tree: Vec<FileNode>,
}

fn scan_dir(dir: &Path, depth: usize, show_other_files: bool) -> Result<DirectoryListing, String> {
    let mut listing = DirectoryListing::default();
    if depth > MAX_DEPTH {
        listing.truncated = true;
        return Ok(listing);
    }
    let entries = fs::read_dir(dir).map_err(|e| format!("无法读取目录：{e}"))?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let Ok(ty) = entry.file_type() else { continue };
        let path = entry.path();
        let (kind, children) = if ty.is_dir() {
            if IGNORED_DIRS.contains(&name.as_str()) {
                continue;
            }
            let children =
                scan_dir(&path, depth + 1, show_other_files).unwrap_or_else(|_| DirectoryListing {
                    truncated: true,
                    tree: vec![],
                });
            listing.truncated |= children.truncated;
            (EntryKind::Folder, Some(children))
        } else if ty.is_file() {
            let kind = file_kind(&path);
            if !show_other_files && kind != EntryKind::Document {
                continue;
            }
            (kind, None)
        } else {
            continue;
        };
        listing.tree.push(FileNode {
            path: path.to_string_lossy().into_owned(),
            name,
            kind,
            children,
        });
    }
    listing
        .tree
        .sort_by_cached_key(|node| (node.kind != EntryKind::Folder, node.name.to_lowercase()));
    Ok(listing)
}

#[tauri::command]
pub(super) async fn read_dir_tree(
    root: String,
    show_other_files: bool,
) -> Result<DirectoryListing, String> {
    tauri::async_runtime::spawn_blocking(move || scan_dir(Path::new(&root), 0, show_other_files))
        .await
        .map_err(|e| e.to_string())?
}

// Recheck at activation time. Never hand arbitrary files or shortcuts to the OS opener.
fn check_attachment(root: &Path, path: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !metadata.is_file()
        || !matches!(
            file_kind(path),
            EntryKind::Image | EntryKind::Media | EntryKind::Office
        )
    {
        return Err("请在文件管理器中查看此文件".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o111 != 0 {
            return Err("请在文件管理器中查看可执行文件".into());
        }
    }
    let real_root = root.canonicalize().map_err(|e| e.to_string())?;
    let real_path = path.canonicalize().map_err(|e| e.to_string())?;
    if !path.is_absolute()
        || !real_path.starts_with(real_root)
        || file_kind(&real_path) != file_kind(path)
    {
        return Err("文件不在当前工作空间内".into());
    }
    Ok(())
}

#[tauri::command]
pub(super) fn open_workspace_attachment(
    app: tauri::AppHandle,
    root: String,
    path: String,
) -> Result<(), String> {
    check_attachment(Path::new(&root), Path::new(&path))?;
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| e.to_string())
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
    fn depth_limit_is_reported_to_the_workspace() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("deeper")).unwrap();
        assert!(scan_dir(dir.path(), MAX_DEPTH, false).unwrap().truncated);
        assert!(
            !scan_dir(dir.path(), MAX_DEPTH - 1, false)
                .unwrap()
                .truncated
        );
    }

    #[test]
    fn filter_preserves_documents_and_attachment_only_folders() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for folder in ["assets", ".git", "node_modules", "target", "dist"] {
            fs::create_dir(root.join(folder)).unwrap();
            fs::write(root.join(folder).join("photo.PNG"), [0xff, 0x00]).unwrap();
        }
        for name in [
            "a.MD",
            "b.Markdown",
            "c.mdx",
            "d.mdown",
            "e.mkd",
            "f.TXT",
            ".private.md",
            "notes.pdf",
            "LICENSE",
        ] {
            fs::write(root.join(name), "needle").unwrap();
        }
        let filtered = scan_dir(root, 0, false).unwrap();
        assert_eq!(filtered.tree.len(), 7);
        assert!(
            filtered.tree[1..]
                .iter()
                .all(|node| node.kind == EntryKind::Document)
        );
        assert_eq!(filtered.tree[0].name, "assets");
        let assets = filtered.tree[0].children.as_ref().unwrap();
        assert!(assets.tree.is_empty());

        let all = scan_dir(root, 0, true).unwrap();
        assert_eq!(all.tree.len(), 9);
        let assets = all.tree[0].children.as_ref().unwrap();
        assert_eq!(assets.tree.len(), 1);
        assert_eq!(assets.tree[0].kind, EntryKind::Image);
        assert_eq!(all.tree[7].kind, EntryKind::Other);
        assert_eq!(all.tree[8].kind, EntryKind::Office);
        let mut hits = Vec::new();
        crate::search_dir_recursive(root, "needle", &mut hits, 0);
        assert_eq!(hits.len(), 6);
        assert!(
            hits.iter()
                .all(|hit| is_markdown_file(Path::new(&hit.path)))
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
