use crate::file_error::FileError;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use tauri::Manager;

#[cfg(desktop)]
mod ai_integration;
#[cfg(desktop)]
mod cli_bridge;
use mdkit_core::document_save;
mod document_edits;
mod document_watcher;
mod file_error;
mod file_operations;
mod language;
mod open_files;
#[cfg(windows)]
mod startup;
mod workspace;
use mdkit_core::workspace_files;

use document_watcher::DocumentWatcher;
pub use workspace_files::SearchHit;
use workspace_files::{is_markdown_file, store_image};

#[tauri::command]
async fn read_text_file(
    path: String,
    snapshot: Option<bool>,
) -> Result<document_edits::ReadResult, FileError> {
    tauri::async_runtime::spawn_blocking(move || {
        fs::read_to_string(&path)
            .map(|raw| document_edits::read_result(&path, raw, snapshot.unwrap_or_default()))
            .map_err(|e| FileError::io("READ", e).path(&path))
    })
    .await
    .map_err(|e| FileError::io("IO", e))?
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
async fn document_stamps(paths: Vec<PathBuf>) -> Result<Vec<String>, FileError> {
    tauri::async_runtime::spawn_blocking(move || {
        paths.iter().map(|path| document_stamp(path)).collect()
    })
    .await
    .map_err(|e| FileError::io("IO", e))
}

fn write_text_file(
    path: String,
    content: String,
    expected: Option<String>,
    encoding: Option<document_edits::Encoding>,
    watcher: tauri::State<'_, DocumentWatcher>,
) -> Result<Option<document_edits::WriteResult>, FileError> {
    let (content, expected, result) = document_edits::prepare_write(content, expected, encoding)?;
    // The desktop editor can open a symlink explicitly. Keep this policy out
    // of the shared writer, where a CLI request must never follow a new link.
    let target = Path::new(&path);
    let resolved = target
        .is_symlink()
        .then(|| target.canonicalize())
        .transpose()
        .map_err(|e| FileError::write(&path, e))?;
    let id = document_save::save_document(
        resolved.as_deref().unwrap_or(target),
        expected.as_deref(),
        content.as_bytes(),
        Write::write_all,
    )
    .map_err(|e| FileError::write(&path, e))?;
    watcher.saved(path.into(), id);
    Ok(result)
}

fn validate_entry_name(raw: &str) -> Result<String, FileError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(FileError::new("EMPTY_NAME"));
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains("..") {
        return Err(FileError::new("RELATIVE_NAME"));
    }
    if trimmed
        .chars()
        .any(|c| matches!(c, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*'))
    {
        return Err(FileError::new("INVALID_NAME"));
    }
    Ok(trimmed.to_string())
}

fn create_markdown_file(parent_dir: String, name: String) -> Result<String, FileError> {
    let parent = Path::new(&parent_dir);
    if !parent.is_dir() {
        return Err(FileError::new("MISSING_FOLDER"));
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
        return Err(FileError::new("INVALID_EXTENSION"));
    }
    if target.exists() {
        return Err(FileError::exists(&final_name));
    }
    let stem = target
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled");
    let initial_content = format!("# {stem}\n\n");
    fs::write(&target, initial_content).map_err(|e| FileError::io("CREATE_FILE", e))?;
    Ok(target.to_string_lossy().to_string())
}

fn create_directory(parent_dir: String, name: String) -> Result<String, FileError> {
    let parent = Path::new(&parent_dir);
    if !parent.is_dir() {
        return Err(FileError::new("MISSING_FOLDER"));
    }
    let clean = validate_entry_name(&name)?;
    let target = parent.join(&clean);
    if target.exists() {
        return Err(FileError::exists(&clean));
    }
    fs::create_dir(&target).map_err(|e| FileError::io("CREATE_FOLDER", e))?;
    Ok(target.to_string_lossy().to_string())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), FileError> {
    fs::create_dir_all(dst).map_err(|e| FileError::io("CREATE_FOLDER", e))?;
    let entries = fs::read_dir(src).map_err(|e| FileError::io("READ_FOLDER", e))?;
    for entry in entries.flatten() {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            fs::copy(&from, &to).map_err(|e| FileError::io("COPY", e))?;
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

    let suffix = language::messages()["copy"];
    let first_copy = dest_dir.join(format!("{stem} {suffix}{ext}"));
    if !first_copy.exists() {
        return first_copy;
    }

    for idx in 2..=999 {
        let candidate = dest_dir.join(format!("{stem} {suffix} {idx}{ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    dest_dir.join(format!("{stem} {suffix} {}{ext}", std::process::id()))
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

fn delete_entry(path: String, is_dir: bool) -> Result<(), FileError> {
    let target = Path::new(&path);
    if !target.exists() {
        return Err(FileError::new("MISSING"));
    }
    // A recent document's old path may now refer to a directory. Never
    // upgrade a confirmed file deletion to a recursive directory deletion.
    if target.is_dir() != is_dir {
        return Err(FileError::new("TYPE_CHANGED"));
    }
    if is_dir {
        fs::remove_dir_all(target).map_err(|e| FileError::io("DELETE", e))
    } else {
        fs::remove_file(target).map_err(|e| FileError::io("DELETE", e))
    }
}

fn rename_entry(path: String, new_name: String) -> Result<String, FileError> {
    let src = Path::new(&path);
    if !src.exists() {
        return Err(FileError::new("MISSING"));
    }
    let clean = validate_entry_name(&new_name)?;
    let parent = src.parent().ok_or_else(|| FileError::new("PARENT"))?;
    let target = parent.join(&clean);
    if normalize_path(src).to_string_lossy().to_lowercase()
        == normalize_path(&target).to_string_lossy().to_lowercase()
    {
        if src.file_name().and_then(|s| s.to_str()) == Some(clean.as_str()) {
            return Ok(path);
        }
    } else if target.exists() {
        return Err(FileError::exists(&clean));
    }
    fs::rename(src, &target).map_err(|e| FileError::io("RENAME", e))?;
    Ok(target.to_string_lossy().to_string())
}

fn duplicate_entry(path: String) -> Result<String, FileError> {
    let src = Path::new(&path);
    if !src.exists() {
        return Err(FileError::new("MISSING"));
    }
    let parent = src.parent().ok_or_else(|| FileError::new("PARENT"))?;
    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| FileError::new("NAME"))?;
    let is_dir = src.is_dir();
    let target = unique_copy_path(parent, file_name, is_dir);
    if is_dir {
        copy_dir_recursive(src, &target)?;
    } else {
        fs::copy(src, &target).map_err(|e| FileError::io("COPY", e))?;
    }
    Ok(target.to_string_lossy().to_string())
}

fn copy_entry_to(src_path: String, dest_dir: String) -> Result<String, FileError> {
    let src = Path::new(&src_path);
    let dest = Path::new(&dest_dir);
    if !src.exists() {
        return Err(FileError::new("MISSING"));
    }
    if !dest.is_dir() {
        return Err(FileError::new("DESTINATION"));
    }
    let is_dir = src.is_dir();
    if is_dir && is_same_or_descendant(src, dest) {
        return Err(FileError::new("COPY_INSIDE"));
    }
    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| FileError::new("NAME"))?;
    let target = unique_copy_path(dest, file_name, is_dir);
    if is_dir {
        copy_dir_recursive(src, &target)?;
    } else {
        fs::copy(src, &target).map_err(|e| FileError::io("COPY", e))?;
    }
    Ok(target.to_string_lossy().to_string())
}

fn move_entry_to(src_path: String, dest_dir: String) -> Result<String, FileError> {
    let src = Path::new(&src_path);
    let dest = Path::new(&dest_dir);
    if !src.exists() {
        return Err(FileError::new("MISSING"));
    }
    if !dest.is_dir() {
        return Err(FileError::new("DESTINATION"));
    }
    let is_dir = src.is_dir();
    if is_dir && is_same_or_descendant(src, dest) {
        return Err(FileError::new("MOVE_INSIDE"));
    }
    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| FileError::new("NAME"))?;
    let target = dest.join(file_name);
    if normalize_path(src).to_string_lossy().to_lowercase()
        == normalize_path(&target).to_string_lossy().to_lowercase()
    {
        return Err(FileError::new("SAME"));
    }
    if target.exists() {
        return Err(FileError::exists(file_name));
    }
    if fs::rename(src, &target).is_err() {
        // Fallback for cross-volume moves on Windows
        if is_dir {
            copy_dir_recursive(src, &target)?;
            fs::remove_dir_all(src).map_err(|e| FileError::io("CLEANUP", e))?;
        } else {
            fs::copy(src, &target).map_err(|e| FileError::io("MOVE", e))?;
            fs::remove_file(src).map_err(|e| FileError::io("CLEANUP", e))?;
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
fn attachment_url(document: String, file: String) -> Option<String> {
    mdkit_core::paths::attachment_url(&document, &file)
}

#[tauri::command]
fn resolve_asset_path(doc_path: Option<String>, src: String) -> Result<String, FileError> {
    let src = mdkit_core::paths::decode_asset(&src);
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

fn save_image_asset(
    app: tauri::AppHandle,
    doc_path: Option<String>,
    assets_dir: String,
    filename: Option<String>,
    original_name: Option<String>,
    bytes: Vec<u8>,
) -> Result<String, FileError> {
    let filename = match original_name {
        Some(name) => mdkit_core::paths::image_name(&name, &uuid::Uuid::new_v4().to_string()),
        None => filename.ok_or_else(|| FileError::new("IMAGE_PATH"))?,
    };
    if let Some(doc) = doc_path {
        let parent = Path::new(&doc)
            .parent()
            .ok_or(FileError::new("INVALID_PATH"))?;
        return store_image(parent, &assets_dir, &filename, &bytes, false)
            .map_err(FileError::image);
    }
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| FileError::io("IO", e))?;
    store_image(&base, &assets_dir, &filename, &bytes, true).map_err(FileError::image)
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
        let path = resolve_asset_path(doc, draft).unwrap();
        assert_eq!(fs::read(path).unwrap(), [3]);
        for invalid in ["", ".", "../other", "a/../b", "/tmp", "C:\\outside"] {
            assert!(store_image(&base, invalid, "a.png", &[0], false).is_err());
        }
    }
}

#[tauri::command]
fn search_workspace(
    root: String,
    query: String,
    exclude: Option<Vec<String>>,
) -> Result<Vec<SearchHit>, FileError> {
    workspace_files::search(
        Path::new(&root),
        &query,
        exclude.as_deref().unwrap_or_default(),
    )
    .map(|result| result.hits)
    .map_err(|e| FileError::io("IO", e))
}

// DWM tracks wallpaper and window position. Report success so the webview
// stays opaque when neither Mica variant is supported.
#[tauri::command]
fn set_wallpaper_backdrop(window: tauri::WebviewWindow, dark: bool) -> bool {
    #[cfg(windows)]
    {
        window_vibrancy::apply_tabbed(&window, Some(dark))
            .or_else(|_| window_vibrancy::apply_mica(&window, Some(dark)))
            .is_ok()
            && window
                .as_ref()
                .set_background_color(Some(tauri::webview::Color(0, 0, 0, 0)))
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
        main.visible = false;
    }
    let files = open_files::PendingFiles::startup();
    let mut builder = tauri::Builder::default().plugin(language::plugin());
    // Hint only. Paths still go through the authenticated application API
    // after update recovery and the open-files subscription are ready.
    if files.has_documents() {
        builder = builder.plugin(
            tauri::plugin::Builder::<_, ()>::new("mdkit-startup-file")
                .js_init_script("window.__MDKIT_OPEN_ON_START__ = true;")
                .build(),
        );
    }
    let builder = builder
        .manage(files)
        .manage(file_operations::FileOperations::default());
    #[cfg(windows)]
    let builder = builder
        .manage(startup::Startup::default())
        .plugin(tauri_plugin_single_instance::init(open_files::forward))
        .on_page_load(|webview, page| {
            if webview.label() == "main"
                && matches!(page.event(), tauri::webview::PageLoadEvent::Started)
            {
                startup::begin(webview.app_handle(), false);
            }
        });
    builder
        .setup(|app| {
            app.manage(DocumentWatcher::new(app.handle().clone())?);
            #[cfg(desktop)]
            {
                app.manage(cli_bridge::Bridge::default());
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
                // Paint an opaque WebView2 surface before exposing the frameless
                // window. React requests the wallpaper only after mounting.
                #[cfg(windows)]
                {
                    let shade = if window.theme().ok() == Some(tauri::Theme::Dark) {
                        32
                    } else {
                        255
                    };
                    let background = tauri::webview::Color(shade, shade, shade, 255);
                    let _ = window.as_ref().set_background_color(Some(background));
                    startup::monitor(&window);
                }
                if let Some(icon) = app.default_window_icon().cloned() {
                    let _ = window.set_icon(icon);
                }
                #[cfg(not(windows))]
                {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            #[cfg(windows)]
            startup::startup_event,
            #[cfg(windows)]
            startup::open_startup_log,
            #[cfg(desktop)]
            ai_integration::ai_integration,
            #[cfg(desktop)]
            ai_integration::install_mdkit_skill,
            #[cfg(desktop)]
            cli_bridge::mdkit_ready,
            #[cfg(desktop)]
            cli_bridge::mdkit_reply,
            language::set_ui_language,
            set_wallpaper_backdrop,
            open_files::take_open_files,
            workspace::read_dir_tree,
            workspace::open_workspace_attachment,
            read_text_file,
            document_stamps,
            document_watcher::set_document_watches,
            file_operations::write_text_file,
            document_edits::check_document,
            document_edits::encode_mixed_text,
            document_edits::edit_document_header,
            file_operations::create_markdown_file,
            file_operations::create_directory,
            file_operations::delete_entry,
            file_operations::rename_entry,
            file_operations::duplicate_entry,
            file_operations::copy_entry_to,
            file_operations::move_entry_to,
            attachment_url,
            resolve_asset_path,
            file_operations::save_image_asset,
            workspace::search_documents,
            search_workspace,
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|_app, _event| {
            #[cfg(desktop)]
            if matches!(_event, tauri::RunEvent::Exit) {
                _app.state::<cli_bridge::Bridge>().cleanup();
            }
        });
}
