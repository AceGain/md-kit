use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use tauri::Manager;

mod document_save;
mod document_watcher;
mod open_files;
mod workspace;

use document_watcher::DocumentWatcher;
use workspace::{IGNORED_DIRS, MAX_DEPTH, is_markdown_file};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub name: String,
    pub line: usize,
    pub snippet: String,
}

#[tauri::command]
async fn read_text_file(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs::read_to_string(&path).map_err(|e| format!("Failed to read file {path}: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

// Check paths rather than open file handles so atomic replacements are visible too.
fn document_stamp(path: &Path) -> String {
    match fs::metadata(path) {
        Ok(meta) if meta.is_file() => match meta.modified() {
            Ok(time) => format!("{time:?}:{}", meta.len()),
            Err(_) => "unknown".into(),
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => "missing".into(),
        _ => "unreadable".into(),
    }
}

#[tauri::command]
async fn document_stamps(paths: Vec<PathBuf>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        paths.iter().map(|path| document_stamp(path)).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn write_text_file(
    path: String,
    content: String,
    expected: Option<String>,
    watcher: tauri::State<'_, DocumentWatcher>,
) -> Result<(), String> {
    let id = document_save::save_document(
        Path::new(&path),
        expected.as_deref(),
        content.as_bytes(),
        Write::write_all,
    )
    .map_err(|e| format!("保存文件失败 {path}: {e}"))?;
    watcher.saved(path.into(), id);
    Ok(())
}

fn validate_entry_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("名称不能为空".to_string());
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains("..") {
        return Err("名称不能包含相对路径 ..".to_string());
    }
    if trimmed
        .chars()
        .any(|c| matches!(c, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*'))
    {
        return Err("名称包含非法字符（/ \\ < > : \" | ? *）".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
fn create_markdown_file(parent_dir: String, name: String) -> Result<String, String> {
    let parent = Path::new(&parent_dir);
    if !parent.is_dir() {
        return Err("目标目录不存在".to_string());
    }
    let clean = validate_entry_name(&name)?;
    let has_ext = Path::new(&clean).extension().is_some();
    let final_name = if has_ext {
        clean
    } else {
        format!("{clean}.md")
    };
    let target = parent.join(&final_name);
    if !is_markdown_file(&target) {
        return Err("新建文档仅支持 .md、.markdown、.mdx、.mdown、.mkd 或 .txt 后缀".into());
    }
    if target.exists() {
        return Err(format!("文件「{final_name}」已存在"));
    }
    let stem = target
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("未命名文档");
    let initial_content = format!("# {stem}\n\n");
    fs::write(&target, initial_content).map_err(|e| format!("创建文件失败：{e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn create_directory(parent_dir: String, name: String) -> Result<String, String> {
    let parent = Path::new(&parent_dir);
    if !parent.is_dir() {
        return Err("目标目录不存在".to_string());
    }
    let clean = validate_entry_name(&name)?;
    let target = parent.join(&clean);
    if target.exists() {
        return Err(format!("目录「{clean}」已存在"));
    }
    fs::create_dir(&target).map_err(|e| format!("创建目录失败：{e}"))?;
    Ok(target.to_string_lossy().to_string())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("创建目标目录失败：{e}"))?;
    let entries = fs::read_dir(src).map_err(|e| format!("读取目录失败：{e}"))?;
    for entry in entries.flatten() {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            fs::copy(&from, &to).map_err(|e| format!("复制文件失败：{e}"))?;
        }
    }
    Ok(())
}

fn unique_copy_path(dest_dir: &Path, file_name: &str, is_dir: bool) -> PathBuf {
    let initial = dest_dir.join(file_name);
    if !initial.exists() {
        return initial;
    }

    let (stem, ext) = if is_dir {
        (file_name.to_string(), String::new())
    } else {
        let p = Path::new(file_name);
        let s = p
            .file_stem()
            .and_then(|v| v.to_str())
            .unwrap_or(file_name)
            .to_string();
        let e = p
            .extension()
            .and_then(|v| v.to_str())
            .map(|v| format!(".{v}"))
            .unwrap_or_default();
        (s, e)
    };

    let first_copy = dest_dir.join(format!("{stem} 副本{ext}"));
    if !first_copy.exists() {
        return first_copy;
    }

    for idx in 2..=999 {
        let candidate = dest_dir.join(format!("{stem} 副本 {idx}{ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    dest_dir.join(format!("{stem} 副本 {}{ext}", std::process::id()))
}

fn is_same_or_descendant(parent: &Path, candidate: &Path) -> bool {
    let p_norm = normalize_path(parent);
    let c_norm = normalize_path(candidate);
    let p_str = p_norm.to_string_lossy().to_lowercase();
    let c_str = c_norm.to_string_lossy().to_lowercase();
    if c_str == p_str {
        return true;
    }
    let prefix = format!(
        "{}{}",
        p_str.trim_end_matches(['/', '\\']),
        std::path::MAIN_SEPARATOR
    );
    c_str.starts_with(&prefix)
}

#[tauri::command]
fn delete_entry(path: String, is_dir: bool) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.exists() {
        return Err("目标文件或目录不存在".to_string());
    }
    // A recent document's old path may now refer to a directory. Never
    // upgrade a confirmed file deletion to a recursive directory deletion.
    if target.is_dir() != is_dir {
        return Err("目标类型已变化，请重新确认文件或目录".to_string());
    }
    if is_dir {
        fs::remove_dir_all(target).map_err(|e| format!("删除目录失败：{e}"))
    } else {
        fs::remove_file(target).map_err(|e| format!("删除文件失败：{e}"))
    }
}

#[tauri::command]
fn rename_entry(path: String, new_name: String) -> Result<String, String> {
    let src = Path::new(&path);
    if !src.exists() {
        return Err("源文件或目录不存在".to_string());
    }
    let clean = validate_entry_name(&new_name)?;
    let parent = src.parent().ok_or_else(|| "无法获取父级目录".to_string())?;
    let target = parent.join(&clean);
    if normalize_path(src).to_string_lossy().to_lowercase()
        == normalize_path(&target).to_string_lossy().to_lowercase()
    {
        if src.file_name().and_then(|s| s.to_str()) == Some(clean.as_str()) {
            return Ok(path);
        }
    } else if target.exists() {
        return Err(format!("「{clean}」已存在"));
    }
    fs::rename(src, &target).map_err(|e| format!("重命名失败：{e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn duplicate_entry(path: String) -> Result<String, String> {
    let src = Path::new(&path);
    if !src.exists() {
        return Err("源文件或目录不存在".to_string());
    }
    let parent = src.parent().ok_or_else(|| "无法获取父级目录".to_string())?;
    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "无法读取名称".to_string())?;
    let is_dir = src.is_dir();
    let target = unique_copy_path(parent, file_name, is_dir);
    if is_dir {
        copy_dir_recursive(src, &target)?;
    } else {
        fs::copy(src, &target).map_err(|e| format!("复制文件失败：{e}"))?;
    }
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn copy_entry_to(src_path: String, dest_dir: String) -> Result<String, String> {
    let src = Path::new(&src_path);
    let dest = Path::new(&dest_dir);
    if !src.exists() {
        return Err("源文件或目录不存在".to_string());
    }
    if !dest.is_dir() {
        return Err("目标路径不是有效目录".to_string());
    }
    let is_dir = src.is_dir();
    if is_dir && is_same_or_descendant(src, dest) {
        return Err("不能将目录复制到自身或其子目录中".to_string());
    }
    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "无法读取名称".to_string())?;
    let target = unique_copy_path(dest, file_name, is_dir);
    if is_dir {
        copy_dir_recursive(src, &target)?;
    } else {
        fs::copy(src, &target).map_err(|e| format!("复制文件失败：{e}"))?;
    }
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn move_entry_to(src_path: String, dest_dir: String) -> Result<String, String> {
    let src = Path::new(&src_path);
    let dest = Path::new(&dest_dir);
    if !src.exists() {
        return Err("源文件或目录不存在".to_string());
    }
    if !dest.is_dir() {
        return Err("目标路径不是有效目录".to_string());
    }
    let is_dir = src.is_dir();
    if is_dir && is_same_or_descendant(src, dest) {
        return Err("不能将目录移动到自身或其子目录中".to_string());
    }
    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "无法读取名称".to_string())?;
    let target = dest.join(file_name);
    if normalize_path(src).to_string_lossy().to_lowercase()
        == normalize_path(&target).to_string_lossy().to_lowercase()
    {
        return Err("已在目标目录中，无需移动".to_string());
    }
    if target.exists() {
        return Err(format!("目标目录中已存在「{file_name}」"));
    }
    if fs::rename(src, &target).is_err() {
        // Fallback for cross-volume moves on Windows
        if is_dir {
            copy_dir_recursive(src, &target)?;
            fs::remove_dir_all(src).map_err(|e| format!("清理源目录失败：{e}"))?;
        } else {
            fs::copy(src, &target).map_err(|e| format!("移动文件失败：{e}"))?;
            fs::remove_file(src).map_err(|e| format!("清理源文件失败：{e}"))?;
        }
    }
    Ok(target.to_string_lossy().to_string())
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
    if let Some(parent) = doc_path.as_deref().and_then(|doc| Path::new(doc).parent()) {
        let joined = parent.join(candidate);
        return Ok(normalize_path(&joined).to_string_lossy().to_string());
    }
    Ok(trimmed.to_string())
}

fn store_image(
    base: &Path,
    assets_dir: &str,
    filename: &str,
    bytes: &[u8],
    draft: bool,
) -> Result<String, String> {
    let relative = assets_dir.trim().replace('\\', "/");
    let mut folder = PathBuf::new();
    for component in Path::new(&relative).components() {
        match component {
            Component::CurDir => continue,
            Component::Normal(name) if !name.to_string_lossy().contains([':', '?', '#', '%']) => {
                folder.push(name);
            }
            _ => return Err("图片目录必须是文档所在目录的子目录".into()),
        }
    }
    if folder.as_os_str().is_empty() {
        return Err("请指定图片子目录，例如 ./images".into());
    }
    if filename.is_empty()
        || filename.starts_with('.')
        || !filename
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return Err("图片文件名无效".into());
    }
    fs::create_dir_all(base).map_err(|e| e.to_string())?;
    let root = base.canonicalize().map_err(|e| e.to_string())?;
    let mut dir = base.to_path_buf();
    for name in folder.iter() {
        dir.push(name);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        if !dir
            .canonicalize()
            .map_err(|e| e.to_string())?
            .starts_with(&root)
        {
            return Err("图片目录指向文档目录之外".into());
        }
    }

    use std::io::Write;
    let target = dir.join(filename);
    fs::File::create_new(&target)
        .and_then(|mut file| file.write_all(bytes))
        .map_err(|e| format!("图片写入失败，{e}"))?;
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

#[tauri::command]
fn save_image_asset(
    app: tauri::AppHandle,
    doc_path: Option<String>,
    assets_dir: String,
    filename: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    if let Some(doc) = doc_path {
        let parent = Path::new(&doc).parent().ok_or("文档路径无效")?;
        return store_image(parent, &assets_dir, &filename, &bytes, false);
    }
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    store_image(&base, &assets_dir, &filename, &bytes, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io;
    fn save_document(
        path: &Path,
        expected: Option<&str>,
        write: impl FnOnce(&mut fs::File) -> io::Result<()>,
    ) -> io::Result<()> {
        document_save::save_document(path, expected, b"", |f, _| write(f)).map(|_| ())
    }

    #[test]
    fn deleting_a_recent_file_never_deletes_a_replacement_folder() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("old.md");
        fs::create_dir(&path).unwrap();
        let child = path.join("keep.md");
        fs::write(&child, "keep").unwrap();
        assert!(delete_entry(path.to_string_lossy().into_owned(), false).is_err());
        assert_eq!(fs::read_to_string(&child).unwrap(), "keep");
        delete_entry(child.to_string_lossy().into_owned(), false).unwrap();
        delete_entry(path.to_string_lossy().into_owned(), true).unwrap();
        assert!(!path.exists());
    }

    #[test]
    fn document_stamp_tracks_replacement_and_removal() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("笔记.md");
        assert_eq!(document_stamp(&path), "missing");
        fs::write(&path, "old").unwrap();
        let before = document_stamp(&path);
        assert_eq!(document_stamp(&path), before);
        let mut temp = tempfile::NamedTempFile::new_in(dir.path()).unwrap();
        temp.write_all(b"new text").unwrap();
        temp.persist(&path).unwrap();
        assert_ne!(document_stamp(&path), before);
        fs::remove_file(&path).unwrap();
        assert_eq!(document_stamp(&path), "missing");
        assert_eq!(document_stamp(dir.path()), "unreadable");
    }

    #[test]
    fn replace_document_preserves_bytes_and_cleans_up_on_partial_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("笔记.md");
        let text = "\u{feff}title\r\nalpha\nbeta\r";
        save_document(&path, None, |f| f.write_all(text.as_bytes())).unwrap();
        let result = save_document(&path, Some(text), |f| {
            f.write_all(b"partial")?;
            Err(io::Error::other("simulated write failure"))
        });
        assert!(result.is_err());
        assert_eq!(fs::read(&path).unwrap(), text.as_bytes());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        save_document(&path, Some(text), |f| f.write_all(b"complete")).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"complete");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn external_edit_delete_or_new_file_collision_is_not_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("note.md");
        fs::write(&path, "original").unwrap();
        assert!(
            save_document(&path, Some("original"), |f| {
                f.write_all(b"changed")?;
                fs::write(&path, "external")
            })
            .is_err()
        );
        assert_eq!(fs::read(&path).unwrap(), b"external");
        fs::remove_file(&path).unwrap();
        assert!(save_document(&path, Some("external"), |_| Ok(())).is_err());
        assert!(!path.exists());
        assert!(save_document(&path, None, |_| fs::write(&path, "new")).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"new");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn read_only_file_is_not_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("readonly.md");
        fs::write(&path, "original").unwrap();
        let original = fs::metadata(&path).unwrap().permissions();
        let mut permissions = original.clone();
        permissions.set_readonly(true);
        fs::set_permissions(&path, permissions).unwrap();
        let result = save_document(&path, None, |f| f.write_all(b"overwrite"));
        fs::set_permissions(&path, original).unwrap();
        assert!(result.is_err());
        assert_eq!(fs::read(&path).unwrap(), b"original");
    }

    #[cfg(windows)]
    #[test]
    fn windows_replace_failure_leaves_the_original_and_no_temp_file() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("locked.md");
        fs::write(&path, "original").unwrap();
        let lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&path)
            .unwrap();
        let result = save_document(&path, Some("original"), |f| f.write_all(b"overwrite"));
        drop(lock);
        assert!(result.is_err());
        assert_eq!(fs::read(&path).unwrap(), b"original");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn images_follow_config_and_survive_draft_save() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().join("md-kit test");
        let image = store_image(&base, "./images", "a.png", &[1, 2], false).unwrap();
        assert_eq!(image, "./images/a.png");
        let doc = Some(base.join("first.md").to_string_lossy().into_owned());
        let path = resolve_asset_path(doc.clone(), image).unwrap();
        assert_eq!(fs::read(path).unwrap(), [1, 2]);
        let draft = store_image(&base, "sub/images", "draft.png", &[3], true).unwrap();
        assert!(draft.ends_with("/md-kit%20test/sub/images/draft.png"));
        // resolveImageUrl decodes the Markdown link before invoking Rust.
        let path = resolve_asset_path(doc, draft.replace("%20", " ")).unwrap();
        assert_eq!(fs::read(path).unwrap(), [3]);
        for invalid in ["", ".", "../other", "a/../b", "/tmp", "C:\\outside"] {
            assert!(store_image(&base, invalid, "a.png", &[0], false).is_err());
        }
    }
}

fn search_key(path: &Path) -> String {
    let path = path.to_string_lossy();
    if cfg!(windows) {
        path.replace('\\', "/").to_lowercase()
    } else {
        path.into_owned()
    }
}

fn search_dir_recursive(dir: &Path, query_lower: &str, hits: &mut Vec<SearchHit>, depth: usize) {
    search_dir_excluding(dir, query_lower, hits, depth, &HashSet::new());
}

fn search_dir_excluding(
    dir: &Path,
    query_lower: &str,
    hits: &mut Vec<SearchHit>,
    depth: usize,
    excluded: &HashSet<String>,
) {
    if depth > MAX_DEPTH || hits.len() >= 100 {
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
        let Ok(ty) = entry.file_type() else { continue };
        if ty.is_dir() {
            if IGNORED_DIRS.contains(&name.as_str()) {
                continue;
            }
            search_dir_excluding(&path, query_lower, hits, depth + 1, excluded);
        } else if ty.is_file() && is_markdown_file(&path) {
            if !excluded.is_empty() && excluded.contains(&search_key(&path)) {
                continue;
            }
            let Ok(content) = fs::read_to_string(&path) else {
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

#[tauri::command]
fn search_workspace(
    root: String,
    query: String,
    exclude: Option<Vec<String>>,
) -> Result<Vec<SearchHit>, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let mut hits = Vec::new();
    let root = Path::new(&root);
    if let Some(paths) = exclude.filter(|paths| !paths.is_empty()) {
        let excluded = paths.iter().map(|p| search_key(Path::new(p))).collect();
        search_dir_excluding(root, &q, &mut hits, 0, &excluded);
    } else {
        search_dir_recursive(root, &q, &mut hits, 0);
    }
    Ok(hits)
}

// DWM tracks wallpaper and window position. Report success so the webview
// stays opaque when neither Mica variant is supported.
#[tauri::command]
fn set_wallpaper_backdrop(window: tauri::Window, dark: bool) -> bool {
    #[cfg(windows)]
    {
        window_vibrancy::apply_tabbed(&window, Some(dark))
            .or_else(|_| window_vibrancy::apply_mica(&window, Some(dark)))
            .is_ok()
    }
    #[cfg(not(windows))]
    {
        let _ = (window, dark);
        false
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    // WebView2 needs a transparent backing layer at window creation time.
    if cfg!(windows)
        && let Some(main) = context
            .config_mut()
            .app
            .windows
            .iter_mut()
            .find(|w| w.label == "main")
    {
        main.transparent = true;
    }
    let builder = tauri::Builder::default().manage(open_files::PendingFiles::startup());
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(open_files::forward));
    builder
        .setup(|app| {
            app.manage(DocumentWatcher::new(app.handle().clone())?);
            #[cfg(desktop)]
            {
                app.handle().plugin(
                    tauri_plugin_updater::Builder::new()
                        .default_version_comparator(|current, release| {
                            release.version.pre.is_empty() && release.version > current
                        })
                        .build(),
                )?;
                app.handle().plugin(tauri_plugin_process::init())?;
            }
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
            set_wallpaper_backdrop,
            open_files::take_open_files,
            workspace::read_dir_tree,
            workspace::open_workspace_attachment,
            read_text_file,
            document_stamps,
            document_watcher::set_document_watches,
            write_text_file,
            create_markdown_file,
            create_directory,
            delete_entry,
            rename_entry,
            duplicate_entry,
            copy_entry_to,
            move_entry_to,
            resolve_asset_path,
            save_image_asset,
            search_workspace,
        ])
        .run(context)
        .expect("error while running tauri application");
}
