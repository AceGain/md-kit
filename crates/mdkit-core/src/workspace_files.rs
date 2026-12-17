//! File operations shared with the headless CLI. Keep this module independent of Tauri.
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use std::{fs, io};

// Bound recursion for directory scans and the nested IPC response.
const MAX_DEPTH: usize = 32;

const IGNORED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    ".next",
    ".vscode",
    ".idea",
    "__pycache__",
];

pub fn is_markdown_file(path: &Path) -> bool {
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
pub enum EntryKind {
    Folder,
    Document,
    Image,
    Media,
    Office,
    Other,
}

pub fn file_kind(path: &Path) -> EntryKind {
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
pub(crate) struct FileNode {
    pub(crate) path: String,
    pub(crate) name: String,
    pub(crate) kind: EntryKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) children: Option<DirectoryListing>,
}

#[derive(Default, Serialize)]
pub struct DirectoryListing {
    pub(crate) truncated: bool,
    pub(crate) tree: Vec<FileNode>,
}

pub fn scan_dir(dir: &Path, depth: usize, show_other_files: bool) -> io::Result<DirectoryListing> {
    let mut listing = DirectoryListing::default();
    if depth > MAX_DEPTH {
        listing.truncated = true;
        return Ok(listing);
    }
    for entry in fs::read_dir(dir)? {
        let Ok(entry) = entry else {
            listing.truncated = true;
            continue;
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let Ok(ty) = entry.file_type() else {
            listing.truncated = true;
            continue;
        };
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub name: String,
    pub line: usize,
    pub snippet: String,
}

#[derive(Default, Serialize)]
pub struct SearchResults {
    pub hits: Vec<SearchHit>,
    pub truncated: bool,
}

fn search_key(path: &Path) -> String {
    let path = path.to_string_lossy();
    if cfg!(windows) {
        path.replace('\\', "/").to_lowercase()
    } else {
        path.into_owned()
    }
}

pub fn search(root: &Path, query: &str, exclude: &[String]) -> io::Result<SearchResults> {
    let mut result = SearchResults::default();
    let query = query.trim().to_lowercase();
    if !query.is_empty() {
        let excluded = exclude.iter().map(|p| search_key(Path::new(p))).collect();
        search_dir(root, &query, &mut result, 0, &excluded)?;
    }
    Ok(result)
}

fn search_dir(
    dir: &Path,
    query_lower: &str,
    result: &mut SearchResults,
    depth: usize,
    excluded: &HashSet<String>,
) -> io::Result<()> {
    const LIMIT: usize = 100;
    if depth > MAX_DEPTH {
        result.truncated = true;
        return Ok(());
    }
    for entry in fs::read_dir(dir)? {
        if result.hits.len() >= LIMIT {
            result.truncated = true;
            break;
        }
        let Ok(entry) = entry else {
            result.truncated = true;
            continue;
        };
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let Ok(ty) = entry.file_type() else {
            result.truncated = true;
            continue;
        };
        if ty.is_dir() {
            if IGNORED_DIRS.contains(&name.as_str()) {
                continue;
            }
            if search_dir(&path, query_lower, result, depth + 1, excluded).is_err() {
                result.truncated = true;
            }
        } else if ty.is_file() && is_markdown_file(&path) {
            if !excluded.is_empty() && excluded.contains(&search_key(&path)) {
                continue;
            }
            let Ok(content) = fs::read_to_string(&path) else {
                result.truncated = true;
                continue;
            };
            let text = content.strip_prefix('\u{feff}').unwrap_or(&content);
            let normalized;
            let text = if text.contains('\r') {
                normalized = text.replace("\r\n", "\n").replace('\r', "\n");
                &normalized
            } else {
                text
            };
            for (idx, line) in text.lines().enumerate() {
                if line.to_lowercase().contains(query_lower) {
                    let snippet: String = line.trim().chars().take(120).collect();
                    result.hits.push(SearchHit {
                        path: path.to_string_lossy().to_string(),
                        name: name.clone(),
                        line: idx + 1,
                        snippet,
                    });
                    if result.hits.len() >= LIMIT {
                        result.truncated = true;
                        return Ok(());
                    }
                }
            }
        }
    }
    Ok(())
}

pub fn store_image(
    base: &Path,
    assets_dir: &str,
    filename: &str,
    bytes: &[u8],
    draft: bool,
) -> io::Result<String> {
    let relative = assets_dir.trim().replace('\\', "/");
    let mut folder = PathBuf::new();
    for component in Path::new(&relative).components() {
        match component {
            Component::CurDir => continue,
            Component::Normal(name) if !name.to_string_lossy().contains([':', '?', '#', '%']) => {
                folder.push(name);
            }
            _ => {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    "Images must be stored in a subfolder",
                ));
            }
        }
    }
    if folder.as_os_str().is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Specify an image subfolder, e.g. ./images",
        ));
    }
    if filename.is_empty()
        || filename.starts_with('.')
        || !filename
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Invalid image file name",
        ));
    }
    fs::create_dir_all(base)?;
    let root = base.canonicalize()?;
    let mut dir = base.to_path_buf();
    for name in folder.iter() {
        dir.push(name);
        fs::create_dir_all(&dir)?;
        if !dir.canonicalize()?.starts_with(&root) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Image path escapes the document folder",
            ));
        }
    }

    let target = dir.join(filename);
    crate::document_save::create_file(&target, bytes)?;
    // A draft's application-data path must still resolve after its first Save As.
    let link = if draft {
        target
    } else {
        Path::new(".").join(folder).join(filename)
    };
    Ok(link
        .to_string_lossy()
        .replace('\\', "/")
        .replace(' ', "%20"))
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let hits = search(root, "needle", &[]).unwrap().hits;
        assert_eq!(hits.len(), 6);
        assert!(
            hits.iter()
                .all(|hit| is_markdown_file(Path::new(&hit.path)))
        );
    }
}
