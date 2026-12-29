//! Keep the desktop's serialized mutations off the window thread. A single
//! queue also covers ancestor moves, cross-volume copies and symlink aliases
//! without guessing whether two paths refer to the same file.
use super::{document_edits, file_error::FileError};
use std::sync::Arc;
use tauri::{
    AppHandle, Manager, State,
    async_runtime::{Mutex, spawn_blocking},
};

#[derive(Default)]
pub(super) struct FileOperations(Arc<Mutex<()>>);

impl FileOperations {
    async fn run<T: Send + 'static>(
        &self,
        operation: impl FnOnce() -> Result<T, FileError> + Send + 'static,
    ) -> Result<T, FileError> {
        let permit = self.0.clone().lock_owned().await;
        spawn_blocking(move || {
            // Cancelling the caller cannot interrupt a running filesystem job.
            // Retain the permit until the worker has actually finished.
            let _permit = permit;
            operation()
        })
        .await
        .map_err(|e| FileError::io("IO", e))?
    }
}

#[tauri::command]
pub(super) async fn write_text_file(
    operations: State<'_, FileOperations>,
    app: AppHandle,
    path: String,
    content: String,
    expected: Option<String>,
    encoding: Option<document_edits::Encoding>,
) -> Result<Option<document_edits::WriteResult>, FileError> {
    operations
        .run(move || super::write_text_file(path, content, expected, encoding, app.state()))
        .await
}

#[tauri::command]
pub(super) async fn save_image_asset(
    operations: State<'_, FileOperations>,
    app: AppHandle,
    doc_path: Option<String>,
    assets_dir: String,
    filename: Option<String>,
    original_name: Option<String>,
    bytes: Vec<u8>,
) -> Result<String, FileError> {
    operations
        .run(move || {
            super::save_image_asset(app, doc_path, assets_dir, filename, original_name, bytes)
        })
        .await
}

#[tauri::command]
pub(super) async fn create_markdown_file(
    operations: State<'_, FileOperations>,
    parent_dir: String,
    name: String,
) -> Result<String, FileError> {
    operations
        .run(move || super::create_markdown_file(parent_dir, name))
        .await
}

#[tauri::command]
pub(super) async fn create_directory(
    operations: State<'_, FileOperations>,
    parent_dir: String,
    name: String,
) -> Result<String, FileError> {
    operations
        .run(move || super::create_directory(parent_dir, name))
        .await
}

#[tauri::command]
pub(super) async fn delete_entry(
    operations: State<'_, FileOperations>,
    path: String,
    is_dir: bool,
) -> Result<(), FileError> {
    operations
        .run(move || super::delete_entry(path, is_dir))
        .await
}

#[tauri::command]
pub(super) async fn rename_entry(
    operations: State<'_, FileOperations>,
    path: String,
    new_name: String,
) -> Result<String, FileError> {
    operations
        .run(move || super::rename_entry(path, new_name))
        .await
}

#[tauri::command]
pub(super) async fn duplicate_entry(
    operations: State<'_, FileOperations>,
    path: String,
) -> Result<String, FileError> {
    operations.run(move || super::duplicate_entry(path)).await
}

#[tauri::command]
pub(super) async fn copy_entry_to(
    operations: State<'_, FileOperations>,
    src_path: String,
    dest_dir: String,
) -> Result<String, FileError> {
    operations
        .run(move || super::copy_entry_to(src_path, dest_dir))
        .await
}

#[tauri::command]
pub(super) async fn move_entry_to(
    operations: State<'_, FileOperations>,
    src_path: String,
    dest_dir: String,
) -> Result<String, FileError> {
    operations
        .run(move || super::move_entry_to(src_path, dest_dir))
        .await
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn cancelling_a_request_keeps_the_worker_exclusive_until_it_returns() {
        let ops = Arc::new(FileOperations::default());
        let writer = Arc::clone(&ops);
        let (entered, started) = tokio::sync::oneshot::channel();
        let (resume, wait) = std::sync::mpsc::channel();
        let job = tokio::spawn(async move {
            writer
                .run(move || {
                    entered.send(()).unwrap();
                    wait.recv_timeout(std::time::Duration::from_secs(5))
                        .unwrap();
                    Ok(())
                })
                .await
        });
        started.await.unwrap();
        job.abort();
        assert!(job.await.unwrap_err().is_cancelled());
        assert!(ops.0.try_lock().is_err());
        resume.send(()).unwrap();
        assert!(
            ops.run(|| Err::<(), _>(FileError::new("CONFLICT")))
                .await
                .is_err()
        );
        assert_eq!(ops.run(|| Ok(42)).await.unwrap(), 42);
    }
}
