use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::Manager;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub children: Option<Vec<FileNode>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub name: String,
    pub line: usize,
    pub snippet: String,
}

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

fn is_markdown_file(path: &Path) -> bool {
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) => matches!(
            ext.to_lowercase().as_str(),
            "md" | "markdown" | "mdx" | "mdown" | "mkd" | "txt"
        ),
        None => false,
    }
}

fn scan_dir(dir: &Path, depth: usize) -> Result<Vec<FileNode>, String> {
    if depth > 8 {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(dir).map_err(|e| format!("Failed to read dir: {e}"))?;
    let mut dirs = Vec::new();
    let mut files = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();

        if name.starts_with('.') {
            continue;
        }

        if path.is_dir() {
            if IGNORED_DIRS.contains(&name.as_str()) {
                continue;
            }
            let children = scan_dir(&path, depth + 1).unwrap_or_default();
            dirs.push(FileNode {
                path: path.to_string_lossy().to_string(),
                name,
                is_dir: true,
                children: Some(children),
            });
        } else if is_markdown_file(&path) {
            files.push(FileNode {
                path: path.to_string_lossy().to_string(),
                name,
                is_dir: false,
                children: None,
            });
        }
    }

    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    dirs.extend(files);
    Ok(dirs)
}

#[tauri::command]
fn read_dir_tree(root: String) -> Result<Vec<FileNode>, String> {
    let path = Path::new(&root);
    if !path.is_dir() {
        return Err("Selected path is not a directory".to_string());
    }
    scan_dir(path, 0)
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Failed to read file {path}: {e}"))
}

#[tauri::command]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    let target = Path::new(&path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent dirs: {e}"))?;
    }
    fs::write(target, content).map_err(|e| format!("Failed to write file {path}: {e}"))
}

fn normalize_path(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

#[tauri::command]
fn resolve_asset_path(doc_path: Option<String>, src: String) -> Result<String, String> {
    let trimmed = src.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let candidate = Path::new(trimmed);
    if candidate.is_absolute() {
        return Ok(normalize_path(candidate).to_string_lossy().to_string());
    }
    if let Some(doc) = doc_path {
        if let Some(parent) = Path::new(&doc).parent() {
            let joined = parent.join(candidate);
            return Ok(normalize_path(&joined).to_string_lossy().to_string());
        }
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
fn save_image_asset(
    app: tauri::AppHandle,
    doc_path: Option<String>,
    filename: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let safe_name: String = filename
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let final_name = if safe_name.is_empty() {
        "image.png".to_string()
    } else {
        safe_name
    };

    if let Some(doc) = doc_path {
        if let Some(parent) = Path::new(&doc).parent() {
            let assets_dir = parent.join("assets");
            fs::create_dir_all(&assets_dir)
                .map_err(|e| format!("Failed to create assets directory: {e}"))?;
            let target = assets_dir.join(&final_name);
            fs::write(&target, bytes).map_err(|e| format!("Failed to write image: {e}"))?;
            return Ok(format!("./assets/{final_name}"));
        }
    }

    let app_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data dir: {e}"))?;
    let assets_dir = app_dir.join("assets");
    fs::create_dir_all(&assets_dir)
        .map_err(|e| format!("Failed to create app assets directory: {e}"))?;
    let target = assets_dir.join(&final_name);
    fs::write(&target, bytes).map_err(|e| format!("Failed to write image: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

fn search_dir_recursive(
    dir: &Path,
    query_lower: &str,
    hits: &mut Vec<SearchHit>,
    depth: usize,
) {
    if depth > 8 || hits.len() >= 100 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if hits.len() >= 100 {
            return;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            if IGNORED_DIRS.contains(&name.as_str()) {
                continue;
            }
            search_dir_recursive(&path, query_lower, hits, depth + 1);
        } else if is_markdown_file(&path) {
            if let Ok(content) = fs::read_to_string(&path) {
                for (idx, line) in content.lines().enumerate() {
                    if line.to_lowercase().contains(query_lower) {
                        let snippet: String = line.trim().chars().take(120).collect();
                        hits.push(SearchHit {
                            path: path.to_string_lossy().to_string(),
                            name: name.clone(),
                            line: idx + 1,
                            snippet,
                        });
                        if hits.len() >= 100 {
                            return;
                        }
                    }
                }
            }
        }
    }
}

#[tauri::command]
fn search_workspace(root: String, query: String) -> Result<Vec<SearchHit>, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let mut hits = Vec::new();
    search_dir_recursive(Path::new(&root), &q, &mut hits, 0);
    Ok(hits)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon().cloned() {
                    let _ = window.set_icon(icon);
                }
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            read_dir_tree,
            read_text_file,
            write_text_file,
            resolve_asset_path,
            save_image_asset,
            search_workspace,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
