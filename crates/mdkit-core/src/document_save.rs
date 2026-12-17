use std::{
    fs, io,
    io::Read,
    path::{Path, PathBuf},
};

const CONFLICT: &str = "File changed on disk";

// On Windows deny in-place writes through the final check and replacement.
// Other editors can still rename over the path, so check the displaced file too.
fn open_original(path: &Path) -> io::Result<fs::File> {
    let mut options = fs::OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_DELETE, FILE_SHARE_READ};
        options.share_mode(FILE_SHARE_READ | FILE_SHARE_DELETE);
    }
    options.read(true).open(path)
}

#[cfg(windows)]
fn exchange(target: &Path, replacement: &Path) -> io::Result<PathBuf> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::ReplaceFileW;
    let mut name = replacement.as_os_str().to_owned();
    name.push(".bak");
    let backup = PathBuf::from(name);
    if backup.try_exists()? {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    // SAFETY: all three buffers are NUL-terminated and live through the call.
    let ok = unsafe {
        ReplaceFileW(
            wide(target).as_ptr(),
            wide(replacement).as_ptr(),
            wide(&backup).as_ptr(),
            0,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    if ok == 0 {
        let err = io::Error::last_os_error();
        // Windows can fail after moving the original. Never unlink the backup
        // or overwrite a third writer's new file while restoring a missing path.
        if backup.try_exists().unwrap_or(true) {
            let _ = fs::hard_link(&backup, target);
            return Err(io::Error::other(format!(
                "{err}. Check backup: {}",
                backup.display()
            )));
        }
        return Err(err);
    }
    Ok(backup)
}

#[cfg(any(target_os = "linux", target_os = "android", target_vendor = "apple"))]
fn exchange(target: &Path, replacement: &Path) -> io::Result<PathBuf> {
    use rustix::fs::{CWD, RenameFlags, renameat_with};
    renameat_with(CWD, replacement, CWD, target, RenameFlags::EXCHANGE)?;
    Ok(replacement.to_owned())
}

#[cfg(not(any(
    windows,
    target_os = "linux",
    target_os = "android",
    target_vendor = "apple"
)))]
fn exchange(_: &Path, _: &Path) -> io::Result<PathBuf> {
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "Safe replacement is unsupported. Save as a new file.",
    ))
}

fn same_bytes(mut file: &fs::File, expected: &[u8]) -> io::Result<bool> {
    let mut buf = [0; 16384];
    for chunk in expected.chunks(buf.len()) {
        file.read_exact(&mut buf[..chunk.len()])?;
        if &buf[..chunk.len()] != chunk {
            return Ok(false);
        }
    }
    Ok(file.read(&mut buf[..1])? == 0)
}

fn matches(path: &Path, expected: &[u8]) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.is_file() && m.len() == expected.len() as u64)
        && fs::File::open(path)
            .and_then(|file| same_bytes(&file, expected))
            .unwrap_or(false)
}

// Only remove a displaced version we have positively identified. If a third
// writer wins during recovery, keep their bytes and report the recovery path.
fn replace_checked(
    target: &Path,
    temp: tempfile::NamedTempFile,
    previous: &[u8],
    content: &[u8],
) -> io::Result<()> {
    let original = open_original(target)?;
    if original.metadata()?.len() != previous.len() as u64 || !same_bytes(&original, previous)? {
        return Err(io::Error::new(io::ErrorKind::ResourceBusy, CONFLICT));
    }
    let temp_path = temp.into_temp_path().keep().map_err(|e| e.error)?;
    let backup = exchange(target, &temp_path).inspect_err(|_| {
        let _ = fs::remove_file(&temp_path);
    })?;
    if matches(&backup, previous) {
        fs::remove_file(backup)?;
        return Ok(());
    }

    drop(original);
    let mut recovery = backup;
    if matches(target, content) {
        match exchange(target, &recovery) {
            Ok(displaced) if matches(&displaced, content) => {
                fs::remove_file(displaced)?;
                return Err(io::Error::new(io::ErrorKind::ResourceBusy, CONFLICT));
            }
            Ok(displaced) => recovery = displaced,
            Err(e) => {
                return Err(io::Error::new(
                    io::ErrorKind::ResourceBusy,
                    format!(
                        "{CONFLICT}. Recovery failed: {e}. Check {}",
                        recovery.display()
                    ),
                ));
            }
        }
    }
    Err(io::Error::new(
        io::ErrorKind::ResourceBusy,
        format!("{CONFLICT}. Check conflict copy: {}", recovery.display()),
    ))
}

// Unlike Save As, creation must never take a snapshot of an existing destination
// and replace it. Publish only once the complete file has been flushed.
pub fn create_file(path: &Path, content: &[u8]) -> io::Result<()> {
    use std::io::Write;
    let dir = path.parent().unwrap_or(Path::new("."));
    let mut temp = tempfile::Builder::new()
        .prefix(".mdkit-")
        .tempfile_in(dir)?;
    temp.write_all(content)?;
    temp.as_file().sync_all()?;
    temp.persist_noclobber(path).map_err(|err| err.error)?;
    #[cfg(unix)]
    fs::File::open(dir)?.sync_all()?;
    Ok(())
}

// Keep the original file in place until the complete replacement is durable.
// The temporary file is on the same volume and is removed on early returns.
pub fn save_document(
    target: &Path,
    expected: Option<&str>,
    content: &[u8],
    write: impl FnOnce(&mut fs::File, &[u8]) -> io::Result<()>,
) -> io::Result<Option<file_id::FileId>> {
    let dir = target
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    if expected.is_none() {
        fs::create_dir_all(dir)?;
    }
    let original = match fs::symlink_metadata(target) {
        Ok(meta) if !meta.is_file() || meta.permissions().readonly() => {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "File is read-only",
            ));
        }
        Ok(meta) => Some(meta),
        Err(e) if e.kind() == io::ErrorKind::NotFound && expected.is_none() => None,
        Err(e) => return Err(e),
    };
    // Save As can overwrite an existing file without a prior editor snapshot.
    let snapshot = if original.is_some() && expected.is_none() {
        Some(fs::read(target)?)
    } else {
        None
    };
    let mut temp = tempfile::Builder::new()
        .prefix(".mdkit-")
        .tempfile_in(dir)?;
    write(temp.as_file_mut(), content)?;
    #[cfg(unix)]
    if let Some(meta) = &original {
        temp.as_file().set_permissions(meta.permissions())?;
    }
    temp.as_file().sync_all()?;
    // Sample our own replacement before publishing it. Reopening the destination
    // after replacement could pick up a different writer's file (or a rename).
    // File identity is optional on filesystems that don't expose it.
    let written_id = file_id::get_file_id(temp.path()).ok();
    let result = if let Some(previous) = expected.map(str::as_bytes).or(snapshot.as_deref()) {
        replace_checked(target, temp, previous, content)
    } else {
        temp.persist_noclobber(target).map_err(|err| err.error)?;
        Ok(())
    };
    #[cfg(unix)]
    let result = result.and(fs::File::open(dir).and_then(|dir| dir.sync_all()));
    result.map(|()| written_id)
}
