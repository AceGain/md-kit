use crate::workspace::is_markdown_file;
use file_id::{FileId, get_file_id};
use notify::event::{AccessKind, AccessMode, ModifyKind, RenameMode};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::time::{Duration, Instant};
use tauri::Emitter;

const QUIET: Duration = Duration::from_millis(200);
const MAX_WAIT: Duration = Duration::from_secs(1);
const RETRY: Duration = Duration::from_secs(5);
const MAX_RETRY: Duration = Duration::from_secs(30);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Change {
    path: PathBuf,
    renamed_to: Option<PathBuf>,
}

enum Message {
    Subscribe(Vec<PathBuf>),
    Saved(PathBuf, Option<FileId>),
    Native(notify::Result<Event>),
    Stop,
}

pub struct DocumentWatcher(Sender<Message>);

impl Drop for DocumentWatcher {
    fn drop(&mut self) {
        let _ = self.0.send(Message::Stop);
    }
}

impl DocumentWatcher {
    pub fn saved(&self, path: PathBuf, id: Option<FileId>) {
        // Enqueue before reporting success to the editor. A stopped watcher
        // cannot turn a committed write into a failed save.
        let _ = self.0.send(Message::Saved(path, id));
    }

    pub fn new(app: tauri::AppHandle) -> std::io::Result<Self> {
        Self::start(move |changes| {
            let _ = app.emit_to("main", "documents-changed", changes);
        })
    }

    // A single worker owns the OS watcher and all deadlines. With no pending
    // events or failed directories, recv blocks indefinitely.
    fn start(emit: impl Fn(Vec<Change>) + Send + 'static) -> std::io::Result<Self> {
        let (tx, rx) = mpsc::channel();
        let sender = tx.clone();
        std::thread::Builder::new()
            .name("document-watcher".into())
            .spawn(move || {
                let mut watches = Watches::default();
                loop {
                    let now = Instant::now();
                    let changes = watches.drain_due(now, &sender);
                    if !changes.is_empty() {
                        emit(changes);
                    }
                    let message = match watches.deadline() {
                        Some(next) => {
                            match rx.recv_timeout(next.saturating_duration_since(Instant::now())) {
                                Ok(message) => message,
                                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                                Err(_) => break,
                            }
                        }
                        None => match rx.recv() {
                            Ok(message) => message,
                            Err(_) => break,
                        },
                    };
                    match message {
                        Message::Subscribe(paths) => watches.subscribe(paths, &sender),
                        Message::Saved(path, id) => watches.saved(&path, id),
                        Message::Native(Ok(event)) => watches.event(event, Instant::now()),
                        Message::Native(Err(error)) => watches.failed(&error.paths, Instant::now()),
                        Message::Stop => break,
                    }
                }
            })?;
        Ok(Self(tx))
    }
}

#[tauri::command]
pub fn set_document_watches(
    paths: Vec<PathBuf>,
    watcher: tauri::State<'_, DocumentWatcher>,
) -> Result<(), String> {
    watcher
        .0
        .send(Message::Subscribe(paths))
        .map_err(|e| e.to_string())
}

fn key(path: &Path) -> PathBuf {
    #[cfg(windows)]
    return PathBuf::from(path.to_string_lossy().to_lowercase());
    #[cfg(not(windows))]
    path.to_owned()
}

#[derive(Default)]
struct Watches {
    native: Option<RecommendedWatcher>,
    // One registration per parent. Only unavailable directories have a deadline.
    parents: HashMap<PathBuf, Option<(Instant, Duration)>>,
    files: HashMap<PathBuf, Option<FileId>>,
    pending: HashMap<PathBuf, Pending>,
    // Share each observed destination across all pending documents. A batch
    // of N renames should retain N paths, even when every file is open.
    destinations: HashMap<FileId, (Instant, PathBuf)>,
}

struct Pending {
    due: Instant,
    limit: Instant,
    rename_from: Option<(Instant, PathBuf)>,
}

impl Watches {
    fn register(&mut self, parent: &Path, tx: &Sender<Message>) -> bool {
        if !parent.is_dir() {
            return false;
        }
        // These mounts can accept inotify registrations but silently miss writes
        // performed by the remote host or by Windows outside WSL.
        #[cfg(target_os = "linux")]
        if rustix::fs::statfs(parent).is_ok_and(|fs| fs.f_type == rustix::fs::NFS_SUPER_MAGIC)
            || (std::env::var_os("WSL_DISTRO_NAME").is_some() && parent.starts_with("/mnt"))
        {
            return false;
        }
        if self.native.is_none() {
            let tx = tx.clone();
            self.native = notify::recommended_watcher(move |event| {
                let _ = tx.send(Message::Native(event));
            })
            .ok();
        }
        self.native
            .as_mut()
            .is_some_and(|watcher| watcher.watch(parent, RecursiveMode::NonRecursive).is_ok())
    }

    fn subscribe(&mut self, paths: Vec<PathBuf>, tx: &Sender<Message>) {
        let files: HashSet<_> = paths.iter().map(|p| key(p)).collect();
        let parents: HashSet<_> = files
            .iter()
            .filter_map(|p| p.parent().map(Path::to_owned))
            .collect();
        self.files.retain(|p, _| files.contains(p));
        self.pending.retain(|p, _| files.contains(p));
        self.parents.retain(|p, retry| {
            if parents.contains(p) {
                return true;
            }
            if retry.is_none()
                && let Some(native) = &mut self.native
            {
                let _ = native.unwatch(p);
            }
            false
        });
        if files.is_empty() {
            self.native = None;
        }
        for parent in parents {
            if !self.parents.contains_key(&parent) {
                let retry = (!self.register(&parent, tx)).then(|| (Instant::now() + RETRY, RETRY));
                self.parents.insert(parent, retry);
            }
        }
        for path in files {
            if !self.files.contains_key(&path) {
                self.files.insert(path.clone(), get_file_id(&path).ok());
                // Reconcile writes between opening the file and installing the watch.
                self.queue(&path, Instant::now());
            }
        }
    }

    fn saved(&mut self, path: &Path, id: Option<FileId>) {
        if let Some(previous) = self.files.get_mut(&key(path)) {
            *previous = id;
        }
    }

    fn queue(&mut self, path: &Path, now: Instant) -> &mut Pending {
        let pending = self.pending.entry(path.to_owned()).or_insert(Pending {
            due: now,
            limit: now + MAX_WAIT,
            rename_from: None,
        });
        pending.due = (now + QUIET).min(pending.limit);
        pending
    }

    fn failed(&mut self, paths: &[PathBuf], now: Instant) {
        let paths: Vec<_> = paths.iter().map(|p| key(p)).collect();
        let mut affected = HashSet::new();
        for (parent, retry) in &mut self.parents {
            if retry.is_some()
                || !paths.is_empty()
                    && !paths
                        .iter()
                        .any(|p| p == parent || p.parent() == Some(parent))
            {
                continue;
            }
            if let Some(native) = &mut self.native {
                let _ = native.unwatch(parent);
            }
            *retry = Some((now + RETRY, RETRY));
            affected.insert(parent.clone());
        }
        if paths.is_empty() {
            self.native = None;
        }
        for path in self
            .files
            .keys()
            .filter(|p| p.parent().is_some_and(|dir| affected.contains(dir)))
            .cloned()
            .collect::<Vec<_>>()
        {
            self.queue(&path, now);
        }
    }

    fn rescan(&mut self, now: Instant) {
        for path in self.files.keys().cloned().collect::<Vec<_>>() {
            self.queue(&path, now);
        }
    }

    fn event(&mut self, event: Event, now: Instant) {
        if event.need_rescan() {
            return self.rescan(now);
        }
        if event.kind.is_access()
            && !matches!(
                event.kind,
                EventKind::Access(AccessKind::Close(AccessMode::Write))
            )
        {
            return;
        }
        let rename = match event.kind {
            EventKind::Modify(ModifyKind::Name(mode)) => Some(mode),
            _ => None,
        };
        for (index, path) in event.paths.iter().enumerate() {
            let source = key(path);
            if self.parents.contains_key(&source) && (event.kind.is_remove() || rename.is_some()) {
                self.failed(std::slice::from_ref(&source), now);
                continue;
            }
            if self.files.contains_key(&source) {
                let pending = self.queue(&source, now);
                if rename.is_some() && rename != Some(RenameMode::To) && index == 0 {
                    pending.rename_from = Some((now, path.clone()));
                }
            }
            // Windows sends separate From/To events. The save acknowledgement
            // can arrive after both, so match the ID at the end of the batch.
            if rename.is_some()
                && rename != Some(RenameMode::From)
                && is_markdown_file(path)
                && self
                    .pending
                    .iter()
                    .any(|(old, p)| p.rename_from.is_some() && old.parent() == source.parent())
                && let Ok(id) = get_file_id(path)
            {
                self.destinations.insert(id, (now, path.clone()));
            }
        }
    }

    fn deadline(&self) -> Option<Instant> {
        self.pending
            .values()
            .map(|p| p.due)
            .chain(self.parents.values().flatten().map(|(due, _)| *due))
            .min()
    }

    fn drain_due(&mut self, now: Instant, tx: &Sender<Message>) -> Vec<Change> {
        let retry: Vec<_> = self
            .parents
            .iter()
            .filter_map(|(dir, retry)| {
                retry
                    .filter(|(due, _)| *due <= now)
                    .map(|(_, delay)| (dir.clone(), delay))
            })
            .collect();
        for (dir, delay) in retry {
            let delay = (delay * 2).min(MAX_RETRY);
            let next = (!self.register(&dir, tx)).then(|| (now + delay, delay));
            self.parents.insert(dir.clone(), next);
            for file in self
                .files
                .keys()
                .filter(|p| p.parent() == Some(&dir))
                .cloned()
                .collect::<Vec<_>>()
            {
                self.queue(&file, now);
            }
        }
        let mut changes = Vec::new();
        self.pending.retain(|path, event| {
            if event.due > now {
                return true;
            }
            let previous = self.files.get_mut(path).unwrap();
            let current = get_file_id(path).ok();
            let renamed_to = previous.and_then(|id| {
                let (started, from) = event.rename_from.as_ref()?;
                let (observed, target) = self.destinations.get(&id)?;
                let target_key = key(target);
                if observed < started || target_key.parent() != path.parent() {
                    return None;
                }
                // A case-only rename still resolves under the original spelling.
                // For other moves, never follow a backup if the original reappears.
                if target_key == *path {
                    if !cfg!(windows)
                        || current != Some(id)
                        || from.file_name() == target.file_name()
                    {
                        return None;
                    }
                } else if !matches!(path.try_exists(), Ok(false)) {
                    return None;
                }
                (get_file_id(target).ok() == Some(id)).then(|| target.clone())
            });
            *previous = current;
            changes.push(Change {
                path: path.clone(),
                renamed_to,
            });
            false
        });
        if !self.destinations.is_empty() && (!changes.is_empty() || self.pending.is_empty()) {
            let oldest = self
                .pending
                .values()
                .filter_map(|p| p.rename_from.as_ref().map(|(time, _)| *time))
                .min();
            self.destinations
                .retain(|_, (time, _)| oldest.is_some_and(|start| *time >= start));
        }
        changes
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;

    fn rename_events(watches: &mut Watches, from: &Path, to: &Path, now: Instant) {
        for (mode, path) in [(RenameMode::From, from), (RenameMode::To, to)] {
            let event = Event::new(EventKind::Modify(ModifyKind::Name(mode)));
            watches.event(event.add_path(path.to_owned()), now);
        }
    }

    #[test]
    fn immediate_rename_matches_the_committed_replacement_in_either_event_order() {
        for saved_first in [true, false] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("note.md");
            let moved = dir.path().join("moved.md");
            fs::write(&path, "original").unwrap();
            let mut watches = Watches::default();
            let original = get_file_id(&path).unwrap();
            watches.files.insert(key(&path), Some(original));
            let written = crate::document_save::save_document(
                &path,
                Some("original"),
                b"new",
                Write::write_all,
            )
            .unwrap();
            assert_ne!(written, Some(original));
            let now = Instant::now();
            if saved_first {
                watches.saved(&path, written);
            }
            fs::rename(&path, &moved).unwrap();
            assert_eq!(written, Some(get_file_id(&moved).unwrap()));
            rename_events(&mut watches, &path, &moved, now);
            if !saved_first {
                watches.saved(&path, written);
            }
            let (tx, _) = mpsc::channel();
            let changes = watches.drain_due(now + QUIET, &tx);
            assert_eq!(changes.len(), 1);
            assert_eq!(changes[0].renamed_to.as_ref(), Some(&moved));
            assert_eq!(fs::read_to_string(moved).unwrap(), "new");
        }
    }

    #[test]
    fn interleaved_moves_match_by_id_and_expire_with_their_own_batch() {
        let dir = tempfile::tempdir().unwrap();
        let mut watches = Watches::default();
        let (tx, _) = mpsc::channel();
        let first = Instant::now();
        let second = first + QUIET / 2;
        let a = dir.path().join("a.md");
        let b = dir.path().join("b.md");
        let new_a = dir.path().join("new-a.md");
        let new_b = dir.path().join("new-b.md");
        for (path, target, time) in [(&a, &new_a, first), (&b, &new_b, second)] {
            fs::write(path, "same contents").unwrap();
            watches.files.insert(key(path), get_file_id(path).ok());
            fs::rename(path, target).unwrap();
            rename_events(&mut watches, path, target, time);
        }
        assert_eq!(watches.destinations.len(), 2);
        for (target, time) in [(new_a, first), (new_b, second)] {
            let changes = watches.drain_due(time + QUIET, &tx);
            assert_eq!(changes.len(), 1);
            assert_eq!(changes[0].renamed_to.as_ref(), Some(&target));
        }
        assert!(watches.destinations.is_empty());
    }

    #[test]
    fn renames_ignore_unrelated_files_backups_and_replaced_targets() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.md");
        let moved = dir.path().join("b.md");
        let other = dir.path().join("c.md");
        let now = Instant::now();
        let (tx, _) = mpsc::channel();
        fs::write(&path, "original").unwrap();
        fs::write(&other, "other").unwrap();
        let mut watches = Watches::default();
        watches.files.insert(key(&path), get_file_id(&path).ok());
        fs::rename(&path, &moved).unwrap();
        rename_events(&mut watches, &path, &other, now);
        assert!(watches.drain_due(now + QUIET, &tx)[0].renamed_to.is_none());

        watches.saved(&path, get_file_id(&moved).ok());
        rename_events(&mut watches, &path, &moved, now);
        fs::write(&path, "new original").unwrap();
        assert!(watches.drain_due(now + QUIET, &tx)[0].renamed_to.is_none());

        watches.saved(&path, get_file_id(&moved).ok());
        rename_events(&mut watches, &path, &moved, now);
        fs::remove_file(&path).unwrap();
        fs::rename(&moved, &path).unwrap();
        fs::rename(&other, &moved).unwrap();
        fs::remove_file(&path).unwrap();
        assert!(watches.drain_due(now + QUIET, &tx)[0].renamed_to.is_none());
    }

    #[cfg(windows)]
    #[test]
    fn case_only_rename_keeps_the_native_spelling() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Mixed.md");
        let moved = dir.path().join("MIXED.MD");
        fs::write(&path, "original").unwrap();
        let mut watches = Watches::default();
        watches.files.insert(key(&path), get_file_id(&path).ok());
        let (tx, _) = mpsc::channel();
        let now = Instant::now();
        rename_events(&mut watches, &path, &path, now);
        assert!(watches.drain_due(now + QUIET, &tx)[0].renamed_to.is_none());
        fs::rename(&path, &moved).unwrap();
        rename_events(&mut watches, &path, &moved, now);
        let changes = watches.drain_due(now + QUIET, &tx);
        assert_eq!(changes[0].renamed_to.as_ref(), Some(&moved));
        assert_eq!(watches.files[&key(&path)], get_file_id(&moved).ok());
    }

    #[test]
    fn native_events_cover_replacement_rename_delete_and_recreation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("说明 文档.MD");
        let other = dir.path().join("other.md");
        let renamed = dir.path().join("新版.md");
        fs::write(&path, "one").unwrap();
        let (tx, rx) = mpsc::channel();
        let worker = DocumentWatcher::start(move |changes| {
            let _ = tx.send(changes);
        })
        .unwrap();
        let expect = |path: &Path, target: Option<&Path>| {
            let changes = rx.recv_timeout(Duration::from_secs(4)).unwrap();
            assert_eq!(changes.len(), 1);
            assert_eq!(changes[0].path, key(path));
            assert_eq!(changes[0].renamed_to.as_deref().map(key), target.map(key));
        };
        worker
            .0
            .send(Message::Subscribe(vec![path.clone()]))
            .unwrap();
        expect(&path, None);
        fs::write(&other, "unrelated").unwrap();
        assert!(rx.recv_timeout(QUIET * 2).is_err());
        fs::write(&path, "two").unwrap();
        fs::write(&path, "six").unwrap();
        expect(&path, None);
        let mut replacement = tempfile::NamedTempFile::new_in(dir.path()).unwrap();
        replacement.write_all(b"new").unwrap();
        replacement.persist(&path).unwrap();
        expect(&path, None);
        fs::rename(&path, &renamed).unwrap();
        expect(&path, Some(&renamed));
        worker
            .0
            .send(Message::Subscribe(vec![renamed.clone()]))
            .unwrap();
        expect(&renamed, None);
        fs::remove_file(&renamed).unwrap();
        expect(&renamed, None);
        fs::write(&renamed, "back").unwrap();
        expect(&renamed, None);
        worker.0.send(Message::Subscribe(vec![])).unwrap();
        fs::write(&renamed, "closed").unwrap();
        assert!(rx.recv_timeout(QUIET * 2).is_err());
    }

    #[test]
    fn parents_are_shared_and_only_failed_watches_poll_until_recovery() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.md");
        let b = dir.path().join("b.md");
        let missing = dir.path().join("absent");
        let c = missing.join("c.md");
        let (tx, _rx) = mpsc::channel();
        let mut watches = Watches::default();
        watches.subscribe(vec![a.clone(), b.clone(), c.clone()], &tx);
        assert_eq!(watches.parents.len(), 2);
        let now = Instant::now();
        assert_eq!(watches.drain_due(now + MAX_WAIT, &tx).len(), 3);
        let first = watches.deadline().unwrap();
        watches.drain_due(first, &tx);
        let changed = watches.drain_due(first + QUIET, &tx);
        assert_eq!(changed.len(), 1);
        assert_eq!(changed[0].path, key(&c));
        assert_eq!(watches.deadline().unwrap(), first + RETRY * 2);
        fs::create_dir(missing).unwrap();
        let next = watches.deadline().unwrap();
        watches.drain_due(next, &tx);
        watches.drain_due(next + QUIET, &tx);
        assert_eq!(watches.deadline(), None);
        watches.subscribe(vec![b.clone()], &tx);
        assert_eq!(watches.parents.len(), 1);
        assert_eq!(watches.deadline(), None);
        watches.subscribe(vec![], &tx);
        assert!(watches.native.is_none() && watches.parents.is_empty());
    }

    #[test]
    fn continuous_events_are_bounded_and_independent() {
        let mut watches = Watches::default();
        let a = Path::new("a.md");
        let b = Path::new("b.md");
        let now = Instant::now();
        watches.queue(a, now);
        watches.queue(b, now);
        for i in 1..=10 {
            watches.queue(a, now + Duration::from_millis(100 * i));
        }
        assert_eq!(watches.pending[a].due, now + MAX_WAIT);
        assert_eq!(watches.pending[b].due, now + QUIET);
    }
}
