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
}

struct Pending {
    due: Instant,
    limit: Instant,
    rename_from: bool,
    target: Option<PathBuf>,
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

    fn queue(&mut self, path: &Path, now: Instant) -> &mut Pending {
        let pending = self.pending.entry(path.to_owned()).or_insert(Pending {
            due: now,
            limit: now + MAX_WAIT,
            rename_from: false,
            target: None,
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
                pending.rename_from |=
                    rename.is_some() && rename != Some(RenameMode::To) && index == 0;
            }
            // Windows sends separate From/To events. Never infer a rename from
            // timing alone, and never follow a backup when the original reappears.
            if rename.is_some()
                && rename != Some(RenameMode::From)
                && is_markdown_file(path)
                && self.pending.values().any(|p| p.rename_from)
                && let Ok(id) = get_file_id(path)
            {
                for (old, pending) in &mut self.pending {
                    if pending.rename_from
                        && old.parent() == source.parent()
                        && self.files[old] == Some(id)
                        && old != &source
                    {
                        pending.target = Some(path.clone());
                    }
                }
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
            let renamed_to = event.target.take().filter(|target| {
                matches!(path.try_exists(), Ok(false))
                    && previous.is_some()
                    && get_file_id(target).ok() == *previous
            });
            *previous = get_file_id(path).ok();
            changes.push(Change {
                path: path.clone(),
                renamed_to,
            });
            false
        });
        changes
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;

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
